use super::{segment, Part, Sample, State, Ticket, Timeline};
use reqwest::header::{
    HeaderValue, ACCEPT_ENCODING, CONTENT_ENCODING, CONTENT_TYPE, COOKIE, REFERER,
};
pub use segment::Danmaku;
use serde::{Deserialize, Serialize};
use std::future::Future;
use std::time::Duration;
use tokio::{runtime::Handle, sync::oneshot, task::JoinHandle};

const API: &str = "https://api.bilibili.com";
const DM_VIEW: &str = "/x/v2/dm/web/view";
const DM_SEGMENT: &str = "/x/v2/dm/web/seg.so";
const MAX_METADATA: usize = 512 * 1024;
const TIMEOUT: Duration = Duration::from_secs(4);

#[derive(Clone)]
pub struct Source {
    client: reqwest::Client,
    use_login: bool,
}

fn session_header(value: &str) -> Option<HeaderValue> {
    if value.is_empty() || value.contains(';') {
        return None;
    }
    let mut header = HeaderValue::from_str(&format!("SESSDATA={value}")).ok()?;
    header.set_sensitive(true);
    Some(header)
}

fn login_header() -> Option<HeaderValue> {
    use crate::bilibili::session;
    let bundle = session::load_cookie_bundle().ok()??;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()?;
    if session::is_expired(bundle.expires_at, now.as_secs() as i64) {
        return None;
    }
    session_header(&bundle.sessdata)
}

impl Source {
    pub fn new(use_login: bool) -> Result<Self, reqwest::Error> {
        reqwest::Client::builder()
            .https_only(true)
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .no_gzip()
            .no_brotli()
            .no_deflate()
            .timeout(TIMEOUT)
            .user_agent("Mozilla/5.0")
            .build()
            .map(|client| Self { client, use_login })
    }

    async fn get(
        &self,
        path: &str,
        query: &[(&str, String)],
        limit: usize,
    ) -> Result<Vec<u8>, Failure> {
        let request = self
            .client
            .get(format!("{API}{path}"))
            .query(query)
            .header(ACCEPT_ENCODING, "identity")
            .header(REFERER, "https://www.bilibili.com/");
        if self.use_login && matches!(path, DM_VIEW | DM_SEGMENT) {
            if let Some(cookie) = tokio::task::spawn_blocking(login_header)
                .await
                .ok()
                .flatten()
            {
                let logged_in = request
                    .try_clone()
                    .ok_or(Failure::Transport)?
                    .header(COOKIE, cookie);
                match Self::fetch(logged_in, path, limit).await {
                    Err(Failure::LoginExpired) => (),
                    result => return result,
                }
            }
        }
        Self::fetch(request, path, limit).await
    }

    async fn fetch(
        request: reqwest::RequestBuilder,
        path: &str,
        limit: usize,
    ) -> Result<Vec<u8>, Failure> {
        let mut response = request.send().await.map_err(Failure::transport)?;
        if response.status() == reqwest::StatusCode::UNAUTHORIZED {
            return Err(Failure::LoginExpired);
        }
        if response.status() != reqwest::StatusCode::OK {
            return Err(Failure::Http);
        }
        let unexpected = path == DM_SEGMENT
            && response.headers().get(CONTENT_TYPE).is_some_and(|value| {
                value.to_str().is_ok_and(|value| {
                    !matches!(
                        value.split(';').next().map(str::trim),
                        Some("application/octet-stream" | "application/x-protobuf")
                    )
                })
            });
        if response
            .headers()
            .get_all(CONTENT_ENCODING)
            .iter()
            .any(|value| value != "identity")
        {
            return Err(Failure::Encoding);
        }
        if response
            .content_length()
            .is_some_and(|length| length > limit as u64)
        {
            return Err(Failure::TooLarge);
        }
        let mut body = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(Failure::transport)? {
            if chunk.len() > limit - body.len() {
                return Err(Failure::TooLarge);
            }
            body.extend_from_slice(&chunk);
        }
        if matches!(path, DM_VIEW | DM_SEGMENT)
            && body.first() == Some(&b'{')
            && serde_json::from_slice::<View>(&body).is_ok_and(|view| view.code == -101)
        {
            return Err(Failure::LoginExpired);
        }
        if unexpected {
            return Err(Failure::UnexpectedContent);
        }
        Ok(body)
    }

    async fn metadata(&self, media_id: String, cid: u64) -> Result<Metadata, Failure> {
        let (aid, page) = if let Some((key, id)) = pgc_query(&media_id) {
            let body = self
                .get(
                    "/pgc/view/web/season",
                    &[(key, id.to_string())],
                    MAX_METADATA,
                )
                .await?;
            (episode_aid(&body, key, id, cid)?, 1)
        } else {
            let body = self
                .get(
                    "/x/web-interface/view",
                    &[("bvid", media_id.clone())],
                    MAX_METADATA,
                )
                .await?;
            view_part(&body, &media_id, cid)?
        };
        let body = self.get(DM_VIEW, &dm_query(aid, cid), MAX_METADATA).await?;
        let (segment_ms, segment_count) =
            segment::segment_layout(&body).map_err(|_| Failure::Malformed)?;
        Ok(Metadata {
            page,
            part: Part {
                aid,
                cid,
                segment_ms,
                segment_count,
            },
        })
    }

    async fn segment(&self, ticket: Ticket) -> Result<Vec<u8>, Failure> {
        let [kind, oid, pid] = dm_query(ticket.aid, ticket.cid);
        self.get(
            DM_SEGMENT,
            &[kind, oid, pid, ("segment_index", ticket.index.to_string())],
            segment::MAX_SEGMENT_BYTES,
        )
        .await
    }
}

fn dm_query(aid: u64, cid: u64) -> [(&'static str, String); 3] {
    [
        ("type", "1".into()),
        ("oid", cid.to_string()),
        ("pid", aid.to_string()),
    ]
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
enum Failure {
    LoginExpired,
    Timeout,
    Transport,
    Http,
    Encoding,
    UnexpectedContent,
    TooLarge,
    Malformed,
    PartNotFound,
}

pub(crate) fn pgc_query(media_id: &str) -> Option<(&'static str, u64)> {
    let (key, digits) = if let Some(ep) = media_id.strip_prefix("ep") {
        ("ep_id", ep)
    } else {
        ("season_id", media_id.strip_prefix("ss")?)
    };
    let id = digits.parse::<u64>().ok()?;
    (id > 0 && id <= 9_007_199_254_740_991 && digits == id.to_string()).then_some((key, id))
}

#[derive(Deserialize)]
struct SeasonView {
    code: i64,
    result: Option<Season>,
}

#[derive(Deserialize)]
struct Season {
    season_id: u64,
    #[serde(default)]
    episodes: Vec<Episode>,
    #[serde(default)]
    section: Vec<Section>,
}

#[derive(Deserialize)]
struct Section {
    #[serde(default)]
    episodes: Vec<Episode>,
}

#[derive(Deserialize)]
struct Episode {
    id: u64,
    #[serde(default)]
    aid: u64,
    #[serde(default)]
    cid: u64,
}

fn episode_aid(body: &[u8], key: &str, id: u64, cid: u64) -> Result<u64, Failure> {
    let view: SeasonView = serde_json::from_slice(body).map_err(|_| Failure::Malformed)?;
    if view.code != 0 {
        return Err(Failure::Http);
    }
    let season = view.result.ok_or(Failure::Malformed)?;
    if season.season_id == 0 || (key == "season_id" && season.season_id != id) {
        return Err(Failure::PartNotFound);
    }
    let mut matches = season
        .episodes
        .into_iter()
        .chain(
            season
                .section
                .into_iter()
                .flat_map(|section| section.episodes),
        )
        .filter(|ep| ep.cid == cid && ep.id != 0 && ep.aid != 0 && (key != "ep_id" || ep.id == id));
    let episode = matches.next().ok_or(Failure::PartNotFound)?;
    if matches.any(|other| other.id != episode.id || other.aid != episode.aid) {
        return Err(Failure::Malformed);
    }
    Ok(episode.aid)
}

impl Failure {
    fn transport(error: reqwest::Error) -> Self {
        if error.is_timeout() {
            Self::Timeout
        } else {
            Self::Transport
        }
    }
}

#[derive(Deserialize)]
struct View {
    code: i64,
    data: Option<Video>,
}

#[derive(Deserialize)]
struct Video {
    bvid: String,
    aid: u64,
    pages: Vec<Page>,
}

#[derive(Deserialize)]
struct Page {
    page: u32,
    cid: u64,
}

fn view_part(body: &[u8], bvid: &str, cid: u64) -> Result<(u64, u32), Failure> {
    let view: View = serde_json::from_slice(body).map_err(|_| Failure::Malformed)?;
    if view.code != 0 {
        return Err(Failure::Http);
    }
    let video = view
        .data
        .filter(|video| video.bvid == bvid && video.aid != 0)
        .ok_or(Failure::Malformed)?;
    let mut pages = video
        .pages
        .iter()
        .filter(|page| page.cid == cid && page.page > 0);
    let part = pages.next().ok_or(Failure::PartNotFound)?;
    if pages.next().is_some()
        || video
            .pages
            .iter()
            .filter(|page| page.page == part.page)
            .count()
            != 1
    {
        return Err(Failure::Malformed);
    }
    Ok((video.aid, part.page))
}

struct Metadata {
    page: u32,
    part: Part,
}

struct Job<T> {
    task: JoinHandle<()>,
    result: oneshot::Receiver<Result<T, Failure>>,
}

impl<T: Send + 'static> Job<T> {
    fn spawn(
        runtime: &Handle,
        work: impl Future<Output = Result<T, Failure>> + Send + 'static,
    ) -> Self {
        let (send, result) = oneshot::channel();
        let task = runtime.spawn(async move {
            let _ = send.send(work.await);
        });
        Self { task, result }
    }

    fn poll(&mut self) -> Option<Result<T, Failure>> {
        match self.result.try_recv() {
            Ok(result) => Some(result),
            Err(oneshot::error::TryRecvError::Empty) => None,
            Err(oneshot::error::TryRecvError::Closed) => Some(Err(Failure::Transport)),
        }
    }
}

impl<T> Drop for Job<T> {
    fn drop(&mut self) {
        self.task.abort();
    }
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostics {
    confirmed: bool,
    due: usize,
    segments_loaded: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    failure: Option<Failure>,
}

impl Diagnostics {
    pub fn confirmed(&self) -> bool {
        self.confirmed
    }
}

pub struct Observation<'a> {
    pub media_id: &'a str,
    pub page: u32,
    pub cid: Option<u64>,
    pub ready: bool,
    pub position_ms: u64,
    pub wall_ms: u64,
    pub rate: f64,
    pub state: &'a str,
}

#[derive(Default)]
pub struct Driver {
    timeline: Timeline,
    generation: u64,
    identity: Option<(String, u64)>,
    metadata: Option<Job<Metadata>>,
    result: Option<Result<Metadata, Failure>>,
    bound: bool,
    conflicted: bool,
    segments: Vec<(Ticket, Job<Vec<u8>>)>,
}

impl Driver {
    pub fn epoch(&self) -> u64 {
        self.timeline.epoch
    }

    pub fn invalidate(&mut self) {
        self.generation = self.timeline.reset_media();
        self.identity = None;
        self.metadata = None;
        self.result = None;
        self.bound = false;
        self.conflicted = false;
        self.segments.clear();
    }

    fn suspend(&mut self) {
        self.timeline.suspend();
        self.segments.clear();
    }

    pub fn observe(
        &mut self,
        observation: Observation<'_>,
        runtime: &Handle,
        source: &Source,
    ) -> (Diagnostics, Vec<Danmaku>) {
        let mut diagnostics = Diagnostics::default();
        let Some(cid) = observation
            .cid
            .filter(|_| observation.ready && self.generation != 0 && !self.conflicted)
        else {
            self.suspend();
            return (diagnostics, vec![]);
        };
        if let Some((media_id, current_cid)) = &self.identity {
            if media_id != observation.media_id || *current_cid != cid {
                self.suspend();
                self.metadata = None;
                self.conflicted = true;
                return (diagnostics, vec![]);
            }
        } else {
            let media_id = observation.media_id.to_owned();
            self.identity = Some((media_id.clone(), cid));
            let source = source.clone();
            self.metadata = Some(Job::spawn(runtime, async move {
                source.metadata(media_id, cid).await
            }));
        }
        if let Some(result) = self.metadata.as_mut().and_then(Job::poll) {
            self.metadata = None;
            self.result = Some(result);
        }
        let Some(result) = &self.result else {
            return (diagnostics, vec![]);
        };
        let metadata = match result {
            Ok(metadata) if metadata.page == observation.page => metadata,
            Ok(_) => {
                self.suspend();
                return (diagnostics, vec![]);
            }
            Err(error) => {
                diagnostics.failure = Some(*error);
                return (diagnostics, vec![]);
            }
        };
        if !self.bound {
            self.bound = self
                .timeline
                .confirm(self.generation, metadata.part, Some(cid), true);
        }
        if !self.bound {
            return (diagnostics, vec![]);
        }
        diagnostics.confirmed = true;
        let state = match observation.state {
            "sampled" => State::Playing,
            "paused" => State::Paused,
            "buffering" => State::Buffering,
            "seeking" => State::Seeking,
            _ => State::Ended,
        };
        let due = self.timeline.observe(
            self.generation,
            Sample {
                position_ms: observation.position_ms,
                wall_ms: observation.wall_ms,
                rate: observation.rate,
                state,
            },
        );
        diagnostics.due = due.len();
        self.segments.retain_mut(|(ticket, job)| {
            if !self.timeline.is_pending(*ticket) {
                return false;
            }
            let Some(result) = job.poll() else {
                return true;
            };
            match result {
                Ok(body) => match self.timeline.complete(*ticket, 200, &body) {
                    Some(Ok(())) => diagnostics.segments_loaded += 1,
                    Some(Err(_)) => diagnostics.failure = Some(Failure::Malformed),
                    None => {}
                },
                Err(error) => {
                    self.timeline.fail(*ticket);
                    diagnostics.failure = Some(error);
                }
            }
            false
        });
        for ticket in self.timeline.requests() {
            let source = source.clone();
            self.segments.push((
                ticket,
                Job::spawn(runtime, async move { source.segment(ticket).await }),
            ));
        }
        (diagnostics, due)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const BVID: &str = "BV1nJ411z7fe";

    #[test]
    fn session_header_is_sensitive_and_contains_only_one_cookie() {
        let header = session_header("test").unwrap();
        assert!(header.is_sensitive());
        assert_eq!(header, "SESSDATA=test");
        for invalid in ["", "a; b=1", "a\nb"] {
            assert!(session_header(invalid).is_none());
        }
    }

    #[test]
    fn pgc_requires_route_and_player_to_agree() {
        let season = br#"{"code":0,"result":{"season_id":1172,"episodes":[{"id":21265,"aid":52307583,"cid":91549662}],"section":[{"episodes":[{"id":22,"aid":33,"cid":44}]}]}}"#;
        assert_eq!(pgc_query("ep21265"), Some(("ep_id", 21265)));
        assert_eq!(pgc_query("ss1172"), Some(("season_id", 1172)));
        for invalid in [
            "ep",
            "ep0",
            "ep+1",
            "ss0001",
            "ep1&cid=22",
            "ss9007199254740992",
        ] {
            assert_eq!(pgc_query(invalid), None);
        }
        assert_eq!(episode_aid(season, "ep_id", 21265, 91549662), Ok(52307583));
        assert_eq!(episode_aid(season, "season_id", 1172, 44), Ok(33));
        assert_eq!(
            episode_aid(season, "season_id", 1173, 44),
            Err(Failure::PartNotFound)
        );
        assert_eq!(
            episode_aid(season, "ep_id", 21265, 44),
            Err(Failure::PartNotFound)
        );
    }

    #[test]
    fn metadata_maps_a_candidate_to_exactly_one_part() {
        let view = br#"{"code":0,"data":{"bvid":"BV1nJ411z7fe","aid":11,"pages":[{"page":1,"cid":22},{"page":2,"cid":33}]}}"#;
        assert_eq!(view_part(view, BVID, 33), Ok((11, 2)));
        assert_eq!(view_part(view, BVID, 55), Err(Failure::PartNotFound));
        assert_eq!(view_part(view, "BVotherVideo", 33), Err(Failure::Malformed));
        let ambiguous = br#"{"code":0,"data":{"bvid":"BV1nJ411z7fe","aid":11,"pages":[{"page":1,"cid":33},{"page":2,"cid":33}]}}"#;
        assert_eq!(view_part(ambiguous, BVID, 33), Err(Failure::Malformed));
    }

    #[test]
    fn layout_rejects_empty_invalid_and_ambiguous_metadata() {
        let valid = [0x22, 0x06, 0x08, 0xc0, 0xfc, 0x15, 0x10, 0x05];
        assert_eq!(segment::segment_layout(&valid), Ok((360_000, 5)));
        assert!(segment::segment_layout(&[]).is_err());
        assert!(segment::segment_layout(&valid[..7]).is_err());
        assert!(segment::segment_layout(&[valid, valid].concat()).is_err());
    }

    #[tokio::test]
    async fn readiness_route_and_identity_conflict_stop_output() {
        let source = Source::new(false).unwrap();
        let runtime = Handle::current();
        let mut driver = Driver::default();
        driver.invalidate();
        let part = Part {
            aid: 11,
            cid: 33,
            segment_ms: 360_000,
            segment_count: 5,
        };
        driver.identity = Some((BVID.into(), part.cid));
        driver.result = Some(Ok(Metadata { page: 2, part }));
        let incoming = |page, cid, ready| Observation {
            media_id: BVID,
            page,
            cid,
            ready,
            position_ms: 0,
            wall_ms: 0,
            rate: 1.0,
            state: "seeking",
        };
        let observe = |driver: &mut Driver, sample| driver.observe(sample, &runtime, &source).0;
        assert!(!observe(&mut driver, incoming(2, Some(33), false)).confirmed);
        assert!(!observe(&mut driver, incoming(1, Some(33), true)).confirmed);
        assert!(observe(&mut driver, incoming(2, Some(33), true)).confirmed);
        assert!(driver.segments.is_empty());
        assert!(!observe(&mut driver, incoming(2, Some(22), true)).confirmed);
        assert!(!observe(&mut driver, incoming(2, Some(33), true)).confirmed);
        driver.invalidate();
        assert!(driver.result.is_none());
        assert!(!driver.conflicted);
    }

    #[tokio::test]
    async fn seek_and_invalidation_discard_completed_but_unpolled_jobs() {
        let source = Source::new(false).unwrap();
        let runtime = Handle::current();
        let mut driver = Driver::default();
        driver.invalidate();
        let part = Part {
            aid: 11,
            cid: 33,
            segment_ms: 360_000,
            segment_count: 1,
        };
        driver.identity = Some((BVID.into(), part.cid));
        driver.result = Some(Ok(Metadata { page: 2, part }));
        driver.bound = driver
            .timeline
            .confirm(driver.generation, part, Some(33), true);
        driver.timeline.observe(
            driver.generation,
            Sample {
                position_ms: 0,
                wall_ms: 0,
                rate: 1.0,
                state: State::Playing,
            },
        );
        let ticket = driver.timeline.requests()[0];
        let completed = Job::spawn(&runtime, async { Ok(Vec::new()) });
        tokio::task::yield_now().await;
        assert!(completed.task.is_finished());
        driver.segments.push((ticket, completed));
        let (diagnostics, due) = driver.observe(
            Observation {
                media_id: BVID,
                page: 2,
                cid: Some(33),
                ready: true,
                position_ms: 23_000,
                wall_ms: 10,
                rate: 1.0,
                state: "seeking",
            },
            &runtime,
            &source,
        );
        assert_eq!(diagnostics.segments_loaded, 0);
        assert_eq!(diagnostics.due, 0);
        assert!(due.is_empty());
        assert!(driver.segments.is_empty());
        assert!(!driver.timeline.is_pending(ticket));

        driver.metadata = Some(Job::spawn(&runtime, async move {
            Ok(Metadata { page: 2, part })
        }));
        tokio::task::yield_now().await;
        assert!(driver.metadata.as_ref().unwrap().task.is_finished());
        driver.invalidate();
        assert!(driver.metadata.is_none());
        assert!(driver.result.is_none());
        assert!(!driver.bound);
    }
}
