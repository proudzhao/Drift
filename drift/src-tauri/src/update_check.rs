use std::time::{Duration, Instant};

use crate::runtime::RuntimePaths;
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use tauri::{ipc::Channel, Manager, ResourceId, Url, Webview};
use tauri_plugin_updater::{Error, Update, UpdaterExt};
use updater_http::redirect::Policy;

const RELEASES: &str = "https://github.com/proudzhao/Drift/releases";
const RELEASE_MANIFEST: &str =
    "https://github.com/proudzhao/Drift/releases/latest/download/latest.json";
const LOCAL_ENDPOINT: &str = "http://127.0.0.1:48765/latest.json";
const CHECK_TIMEOUT: Duration = Duration::from_secs(5);
const SOURCES: &[Source] = &[Source::Github, Source::MirrorOrg, Source::MirrorCom];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Source {
    Github,
    MirrorOrg,
    MirrorCom,
    Isolated,
}

impl Source {
    fn url(self, original: &str) -> Result<Url, Error> {
        let prefix = match self {
            Self::Github | Self::Isolated => "",
            Self::MirrorOrg => "https://gh-proxy.org/",
            Self::MirrorCom => "https://gh-proxy.com/",
        };
        Ok(Url::parse(&format!("{prefix}{original}"))?)
    }

    fn is_mirror(self) -> bool {
        matches!(self, Self::MirrorOrg | Self::MirrorCom)
    }
}

fn sources(identifier: &str, endpoint: &str) -> Result<&'static [Source], &'static str> {
    match identifier {
        "com.proudzhao.drift.updater-test" if endpoint == LOCAL_ENDPOINT => Ok(&[Source::Isolated]),
        "com.proudzhao.drift" if endpoint == format!("{RELEASES}/latest/download/latest.json") => {
            Ok(SOURCES)
        }
        _ => Err("invalid updater configuration"),
    }
}

fn redirect_allowed(initial: &Url, next: &Url) -> bool {
    initial.host_str() == Some("github.com")
        && next.scheme() == "https"
        && next.port().is_none()
        && next.username().is_empty()
        && next.password().is_none()
        && match next.host_str() {
            Some("github.com") => next.path().starts_with("/proudzhao/Drift/releases/"),
            Some("release-assets.githubusercontent.com" | "objects.githubusercontent.com") => true,
            _ => false,
        }
}

fn asset_name(target: &str, version: &str, url: &Url) -> Option<String> {
    let suffix = match target {
        "windows-x86_64" if url.path().ends_with(".msi") => "windows-x64.msi",
        "windows-x86_64" => "windows-x64-setup.exe",
        "darwin-aarch64" => "darwin-aarch64.app.tar.gz",
        "darwin-x86_64" => "darwin-x64.app.tar.gz",
        _ => return None,
    };
    let name = format!("drift-{version}-{suffix}");
    (url.as_str() == format!("{RELEASES}/download/v{version}/{name}")).then_some(name)
}

fn valid_comment(comment: &str, asset: &str, version: &str, built_at: u64) -> bool {
    let Some((timestamp, file)) = comment.split_once("\tfile:") else {
        return false;
    };
    let signed_at = timestamp
        .strip_prefix("timestamp:")
        .and_then(|value| value.parse::<u64>().ok());
    signed_at.is_some_and(|time| time > built_at)
        && if asset.ends_with(".exe") {
            file == format!("drift_{version}_x64-setup.exe")
        } else if asset.ends_with(".msi") {
            file == format!("drift_{version}_x64_en-US.msi")
        } else {
            file == "drift.app.tar.gz"
        }
}

fn validate_update(update: &Update, source: Source) -> Result<(), &'static str> {
    if source == Source::Isolated {
        return update
            .download_url
            .as_str()
            .starts_with("http://127.0.0.1:48765/")
            .then_some(())
            .ok_or("non-local test asset");
    }
    let target = tauri_plugin_updater::target().ok_or("unsupported target")?;
    let asset = asset_name(&target, &update.version, &update.download_url)
        .ok_or("unexpected release asset")?;
    if update.signature.trim().is_empty() || update.signature.len() > 4096 {
        return Err("invalid signature field");
    }
    if source.is_mirror() {
        let version = &update.version;
        if version.contains(['-', '+']) || update.raw_json.get("platforms").is_none() {
            return Err("unexpected mirror release");
        }
        let decoded = STANDARD
            .decode(&update.signature)
            .map_err(|_| "invalid signature encoding")?;
        let signature = minisign_verify::Signature::decode(
            std::str::from_utf8(&decoded).map_err(|_| "invalid signature encoding")?,
        )
        .map_err(|_| "invalid signature format")?;
        if !valid_comment(
            signature.trusted_comment(),
            &asset,
            version,
            env!("DRIFT_BUILD_TIMESTAMP").parse().unwrap(),
        ) {
            return Err("stale or mismatched signed asset");
        }
    }
    Ok(())
}

struct PendingUpdate {
    update: Update,
    sources: &'static [Source],
}

impl tauri::Resource for PendingUpdate {}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    rid: ResourceId,
    version: String,
    body: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortableUpdateInfo {
    pub version: String,
    pub download_url: String,
}

#[derive(Clone, Serialize)]
#[serde(tag = "event", content = "data")]
pub enum DownloadEvent {
    #[serde(rename_all = "camelCase")]
    Started {
        content_length: Option<u64>,
    },
    #[serde(rename_all = "camelCase")]
    Progress {
        chunk_length: usize,
    },
    Finished,
}

fn network_failure(error: &Error) -> Option<&'static str> {
    match error {
        Error::Reqwest(inner) if inner.is_timeout() => Some("timeout"),
        Error::Reqwest(inner) if inner.is_connect() => Some("connect"),
        Error::Reqwest(inner) if inner.is_request() || inner.is_body() || inner.is_decode() => {
            Some("transfer")
        }
        Error::Network(_) | Error::ReleaseNotFound => Some("http"),
        _ => None,
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Stage {
    Check,
    Download,
}

async fn with_fallback<T, F: std::future::Future<Output = Result<T, Error>>>(
    sources: &[Source],
    stage: Stage,
    mut attempt: impl FnMut(Source) -> F,
) -> Result<(Source, T), &'static str> {
    for &source in sources {
        let start = Instant::now();
        let result = attempt(source).await;
        let elapsed_ms = start.elapsed().as_millis() as u64;
        match result {
            Ok(value) => {
                tracing::info!(target: "drift::update", ?stage, ?source, elapsed_ms, "request succeeded");
                return Ok((source, value));
            }
            Err(error) => {
                let reason = network_failure(&error).or_else(|| {
                    (stage == Stage::Check
                        && matches!(
                            error,
                            Error::Serialization(_)
                                | Error::TargetNotFound(_)
                                | Error::TargetsNotFound(_)
                        ))
                    .then_some("invalid manifest")
                });
                if let Some(reason) = reason {
                    tracing::warn!(target: "drift::update", ?stage, ?source, elapsed_ms, reason, "request failed");
                    continue;
                }
                tracing::error!(target: "drift::update", ?stage, ?source, elapsed_ms, "update rejected; not retrying");
                return Err("update rejected");
            }
        }
    }
    Err("all update sources unavailable")
}

#[tauri::command]
pub async fn check_app_update(webview: Webview) -> Result<Option<UpdateInfo>, &'static str> {
    if webview.label() != "control" {
        return Err("not control");
    }
    if webview.app_handle().state::<RuntimePaths>().is_portable() {
        return Err("portable updater disabled");
    }
    let config = webview.config();
    let endpoint = config
        .plugins
        .0
        .get("updater")
        .and_then(|value| value["endpoints"][0].as_str())
        .ok_or("missing updater endpoint")?;
    let sources = sources(&config.identifier, endpoint)?;
    let view = &webview;
    let (source, result) = with_fallback(sources, Stage::Check, |source| async move {
        let updater = view
            .updater_builder()
            .endpoints(vec![source.url(endpoint)?])?
            .header("Cache-Control", "no-cache")?
            .timeout(CHECK_TIMEOUT)
            .configure_client(|client| {
                client
                    .connect_timeout(CHECK_TIMEOUT)
                    .read_timeout(Duration::from_secs(20))
                    .referer(false)
                    .redirect(Policy::custom(|attempt| {
                        if attempt.previous().len() < 5
                            && attempt
                                .previous()
                                .first()
                                .is_some_and(|initial| redirect_allowed(initial, attempt.url()))
                        {
                            attempt.follow()
                        } else {
                            attempt.stop()
                        }
                    }))
            })
            .build()?;
        updater.check().await
    })
    .await?;
    let Some(mut update) = result else {
        return Ok(None);
    };
    validate_update(&update, source).inspect_err(|reason| {
        tracing::warn!(target: "drift::update", ?source, reason, "rejected update");
    })?;
    let version = update.version.clone();
    let body = update.body.take().filter(|_| !source.is_mirror());
    let rid = webview
        .resources_table()
        .add(PendingUpdate { update, sources });
    Ok(Some(UpdateInfo { rid, version, body }))
}

#[tauri::command]
pub async fn install_app_update(
    webview: Webview,
    rid: ResourceId,
    on_event: Channel<DownloadEvent>,
) -> Result<(), &'static str> {
    if webview.label() != "control" {
        return Err("not control");
    }
    if webview.app_handle().state::<RuntimePaths>().is_portable() {
        return Err("portable updater disabled");
    }
    let pending = webview
        .resources_table()
        .take::<PendingUpdate>(rid)
        .map_err(|_| "missing update")?;
    let original = &pending.update;
    let progress = &on_event;
    let (source, bytes) = with_fallback(pending.sources, Stage::Download, |source| async move {
        let mut update = original.clone();
        update.download_url = source.url(original.download_url.as_str())?;
        let mut started = false;
        update
            .download(
                |chunk_length, content_length| {
                    if !started {
                        started = true;
                        let _ = progress.send(DownloadEvent::Started { content_length });
                    }
                    let _ = progress.send(DownloadEvent::Progress { chunk_length });
                },
                || {},
            )
            .await
    })
    .await?;
    let _ = on_event.send(DownloadEvent::Finished);
    original.install(bytes).map_err(|_| {
        tracing::error!(target: "drift::update", ?source, "install failed");
        "install failed"
    })
}

fn is_release_version(version: &str) -> bool {
    let mut core_and_metadata = version.split('+');
    let core_and_prerelease = core_and_metadata.next().unwrap_or_default();
    let build = core_and_metadata.next();
    if core_and_metadata.next().is_some() || build.is_some_and(|value| value.is_empty()) {
        return false;
    }
    if let Some(build) = build {
        if !build.split('.').all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
        }) {
            return false;
        }
    }

    let mut core_and_prerelease = core_and_prerelease.splitn(2, '-');
    let core = core_and_prerelease.next().unwrap_or_default();
    let prerelease = core_and_prerelease.next();
    let core_parts: Vec<_> = core.split('.').collect();
    if core_parts.len() != 3
        || !core_parts.iter().all(|part| {
            !part.is_empty()
                && part.bytes().all(|byte| byte.is_ascii_digit())
                && (part == &"0" || !part.starts_with('0'))
        })
    {
        return false;
    }
    prerelease.is_none_or(|value| {
        !value.is_empty()
            && value.split('.').all(|part| {
                !part.is_empty()
                    && part
                        .bytes()
                        .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
                    && (part.len() == 1
                        || !part.starts_with('0')
                        || !part.bytes().all(|byte| byte.is_ascii_digit()))
            })
    })
}

#[tauri::command]
pub async fn get_portable_update(webview: Webview) -> Result<PortableUpdateInfo, &'static str> {
    if webview.label() != "control" {
        return Err("not control");
    }
    if !webview.app_handle().state::<RuntimePaths>().is_portable() {
        return Err("portable updater unavailable");
    }

    let client = reqwest::Client::builder()
        .connect_timeout(CHECK_TIMEOUT)
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|_| "portable release unavailable")?;
    let response = client
        .get(RELEASE_MANIFEST)
        .header("Cache-Control", "no-cache")
        .send()
        .await
        .map_err(|error| {
            tracing::warn!(target: "drift::update", error = %error, "portable release manifest request failed");
            "portable release unavailable"
        })?
        .error_for_status()
        .map_err(|error| {
            tracing::warn!(target: "drift::update", error = %error, "portable release manifest returned an error");
            "portable release unavailable"
        })?;
    let manifest = response
        .json::<serde_json::Value>()
        .await
        .map_err(|error| {
            tracing::warn!(target: "drift::update", error = %error, "portable release manifest is invalid JSON");
            "portable release unavailable"
        })?;
    let version = manifest["version"]
        .as_str()
        .filter(|version| is_release_version(version))
        .ok_or("portable release unavailable")?
        .to_string();
    Ok(PortableUpdateInfo {
        download_url: format!(
            "{RELEASES}/download/v{version}/drift-{version}-windows-x64-portable.zip"
        ),
        version,
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppVersion {
    pub version: String,
    pub portable: bool,
}

#[tauri::command]
pub fn get_app_version(app: tauri::AppHandle) -> AppVersion {
    let portable = app.state::<RuntimePaths>().is_portable();
    AppVersion {
        version: app.package_info().version.to_string(),
        portable,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::future::ready;

    #[tokio::test]
    async fn unavailable_sources_are_tried_once_in_order() {
        for stage in [Stage::Check, Stage::Download] {
            let mut calls = Vec::new();
            let result = with_fallback(SOURCES, stage, |source| {
                calls.push(source);
                ready(match source {
                    Source::Github => Err(Error::ReleaseNotFound),
                    Source::MirrorOrg => Err(Error::Network("503".into())),
                    _ => Ok(42),
                })
            })
            .await;
            assert_eq!(result, Ok((Source::MirrorCom, 42)));
            assert_eq!(
                calls,
                [Source::Github, Source::MirrorOrg, Source::MirrorCom]
            );
            assert!(
                with_fallback(SOURCES, stage, |_| ready(Err::<(), _>(Error::Network(
                    "offline".into()
                ))))
                .await
                .is_err()
            );
        }
    }

    #[tokio::test]
    async fn authoritative_no_update_and_failed_verification_stop_retries() {
        let result = with_fallback(SOURCES, Stage::Check, |source| {
            assert_eq!(source, Source::Github);
            ready(Ok(None::<String>))
        })
        .await;
        assert_eq!(result, Ok((Source::Github, None)));
        let result = with_fallback(SOURCES, Stage::Download, |source| {
            assert_eq!(source, Source::Github);
            ready(Err::<(), _>(Error::Minisign(
                minisign_verify::Error::InvalidSignature,
            )))
        })
        .await;
        assert_eq!(result, Err("update rejected"));
    }

    #[test]
    fn production_and_test_endpoints_do_not_mix() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let prod = config["plugins"]["updater"]["endpoints"][0]
            .as_str()
            .unwrap();
        let identifier = config["identifier"].as_str().unwrap();
        let test_id = "com.proudzhao.drift.updater-test";
        assert_eq!(sources(identifier, prod), Ok(SOURCES));
        assert_eq!(
            sources(test_id, LOCAL_ENDPOINT).unwrap(),
            &[Source::Isolated]
        );
        assert!(sources(test_id, prod).is_err());
        assert!(sources(identifier, LOCAL_ENDPOINT).is_err());
        for (source, prefix) in [
            (Source::MirrorOrg, "https://gh-proxy.org/"),
            (Source::MirrorCom, "https://gh-proxy.com/"),
        ] {
            assert_eq!(
                source.url(prod).unwrap().as_str(),
                format!("{prefix}{prod}")
            );
        }
    }

    #[test]
    fn only_expected_release_assets_and_github_redirects_are_allowed() {
        for (platform, suffix) in [
            ("windows-x86_64", "windows-x64-setup.exe"),
            ("windows-x86_64", "windows-x64.msi"),
            ("darwin-aarch64", "darwin-aarch64.app.tar.gz"),
            ("darwin-x86_64", "darwin-x64.app.tar.gz"),
        ] {
            let asset = format!("{RELEASES}/download/v1.2.3/drift-1.2.3-{suffix}");
            let url = Url::parse(&asset).unwrap();
            assert!(asset_name(platform, "1.2.3", &url).is_some());
            assert!(asset_name(platform, "1.2.4", &url).is_none());
            for invalid in [
                asset.replace("proudzhao", "other"),
                format!("{asset}?token=something"),
                asset.replace("https:", "http:"),
                asset.replace("github.com", "github.com.example.org"),
            ] {
                assert!(asset_name(platform, "1.2.3", &Url::parse(&invalid).unwrap()).is_none());
            }
            let cdn = Url::parse("https://release-assets.githubusercontent.com/file").unwrap();
            assert!(redirect_allowed(&url, &cdn));
            assert!(!redirect_allowed(
                &url,
                &Url::parse(LOCAL_ENDPOINT).unwrap()
            ));
            assert!(!redirect_allowed(
                &Source::MirrorOrg.url(&asset).unwrap(),
                &cdn
            ));
        }
    }

    #[test]
    fn rejects_old_signing_dates_and_wrong_windows_versions() {
        let comment = "timestamp:101\tfile:drift_1.2.3_x64-setup.exe";
        assert!(valid_comment(comment, "setup.exe", "1.2.3", 100));
        assert!(!valid_comment(comment, "setup.exe", "1.2.3", 101));
        assert!(!valid_comment(comment, "setup.exe", "1.2.4", 100));
        assert!(!valid_comment(comment, "setup.msi", "1.2.3", 100));
        assert!(valid_comment(
            "timestamp:101\tfile:drift.app.tar.gz",
            "mac.app.tar.gz",
            "1.2.3",
            100
        ));
    }

    #[test]
    fn portable_release_versions_are_strict_semver_like_values() {
        for version in [
            "1.3.4",
            "1.3.4-beta.1",
            "1.3.4+build.7",
            "1.3.4-beta.1+build.7",
        ] {
            assert!(is_release_version(version), "{version}");
        }
        for version in ["1.3", "01.3.4", "1.3.4/../../x", "1.3.4?x", "1.3.4..beta"] {
            assert!(!is_release_version(version), "{version}");
        }
    }
}
