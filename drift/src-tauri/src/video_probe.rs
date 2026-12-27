#[cfg(windows)]
use crate::chrome_video_host::pipe::{Listener, Stream};
use crate::video_danmaku::probe::{pgc_query, Diagnostics, Driver, Observation, Source};
use serde::Deserialize;
use std::io::{self, Read, Write};
#[cfg(target_os = "macos")]
use std::os::unix::net::{UnixListener as Listener, UnixStream as Stream};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};
#[cfg(all(debug_assertions, target_os = "macos"))]
use std::{
    ffi::OsString,
    fs::{self, DirBuilder, Permissions},
    os::unix::fs::{DirBuilderExt, PermissionsExt},
    path::PathBuf,
};
use tokio::runtime::Handle;

mod preview;
pub(crate) use preview::{FramePublisher, Status};

const PROTOCOL: u32 = 1;
const DANMAKU_PROTOCOL: u32 = 2;
pub(crate) const MAX_FRAME: usize = 4096;
const MAX_CONNECTIONS: usize = 8;
pub(crate) const IO_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum Payload {
    Start {
        protocol: u32,
    },
    Invalidate {
        generation: u64,
    },
    #[serde(rename_all = "camelCase")]
    Sample {
        generation: u64,
        #[serde(alias = "bvid")]
        media_id: String,
        page: u32,
        position_ms: u64,
        playback_rate: f64,
        state: Playback,
        seeking: bool,
        identity: Option<Identity>,
    },
    Stop {},
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Identity {
    cid: Option<u64>,
    ready: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "kebab-case")]
enum Playback {
    Playing,
    Paused,
    Buffering,
    Ended,
}

#[derive(Deserialize)]
struct Message {
    session: String,
    sequence: u64,
    #[serde(flatten)]
    payload: Payload,
}

struct Session {
    connection: u64,
    id: String,
    sequence: u64,
    generation: u64,
    candidate: Option<(String, u32)>,
}

struct Receiver {
    session: Option<Session>,
    protocol: u32,
}

impl Receiver {
    fn new(protocol: u32) -> Self {
        Self {
            session: None,
            protocol,
        }
    }

    fn apply(&mut self, connection: u64, message: &Message) -> &'static str {
        let Message {
            session,
            sequence,
            payload,
        } = message;
        if let Payload::Start { protocol } = payload {
            if *protocol != self.protocol {
                return "protocol-mismatch";
            }
            if self.session.is_some() {
                return "busy";
            }
            if *sequence != 0
                || !(1..=64).contains(&session.len())
                || !session
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
            {
                return "invalid-start";
            }
            self.session = Some(Session {
                connection,
                id: session.clone(),
                sequence: *sequence,
                generation: 0,
                candidate: None,
            });
            return "started";
        }
        let Some(active) = self
            .session
            .as_mut()
            .filter(|active| active.connection == connection && active.id == *session)
        else {
            return "not-owner";
        };
        if *sequence <= active.sequence {
            return "stale-sequence";
        }
        active.sequence = *sequence;
        match payload {
            Payload::Start { .. } => unreachable!(),
            Payload::Stop {} => {
                self.session = None;
                "stopped"
            }
            Payload::Invalidate { generation } => {
                let generation = *generation;
                if generation <= active.generation {
                    return "stale-generation";
                }
                if active.generation.checked_add(1) != Some(generation) {
                    return "future-generation";
                }
                active.generation = generation;
                active.candidate = None;
                "invalidated"
            }
            Payload::Sample {
                generation,
                media_id,
                page,
                position_ms,
                playback_rate,
                state,
                seeking,
                identity,
            } => {
                let (generation, page, position_ms, playback_rate) =
                    (*generation, *page, *position_ms, *playback_rate);
                if generation < active.generation {
                    return "stale-generation";
                }
                if generation == 0 || generation > active.generation {
                    return "future-generation";
                }
                let video = media_id.len() == 12
                    && media_id.starts_with("BV")
                    && media_id.bytes().all(|byte| byte.is_ascii_alphanumeric());
                let episode =
                    self.protocol == DANMAKU_PROTOCOL && page == 1 && pgc_query(media_id).is_some();
                if !(video || episode)
                    || page == 0
                    || position_ms > 7 * 24 * 60 * 60 * 1000
                    || !(0.0..=16.0).contains(&playback_rate)
                    || playback_rate == 0.0
                    || identity.is_some() != (self.protocol == DANMAKU_PROTOCOL)
                    || identity.as_ref().is_some_and(|value| {
                        value.cid == Some(0)
                            || value.cid.is_some_and(|cid| cid > 9_007_199_254_740_991)
                    })
                {
                    return "invalid-sample";
                }
                if self.protocol == PROTOCOL {
                    let incoming = (media_id.clone(), page);
                    if active
                        .candidate
                        .as_ref()
                        .is_some_and(|candidate| *candidate != incoming)
                    {
                        return "identity-changed";
                    }
                    active.candidate = Some(incoming);
                }
                match (state, *seeking) {
                    (_, true) => "seeking",
                    (Playback::Playing, false) => "sampled",
                    (Playback::Paused, false) => "paused",
                    (Playback::Buffering, false) => "buffering",
                    (Playback::Ended, false) => "ended",
                }
            }
        }
    }

    fn disconnect(&mut self, connection: u64) -> bool {
        if self
            .session
            .as_ref()
            .is_some_and(|active| active.connection == connection)
        {
            self.session = None;
            true
        } else {
            false
        }
    }
}

pub(crate) fn read_frame<R: Read>(
    stream: &mut R,
    frame_started: impl FnOnce(&mut R) -> io::Result<()>,
) -> io::Result<Option<Vec<u8>>> {
    let mut header = [0; 4];
    if stream.read(&mut header[..1])? == 0 {
        return Ok(None);
    }
    frame_started(stream)?;
    stream.read_exact(&mut header[1..])?;
    let len = u32::from_ne_bytes(header) as usize;
    if !(1..=MAX_FRAME).contains(&len) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "invalid frame length",
        ));
    }
    let mut body = vec![0; len];
    stream.read_exact(&mut body)?;
    Ok(Some(body))
}

fn write_reply(
    stream: &mut impl Write,
    kind: &str,
    diagnostics: Option<Diagnostics>,
) -> io::Result<()> {
    #[derive(serde::Serialize)]
    struct Reply<'a> {
        kind: &'a str,
        #[serde(skip_serializing_if = "Option::is_none")]
        danmaku: Option<Diagnostics>,
    }
    let body = serde_json::to_vec(&Reply {
        kind,
        danmaku: diagnostics,
    })?;
    stream.write_all(&(body.len() as u32).to_ne_bytes())?;
    stream.write_all(&body)
}

struct Network {
    source: Source,
    runtime: Handle,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
enum LiveRequest {
    #[serde(rename_all = "camelCase")]
    ConnectLive { protocol: u32, room_id: u64 },
}

fn live_reply(
    frame: &[u8],
    started: bool,
    connect: impl FnOnce(u64) -> &'static str,
) -> &'static str {
    if started {
        return "invalid-message";
    }
    match serde_json::from_slice(frame) {
        Ok(LiveRequest::ConnectLive {
            protocol: DANMAKU_PROTOCOL,
            room_id: room_id @ 1..=9_007_199_254_740_991,
        }) => connect(room_id),
        _ => "invalid-message",
    }
}

fn serve(
    mut stream: Stream,
    receiver: &Mutex<Receiver>,
    connection: u64,
    network: Option<&Network>,
    preview: Option<&FramePublisher>,
) -> io::Result<()> {
    stream.set_write_timeout(Some(IO_TIMEOUT))?;
    let mut started = false;
    let mut driver = Driver::default();
    let clock = Instant::now();
    loop {
        stream.set_read_timeout((!started).then_some(IO_TIMEOUT))?;
        let frame = match read_frame(&mut stream, |stream| {
            stream.set_read_timeout(Some(IO_TIMEOUT))
        }) {
            Ok(Some(frame)) => frame,
            Ok(None) => return Ok(()),
            Err(error) if error.kind() == io::ErrorKind::InvalidData => {
                return write_reply(&mut stream, "invalid-frame", None);
            }
            Err(error) => return Err(error),
        };
        let Ok(message) = serde_json::from_slice::<Message>(&frame) else {
            let reply = live_reply(&frame, started, |room_id| {
                preview.map_or("receiver-unavailable", |publisher| {
                    publisher.connect_live(room_id)
                })
            });
            return write_reply(&mut stream, reply, None);
        };
        let reply = {
            let mut receiver = receiver.lock().unwrap();
            let reply = receiver.apply(connection, &message);
            if let Some(preview) = preview {
                match reply {
                    "started" | "invalidated" => preview.reset(Status::Waiting),
                    "stopped" => preview.reset(Status::Disconnected),
                    _ => {}
                }
            }
            reply
        };
        let diagnostics = network.and_then(|network| match (reply, message.payload) {
            ("invalidated" | "stopped", _) => {
                driver.invalidate();
                None
            }
            (
                "sampled" | "paused" | "seeking" | "buffering" | "ended",
                Payload::Sample {
                    media_id,
                    page,
                    position_ms,
                    playback_rate,
                    identity: Some(identity),
                    ..
                },
            ) => {
                let epoch = driver.epoch();
                let (diagnostics, due) = driver.observe(
                    Observation {
                        media_id: &media_id,
                        page,
                        cid: identity.cid,
                        ready: identity.ready,
                        position_ms,
                        wall_ms: clock.elapsed().as_millis() as u64,
                        rate: playback_rate,
                        state: reply,
                    },
                    &network.runtime,
                    &network.source,
                );
                if let Some(preview) = preview {
                    let status = match (diagnostics.confirmed(), reply) {
                        (true, "sampled") => Status::Playing,
                        (true, "paused") => Status::Paused,
                        (true, "buffering") => Status::Buffering,
                        _ => Status::Waiting,
                    };
                    preview.sample(
                        status,
                        epoch != driver.epoch() || status == Status::Waiting,
                        position_ms,
                        playback_rate,
                        due,
                    );
                }
                Some(diagnostics)
            }
            _ => None,
        });
        write_reply(&mut stream, reply, diagnostics)?;
        if reply == "started" {
            started = true;
        } else if !started || reply == "stopped" || reply == "invalid-message" {
            return Ok(());
        }
    }
}

fn handle_connection(
    stream: Stream,
    receiver: &Mutex<Receiver>,
    connection: u64,
    network: Option<&Network>,
    preview: Option<&FramePublisher>,
) {
    let failed = serve(stream, receiver, connection, network, preview).is_err();
    {
        let mut receiver = receiver.lock().unwrap();
        if receiver.disconnect(connection) {
            if let Some(preview) = preview {
                preview.reset(Status::Disconnected);
            }
            eprintln!("session-disconnected");
        }
    }
    if failed {
        eprintln!("connection-io-error");
    }
}

#[cfg(all(debug_assertions, target_os = "macos"))]
struct PrivateSocket(PathBuf);

#[cfg(all(debug_assertions, target_os = "macos"))]
impl Drop for PrivateSocket {
    fn drop(&mut self) {
        let _ = fs::remove_file(self.0.join("probe.sock"));
        let _ = fs::remove_dir(&self.0);
    }
}

#[cfg(all(debug_assertions, target_os = "macos"))]
pub fn run(
    mut args: impl Iterator<Item = OsString>,
    use_network: bool,
    preview: bool,
) -> io::Result<()> {
    let directory = args
        .next()
        .map(PathBuf::from)
        .filter(|path| path.is_absolute());
    let directory = directory.filter(|_| args.next().is_none()).ok_or_else(|| {
        io::Error::new(
            io::ErrorKind::InvalidInput,
            "expected one absolute path to a new private directory",
        )
    })?;
    DirBuilder::new().mode(0o700).create(&directory)?;
    let private = PrivateSocket(directory);
    let socket = private.0.join("probe.sock");
    let listener = Listener::bind(&socket)?;
    fs::set_permissions(socket, Permissions::from_mode(0o600))?;
    if preview {
        return run_preview(listener);
    }
    serve_listener(listener, use_network, None)
}

#[cfg(all(debug_assertions, target_os = "macos"))]
pub(crate) fn run_preview(listener: Listener) -> io::Result<()> {
    preview::run(listener)
}

pub(crate) fn serve_listener(
    listener: Listener,
    use_network: bool,
    preview: Option<Arc<FramePublisher>>,
) -> io::Result<()> {
    let runtime = use_network
        .then(|| {
            tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .build()
        })
        .transpose()?;
    let network = runtime
        .as_ref()
        .map(|runtime| -> io::Result<_> {
            Ok(Arc::new(Network {
                source: Source::new(
                    preview
                        .as_ref()
                        .is_some_and(|publisher| publisher.is_overlay()),
                )
                .map_err(io::Error::other)?,
                runtime: runtime.handle().clone(),
            }))
        })
        .transpose()?;
    eprintln!("receiver-ready");

    let protocol = if use_network {
        DANMAKU_PROTOCOL
    } else {
        PROTOCOL
    };
    let receiver = Arc::new(Mutex::new(Receiver::new(protocol)));
    let mut workers = Vec::<JoinHandle<()>>::new();
    for (index, stream) in listener.incoming().enumerate() {
        let mut stream = stream?;
        workers.retain(|worker| !worker.is_finished());
        if workers.len() == MAX_CONNECTIONS {
            stream.set_write_timeout(Some(IO_TIMEOUT))?;
            let _ = write_reply(&mut stream, "busy", None);
            continue;
        }
        let receiver = Arc::clone(&receiver);
        let network = network.clone();
        let preview = preview.clone();
        let connection = index as u64;
        workers.push(thread::spawn(move || {
            handle_connection(
                stream,
                &receiver,
                connection,
                network.as_deref(),
                preview.as_deref(),
            )
        }));
    }
    Ok(())
}

#[cfg(test)]
mod tests;
