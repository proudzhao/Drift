#[cfg(all(debug_assertions, target_os = "macos"))]
use super::serve_listener;
use crate::bilibili::room_manager::{LiveReservation, RoomConnectionManager};
use crate::bilibili::ws::start_reserved_room;
use crate::video_danmaku::probe::Danmaku;
use serde::Serialize;
use std::sync::Mutex;
#[cfg(all(debug_assertions, target_os = "macos"))]
use std::{io, os::unix::net::UnixListener, sync::Arc, thread};
use tauri::{Emitter, Manager, WebviewWindow};
#[cfg(all(debug_assertions, target_os = "macos"))]
use tauri::{State, WebviewUrl, WebviewWindowBuilder};

#[cfg(all(debug_assertions, target_os = "macos"))]
const WINDOW: &str = "video-danmaku-preview";
const EVENT: &str = "video-danmaku-frame";

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Status {
    Disconnected,
    Waiting,
    Playing,
    Paused,
    Buffering,
    Unavailable,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Frame {
    sequence: u64,
    revision: u64,
    status: Status,
    position_ms: u64,
    rate: f64,
    due: Vec<Danmaku>,
}

pub(crate) struct FramePublisher {
    window: WebviewWindow,
    order: Mutex<(u64, u64)>,
}

impl FramePublisher {
    pub(super) fn is_overlay(&self) -> bool {
        self.window.label() == "main"
    }

    pub(super) fn connect_live(&self, room_id: u64) -> &'static str {
        if !self.is_overlay() {
            return "receiver-unavailable";
        }
        let app = self.window.app_handle();
        match app
            .state::<RoomConnectionManager>()
            .reserve_live_request(room_id)
        {
            Ok(LiveReservation::Reserved(lease)) => match start_reserved_room(app, lease) {
                Ok(_) => "live-requested",
                Err(_) => "live-failed",
            },
            Ok(LiveReservation::Active) => "live-active",
            Ok(LiveReservation::AtLimit) => "live-limit",
            Ok(LiveReservation::RetryInApp) => "live-retry",
            Err(_) => "live-failed",
        }
    }

    pub(crate) fn new(window: WebviewWindow) -> Self {
        Self {
            window,
            order: Mutex::default(),
        }
    }

    pub(crate) fn reset(&self, status: Status) {
        self.sample(status, true, 0, 1.0, vec![]);
    }

    pub(super) fn sample(
        &self,
        status: Status,
        reset: bool,
        position_ms: u64,
        rate: f64,
        due: Vec<Danmaku>,
    ) {
        let mut order = self.order.lock().unwrap();
        order.0 += 1;
        order.1 += u64::from(reset);
        let frame = Frame {
            sequence: order.0,
            revision: order.1,
            status,
            position_ms,
            rate,
            due,
        };
        if self
            .window
            .emit_to(self.window.label(), EVENT, &frame)
            .is_err()
        {
            eprintln!("video-frame-delivery-error");
        }
    }
}

#[cfg(all(debug_assertions, target_os = "macos"))]
#[tauri::command]
fn start_video_danmaku_preview(
    window: WebviewWindow,
    listener: State<'_, Mutex<Option<UnixListener>>>,
) -> Result<(), &'static str> {
    if window.label() != WINDOW {
        return Err("not-preview-window");
    }
    if let Some(listener) = listener.lock().unwrap().take() {
        let preview = Arc::new(FramePublisher::new(window));
        thread::spawn(move || {
            if serve_listener(listener, true, Some(preview.clone())).is_err() {
                preview.reset(Status::Unavailable);
                eprintln!("preview-receiver-error");
            }
        });
    }
    Ok(())
}

#[cfg(all(debug_assertions, target_os = "macos"))]
pub(super) fn run(listener: UnixListener) -> io::Result<()> {
    let mut context = crate::desktop_context();
    context.config_mut().app.windows.clear();
    let app = tauri::Builder::default()
        .manage(Mutex::new(Some(listener)))
        .invoke_handler(tauri::generate_handler![start_video_danmaku_preview])
        .setup(|app| {
            WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App("index.html".into()))
                .title("Drift · Chrome 点播预览")
                .inner_size(820.0, 236.0)
                .min_inner_size(420.0, 236.0)
                .always_on_top(true)
                .incognito(true)
                .center()
                .build()?;
            Ok(())
        })
        .build(context)
        .map_err(io::Error::other)?;
    let exit_code = app.run_return(|_, _| {});
    if exit_code == 0 {
        Ok(())
    } else {
        Err(io::Error::other(format!(
            "preview exited with code {exit_code}"
        )))
    }
}
