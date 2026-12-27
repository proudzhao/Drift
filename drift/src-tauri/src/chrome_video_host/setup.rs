#[cfg(windows)]
use super::registry::Registration;
#[cfg(target_os = "macos")]
use super::{chrome_data_dir, update_registration};
use super::{
    open_local, read_registration, redirected, registration_path, stage_registration, Manifest,
};
use crate::chrome_video_setup::{Action, Files, SetupStatus};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use tauri::{Manager, WebviewWindow};
use tauri_plugin_opener::OpenerExt;

const ASSETS: [&str; 5] = [
    "manifest.json",
    "host.js",
    "worker.js",
    "capture.js",
    "store-icon-128.png",
];
const RECEIPT: &str = ".drift-assets.json";
type Assets = BTreeMap<String, Vec<u8>>;
type Receipt = BTreeMap<String, String>;

pub(crate) fn run(window: &WebviewWindow, action: Action) -> Result<SetupStatus, String> {
    let runtime = window.app_handle().state::<crate::runtime::RuntimePaths>();
    #[cfg(target_os = "macos")]
    let data = chrome_data_dir().ok_or("无法定位当前用户的 Chrome 目录")?;
    #[cfg(windows)]
    let data = if runtime.is_portable() {
        runtime
            .config_dir(&window.app_handle())
            .map_err(|_| "无法定位 Drift 便携配置目录")?
    } else {
        window
            .path()
            .app_local_data_dir()
            .map_err(|_| "无法定位 Drift 本机目录")?
    };
    #[cfg(target_os = "macos")]
    let app_data = window
        .path()
        .app_data_dir()
        .map_err(|_| "无法定位 Drift 数据目录")?;
    #[cfg(windows)]
    let app_data = &data;
    #[cfg(debug_assertions)]
    let (source, folder) = (
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../chrome-extension"),
        app_data.join("chrome-extension-preview"),
    );
    #[cfg(not(debug_assertions))]
    let source = if runtime.is_portable() {
        runtime.executable_dir().join("chrome-extension")
    } else {
        window
            .path()
            .resource_dir()
            .map_err(|_| "无法定位应用资源")?
            .join("chrome-extension")
    };
    #[cfg(not(debug_assertions))]
    let folder = if runtime.is_portable() {
        app_data.join("chrome-video/extension")
    } else {
        app_data.join("chrome-extension")
    };
    let executable = std::env::current_exe().map_err(|_| "无法定位 Drift 应用")?;
    #[cfg(target_os = "macos")]
    let executable = executable
        .canonicalize()
        .map_err(|_| "无法定位 Drift 应用")?;
    let setup = Setup {
        source,
        folder,
        registration: if runtime.is_portable() {
            data.join("chrome-video/host.json")
        } else {
            registration_path(&data)
        },
        #[cfg(windows)]
        registry: Registration::chrome(),
        manifest: Manifest::new(executable),
    };
    let open = matches!(action, Action::OpenFolder);
    let status = setup.apply(action)?;
    if open {
        if status.files != Files::Ready {
            return Err("请先检查或更新扩展文件".into());
        }
        window
            .app_handle()
            .opener()
            .open_path(status.folder.to_string_lossy().to_string(), None::<&str>)
            .map_err(|_| "无法打开扩展目录，请复制路径后手动打开")?;
    }
    Ok(status)
}

struct Setup {
    source: PathBuf,
    folder: PathBuf,
    registration: PathBuf,
    #[cfg(windows)]
    registry: Registration,
    manifest: Manifest,
}

#[derive(PartialEq)]
enum HostState {
    Missing,
    Registered,
    Stale(PathBuf),
}

impl Setup {
    fn host_state(&self) -> io::Result<HostState> {
        #[cfg(windows)]
        let linked = self.registry.linked(&self.registration)?;
        #[cfg(target_os = "macos")]
        let linked = true;
        let Some(previous) = read_registration(&self.registration)? else {
            return Ok(HostState::Missing);
        };
        if previous == self.manifest {
            return Ok(if linked {
                HostState::Registered
            } else {
                HostState::Missing
            });
        }
        let old = &previous.path;
        if previous != Manifest::new(old.clone())
            || !old.is_absolute()
            || old.file_name() != self.manifest.path.file_name()
        {
            return Err(io::ErrorKind::InvalidData.into());
        }
        #[cfg(windows)]
        {
            use std::path::{Component, Prefix};
            match old.components().next() {
                Some(Component::Prefix(prefix))
                    if matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)) =>
                {
                    ()
                }
                _ => return Err(io::ErrorKind::InvalidData.into()),
            }
        }
        match fs::symlink_metadata(old) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                Ok(HostState::Stale(previous.path))
            }
            Err(error) => Err(error),
            Ok(_) => Err(io::ErrorKind::AlreadyExists.into()),
        }
    }

    fn repair(&self, expected: &HostState) -> io::Result<()> {
        let staged = stage_registration(&self.registration, &self.manifest)?;
        if !matches!(expected, HostState::Stale(_)) || self.host_state()? != *expected {
            return Err(io::ErrorKind::AlreadyExists.into());
        }
        staged.persist(&self.registration)?;
        #[cfg(windows)]
        self.register(true)?;
        Ok(())
    }

    fn register(&self, install: bool) -> io::Result<()> {
        #[cfg(windows)]
        return self
            .registry
            .update(&self.registration, &self.manifest, install);
        #[cfg(target_os = "macos")]
        update_registration(&self.registration, &self.manifest, install)
    }

    fn apply(&self, action: Action) -> Result<SetupStatus, String> {
        let mut host = self.host_state().map_err(|error| match error.kind() {
            io::ErrorKind::AlreadyExists => {
                "助手已由其他安装注册。请先从原位置取消注册，再重新检查。"
            }
            _ => "无法验证助手注册信息。请检查文件和读取权限后重试。",
        })?;
        if matches!(action, Action::Repair) {
            if !matches!(host, HostState::Stale(_)) {
                return Err("注册状态已变化，请重新检查。".into());
            }
            self.repair(&host)
                .map_err(|_| "无法重新注册助手，请重新检查。")?;
            host = HostState::Registered;
        } else if matches!(host, HostState::Stale(_))
            && matches!(action, Action::Enable | Action::Unregister)
        {
            return Err("原应用已不在注册位置，请重新注册助手。".into());
        }
        let assets: io::Result<Assets> = ASSETS
            .iter()
            .map(|name| {
                let bytes = fs::read(self.source.join(name))?;
                Ok((name.to_string(), bytes))
            })
            .collect();
        let mut files = match &assets {
            Ok(assets) => inspect(&self.folder, assets).unwrap_or(Files::Conflict),
            Err(_) => Files::Unavailable,
        };
        if matches!(action, Action::Enable) {
            match files {
                Files::Unavailable => return Err("应用缺少扩展资源，请重新安装 Drift".into()),
                Files::Conflict => return Err("扩展目录存在冲突，未覆盖已有文件".into()),
                Files::Ready => (),
                Files::Missing | Files::Outdated => {
                    let assets = assets.map_err(|_| "无法读取扩展资源")?;
                    install(&self.folder, &assets)
                        .map_err(|_| "无法写入扩展目录，请检查权限后重试")?;
                    files = Files::Ready;
                }
            }
        }
        if matches!(action, Action::Enable | Action::Unregister) {
            let install = matches!(action, Action::Enable);
            self.register(install)
                .map_err(|_| "无法更改 Chrome 助手注册，请检查权限和安装路径")?;
            host = if install {
                HostState::Registered
            } else {
                HostState::Missing
            };
        }
        Ok(SetupStatus {
            registered: host == HostState::Registered,
            can_repair: matches!(host, HostState::Stale(_)),
            files,
            folder: self.folder.clone(),
        })
    }
}

fn read_local(path: &Path) -> io::Result<Option<Vec<u8>>> {
    let file = match open_local(path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    let mut bytes = Vec::new();
    file.take(1024 * 1024 + 1).read_to_end(&mut bytes)?;
    if bytes.len() > 1024 * 1024 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(Some(bytes))
}

fn fingerprint(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}

fn inspect(folder: &Path, assets: &Assets) -> io::Result<Files> {
    match fs::symlink_metadata(folder) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Files::Missing),
        Err(error) => return Err(error),
        Ok(metadata) if !metadata.is_dir() || redirected(&metadata) => return Ok(Files::Conflict),
        _ => (),
    }
    let receipt: Receipt = match read_local(&folder.join(RECEIPT))? {
        Some(bytes) => {
            let previous: Receipt = serde_json::from_slice(&bytes)?;
            if previous.keys().ne(assets.keys())
                || previous.values().any(|hash| {
                    hash.len() != 64 || !hash.bytes().all(|byte| byte.is_ascii_hexdigit())
                })
            {
                return Ok(Files::Conflict);
            }
            previous
        }
        None => Receipt::new(),
    };
    let mut state = if receipt.is_empty() {
        Files::Missing
    } else {
        Files::Ready
    };
    for (name, desired) in assets {
        let Some(current) = read_local(&folder.join(name))? else {
            state = Files::Missing;
            continue;
        };
        if current != *desired && receipt.get(name) != Some(&fingerprint(&current)) {
            return Ok(Files::Conflict);
        }
        if !receipt.is_empty() && receipt.get(name) != Some(&fingerprint(desired)) {
            state = Files::Outdated;
        }
    }
    Ok(state)
}

fn install(folder: &Path, assets: &Assets) -> io::Result<()> {
    fs::create_dir_all(folder)?;
    let receipt: Receipt = assets
        .iter()
        .map(|(name, data)| (name.clone(), fingerprint(data)))
        .collect();
    let receipt_bytes = serde_json::to_vec(&receipt)?;
    for (name, bytes) in assets
        .iter()
        .map(|(key, data)| (key.as_str(), data))
        .chain([(RECEIPT, &receipt_bytes)])
    {
        let path = folder.join(name);
        let mut staged = tempfile::NamedTempFile::new_in(folder)?;
        staged.write_all(bytes)?;
        staged.persist(path)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(target_os = "macos")]
    use std::os::unix::fs::symlink;

    fn fixture(root: &Path) -> Setup {
        let source = root.join("Resources/chrome-extension");
        fs::create_dir_all(&source).unwrap();
        for name in ASSETS {
            fs::write(source.join(name), name).unwrap();
        }
        Setup {
            source,
            folder: root.join("Application Support/Drift/chrome-extension"),
            registration: registration_path(&root.join("Chrome")),
            #[cfg(windows)]
            registry: Registration::isolated(root),
            manifest: Manifest::new(root.join("Drift.app/Contents/MacOS/drift")),
        }
    }

    #[test]
    fn moved_app_requires_explicit_repair_and_preserves_extension() {
        let temp = tempfile::tempdir().unwrap();
        let mut setup = fixture(temp.path());
        setup.apply(Action::Enable).unwrap();
        let original = fs::read(&setup.registration).unwrap();
        setup.manifest.path = temp.path().join("new/drift");
        let worker = setup.folder.join("worker.js");
        fs::write(&worker, "custom").unwrap();
        let status = setup.apply(Action::Status).unwrap();
        assert!(status.can_repair && !status.registered);
        assert!(setup.apply(Action::Enable).is_err());
        assert!(setup.apply(Action::Unregister).is_err());
        assert_eq!(fs::read(&setup.registration).unwrap(), original);
        let status = setup.apply(Action::Repair).unwrap();
        assert!(status.registered && !status.can_repair);
        assert!(setup.apply(Action::Status).unwrap().registered);
        assert_eq!(fs::read_to_string(worker).unwrap(), "custom");
        assert!(setup.apply(Action::Repair).is_err());
        setup.apply(Action::Unregister).unwrap();
    }

    #[test]
    fn repair_rechecks_old_target_and_rejects_foreign_or_invalid_files() {
        let temp = tempfile::tempdir().unwrap();
        let setup = fixture(temp.path());
        let old = temp.path().join("drift");
        fs::create_dir_all(setup.registration.parent().unwrap()).unwrap();
        let mut previous = Manifest::new(old.clone());
        let original = serde_json::to_vec(&previous).unwrap();
        fs::write(&setup.registration, &original).unwrap();
        let stale = setup.host_state().unwrap();
        fs::write(&old, "still installed").unwrap();
        assert!(setup.repair(&stale).is_err());
        assert!(setup.apply(Action::Repair).is_err());
        assert_eq!(fs::read(&setup.registration).unwrap(), original);
        fs::remove_file(old).unwrap();
        previous.allowed_origins.clear();
        for bytes in [
            serde_json::to_vec(&previous).unwrap(),
            b"invalid".to_vec(),
            vec![0; 8193],
        ] {
            fs::write(&setup.registration, &bytes).unwrap();
            assert!(setup.apply(Action::Status).is_err());
            assert!(setup.apply(Action::Repair).is_err());
            assert_eq!(fs::read(&setup.registration).unwrap(), bytes);
        }
    }

    #[test]
    fn status_is_read_only_and_update_preserves_other_files() {
        let temp = tempfile::tempdir().unwrap();
        let setup = fixture(temp.path());
        let initial = setup.apply(Action::Status).unwrap();
        assert!(!initial.registered);
        assert_eq!(initial.files, Files::Missing);
        assert!(!setup.folder.exists());
        assert!(!setup.registration.exists());
        assert!(setup.apply(Action::Enable).unwrap().registered);
        assert_eq!(setup.apply(Action::Status).unwrap().files, Files::Ready);
        let extra = setup.folder.join("notes.txt");
        fs::write(&extra, "keep").unwrap();
        fs::write(setup.source.join("worker.js"), "new version").unwrap();
        assert_eq!(setup.apply(Action::Status).unwrap().files, Files::Outdated);
        setup.apply(Action::Enable).unwrap();
        assert_eq!(
            fs::read_to_string(setup.folder.join("worker.js")).unwrap(),
            "new version"
        );
        fs::remove_file(setup.folder.join("capture.js")).unwrap();
        assert_eq!(setup.apply(Action::Status).unwrap().files, Files::Missing);
        setup.apply(Action::Enable).unwrap();
        assert!(!setup.apply(Action::Unregister).unwrap().registered);
        assert!(!setup.registration.exists());
        assert_eq!(setup.apply(Action::Status).unwrap().files, Files::Ready);
        assert_eq!(fs::read_to_string(extra).unwrap(), "keep");
    }

    #[test]
    fn modified_assets_block_updates_but_not_unregistration() {
        let temp = tempfile::tempdir().unwrap();
        let setup = fixture(temp.path());
        setup.apply(Action::Enable).unwrap();
        let worker = setup.folder.join("worker.js");
        fs::write(&worker, "personal edits").unwrap();
        fs::write(setup.source.join("capture.js"), "updated").unwrap();
        assert_eq!(setup.apply(Action::Status).unwrap().files, Files::Conflict);
        assert!(setup.apply(Action::Enable).is_err());
        assert_eq!(fs::read_to_string(worker).unwrap(), "personal edits");
        assert_eq!(
            fs::read_to_string(setup.folder.join("capture.js")).unwrap(),
            "capture.js"
        );
        fs::remove_file(setup.source.join("host.js")).unwrap();
        assert_eq!(
            setup.apply(Action::Status).unwrap().files,
            Files::Unavailable
        );
        assert!(!setup.apply(Action::Unregister).unwrap().registered);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn symlinks_and_unowned_files_never_trigger_registration() {
        let temp = tempfile::tempdir().unwrap();
        let setup = fixture(temp.path());
        fs::create_dir_all(setup.folder.parent().unwrap()).unwrap();
        symlink(&setup.source, &setup.folder).unwrap();
        assert!(setup.apply(Action::Enable).is_err());
        fs::remove_file(&setup.folder).unwrap();
        fs::create_dir(&setup.folder).unwrap();
        let target = setup.folder.join("host.js");
        symlink(setup.source.join("host.js"), &target).unwrap();
        assert!(setup.apply(Action::Enable).is_err());
        assert!(target.is_symlink());
        fs::remove_file(&target).unwrap();
        fs::write(&target, "unrelated").unwrap();
        assert!(setup.apply(Action::Enable).is_err());
        assert_eq!(fs::read_to_string(target).unwrap(), "unrelated");
        assert!(!setup.registration.exists());
    }
}
