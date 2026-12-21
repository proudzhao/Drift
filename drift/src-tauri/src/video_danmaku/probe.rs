use super::{segment, Part, Sample, State, Ticket, Timeline};
use reqwest::header::{ACCEPT_ENCODING, CONTENT_ENCODING, CONTENT_TYPE, REFERER};
pub use segment::Danmaku;
use serde::{Deserialize, Serialize};
use std::future::Future;
use std::time::Duration;
use tokio::{runtime::Handle, sync::oneshot, task::JoinHandle};

const API: &str = "https://api.bilibili.com";
const MAX_METADATA: usize = 512 * 1024;
const TIMEOUT: Duration = Duration::from_secs(4);

#[derive(Clone)]
pub struct Source(reqwest::Client);

impl Source {
    pub fn new() -> Result<Self, reqwest::Error> {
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
            .map(Self)
    }

    async fn get(
        &self,
        path: &str,
        query: &[(&str, String)],
        limit: usize,
    ) -> Result<Vec<u8>, Failure> {
        let mut response = self
            .0
            .get(format!("{API}{path}"))
            .query(query)
            .header(ACCEPT_ENCODING, "identity")
            .header(REFERER, "https://www.bilibili.com/")
            .send()
            .await
            .map_err(Failure::transport)?;
        if response.status() != reqwest::StatusCode::OK {
            return Err(Failure::Http);
        }
        if path == "/x/v2/dm/web/seg.so"
            && response.headers().get(CONTENT_TYPE).is_some_and(|value| {
                value.to_str().is_ok_and(|value| {
                    !matches!(
                        value.split(';').next().map(str::trim),
                        Some("application/octet-stream" | "application/x-protobuf")
                    )
                })
            })
        {
            return Err(Failure::UnexpectedContent);
        }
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
        Ok(body)
    }

    async fn metadata(&self, bvid: String, cid: u64) -> Result<Metadata, Failure> {
        let body = self
            .get(
                "/x/web-interface/view",
                &[("bvid", bvid.clone())],
                MAX_METADATA,
            )
            .await?;
        let (aid, page) = view_part(&body, &bvid, cid)?;
        let body = self
            .get("/x/v2/dm/web/view", &dm_query(aid, cid), MAX_METADATA)
            .await?;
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
            "/x/v2/dm/web/seg.so",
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
    Timeout,
    Transport,
    Http,
    Encoding,
    UnexpectedContent,
    TooLarge,
    Malformed,
    PartNotFound,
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
    pub bvid: &'a str,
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
        if let Some((bvid, current_cid)) = &self.identity {
            if bvid != observation.bvid || *current_cid != cid {
                self.suspend();
                self.metadata = None;
                self.conflicted = true;
                return (diagnostics, vec![]);
            }
        } else {
            let bvid = observation.bvid.to_owned();
            self.identity = Some((bvid.clone(), cid));
            let source = source.clone();
            self.metadata = Some(Job::spawn(runtime, async move {
                source.metadata(bvid, cid).await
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
        let source = Source::new().unwrap();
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
            bvid: BVID,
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
        let source = Source::new().unwrap();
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
                bvid: BVID,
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
