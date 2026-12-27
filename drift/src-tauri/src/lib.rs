mod app_config;
mod bilibili;
#[cfg(all(
    any(target_os = "macos", windows),
    any(not(debug_assertions), feature = "chrome-video-probe")
))]
#[doc(hidden)]
pub mod chrome_video_host;
mod chrome_video_setup;
mod logging;
pub mod runtime;
mod system_fonts;
mod tray;
mod update_check;
#[cfg(any(
    test,
    all(
        any(target_os = "macos", windows),
        any(not(debug_assertions), feature = "chrome-video-probe")
    )
))]
mod video_danmaku;
#[cfg(all(
    any(target_os = "macos", windows),
    any(not(debug_assertions), feature = "chrome-video-probe")
))]
#[doc(hidden)]
pub mod video_probe;
mod window_control;

use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

#[tauri::command]
fn start_video_danmaku_overlay(window: tauri::WebviewWindow) -> Result<(), &'static str> {
    if window.label() != "main" {
        return Err("not-main-window");
    }
    #[cfg(all(
        any(target_os = "macos", windows),
        any(not(debug_assertions), feature = "chrome-video-probe")
    ))]
    chrome_video_host::start_overlay(window)?;
    Ok(())
}

#[tauri::command]
fn set_click_through(app: tauri::AppHandle, enabled: bool) -> Result<(), String> {
    window_control::set_click_through(&app, enabled)
}

#[tauri::command]
async fn open_help_window(app: tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("help") {
        let _ = window.close();
        // Wait for the window to fully close on all platforms
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    let mut builder = WebviewWindowBuilder::new(&app, "help", WebviewUrl::App("help.html".into()))
        .title("如何获取房间号")
        .inner_size(420.0, 480.0)
        .resizable(false)
        .center();
    if let Ok(runtime) = runtime::runtime_paths(&app) {
        builder = builder.data_directory(runtime.webview_data_dir(&app).map_err(|error| {
            tracing::warn!(target: "drift::runtime", error = %error, "failed to resolve help webview data directory");
            error
        }).unwrap_or_default());
    }
    let _ = builder.build();
}

fn desktop_context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

fn desktop_context_for_runtime(runtime: &runtime::RuntimePaths) -> tauri::Context<tauri::Wry> {
    let mut context = desktop_context();
    if runtime.is_portable() {
        context.config_mut().app.windows.clear();
    }
    context
}

fn create_portable_windows(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let runtime = app.state::<runtime::RuntimePaths>();
    if !runtime.is_portable() {
        return Ok(());
    }
    let data_directory = runtime.webview_data_dir(app.handle())?;
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Drift")
        .inner_size(1280.0, 220.0)
        .position(120.0, 120.0)
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(true)
        .data_directory(data_directory.clone())
        .build()?;
    WebviewWindowBuilder::new(app, "control", WebviewUrl::App("index.html".into()))
        .title("Drift 设置")
        .inner_size(720.0, 620.0)
        .center()
        .transparent(false)
        .decorations(true)
        .always_on_top(false)
        .skip_taskbar(false)
        .resizable(true)
        .min_inner_size(440.0, 420.0)
        .data_directory(data_directory)
        .build()?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let runtime = match runtime::RuntimePaths::detect_current() {
        Ok(runtime) => runtime,
        Err(error) => {
            runtime::show_startup_error("Drift 无法启动", &error);
            return;
        }
    };
    if runtime.is_portable() {
        if let Err(error) = runtime.initialize_portable() {
            runtime::show_startup_error(
                "Drift 便携版无法启动",
                &format!(
                    "无法在程序目录创建或写入 data/。\n\n请把整个 Drift 文件夹移动到可写目录后重试。\n\n{error}"
                ),
            );
            return;
        }
        #[cfg(windows)]
        if !runtime::webview2_runtime_available() {
            runtime::show_startup_error(
                "Drift 缺少 WebView2 Runtime",
                "未检测到 Microsoft Edge WebView2 Runtime。\n\n请先从微软官网下载并安装 Evergreen Runtime：\nhttps://developer.microsoft.com/microsoft-edge/webview2/\n\n安装完成后重新启动 Drift。",
            );
            return;
        }
    }
    let context = desktop_context_for_runtime(&runtime);
    let builder = tauri::Builder::default();
    #[cfg(all(
        any(target_os = "macos", windows),
        any(not(debug_assertions), feature = "chrome-video-probe")
    ))]
    let builder = builder.manage(chrome_video_host::OverlayReceiver::default());

    let app = builder
        .manage(runtime)
        .manage(bilibili::room_manager::RoomConnectionManager::default())
        .manage(bilibili::filter_runtime::FilterRuntimeState::default())
        .manage(bilibili::send::SendDanmakuState::default())
        .manage(bilibili::recording::DanmakuRecorder::default())
        .manage(window_control::EditModeState::default())
        .manage(std::sync::Mutex::new(window_control::LayoutState::default()))
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let runtime = app.state::<runtime::RuntimePaths>();
            runtime.initialize(app.handle())?;
            bilibili::session::initialize(&runtime);
            create_portable_windows(app)?;
            tracing::info!(target: "drift::app", "startup windows created");
            tracing::debug!(target: "drift::update", "tauri updater plugin initialized");
            bilibili::recording::setup(app).inspect_err(|_| {
                tracing::error!(target: "drift::app", "recording setup failed");
            })?;
            window_control::setup(app).inspect_err(|_| {
                tracing::error!(target: "drift::app", "window or shortcut setup failed");
            })?;
            tray::setup(app).inspect_err(|_| {
                tracing::error!(target: "drift::app", "tray setup failed");
            })?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "edit-dock" && matches!(event, tauri::WindowEvent::Destroyed) {
                use tauri::Emitter;
                let _ = window.app_handle().emit_to("main", "dock-attached", false);
            }
            if window.label() == "main" || window.label() == "control" {
                if matches!(
                    event,
                    tauri::WindowEvent::Moved(_)
                        | tauri::WindowEvent::Resized(_)
                        | tauri::WindowEvent::ScaleFactorChanged { .. }
                ) && !window.is_minimized().unwrap_or(false)
                {
                    if let Err(error) = window_control::save_window_layout_for_label(
                        window.app_handle(),
                        window.label(),
                    ) {
                        tracing::warn!(
                            target: "drift::window",
                            label = window.label(),
                            error = %error,
                            "failed to save window layout from window event"
                        );
                    }
                }
                tray::prevent_close_to_tray(window, event);
                if window.label() == "main"
                    && matches!(
                        event,
                        tauri::WindowEvent::Moved(_)
                            | tauri::WindowEvent::Resized(_)
                            | tauri::WindowEvent::ScaleFactorChanged { .. }
                            | tauri::WindowEvent::CloseRequested { .. }
                    )
                {
                    let _ = window_control::edit_dock::sync(window.app_handle(), true);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            app_config::load_app_config,
            app_config::save_app_config,
            app_config::set_last_send_room_id,
            logging::open_log_dir,
            logging::export_diagnostics,
            system_fonts::list_system_fonts,
            set_click_through,
            start_video_danmaku_overlay,
            chrome_video_setup::chrome_video_setup,
            tray::hide_window,
            tray::show_window,
            window_control::set_edit_mode,
            window_control::edit_dock::create_edit_dock,
            window_control::edit_dock::position_edit_dock,
            window_control::set_edit_mode_shortcut,
            window_control::set_overlay_window_shortcut,
            window_control::set_send_danmaku_shortcut,
            window_control::open_send_danmaku_window,
            window_control::hide_send_danmaku_window,
            window_control::begin_send_danmaku_window_drag,
            window_control::drag_send_danmaku_window,
            window_control::end_send_danmaku_window_drag,
            window_control::set_overlay_layout,
            window_control::save_window_layout,
            window_control::load_window_layout,
            bilibili::ws::connect_bilibili_room,
            bilibili::ws::disconnect_bilibili_room,
            bilibili::ws::disconnect_all_bilibili_rooms,
            bilibili::ws::get_bilibili_room_sessions,
            bilibili::saved_rooms::get_saved_room_details,
            bilibili::saved_rooms::get_saved_room_avatar,
            bilibili::http::get_gift_icons,
            bilibili::filter_runtime::get_filter_runtime_status,
            bilibili::filter_runtime::pause_fan_medal_rules_for_session,
            bilibili::recording::get_danmaku_recording_status,
            bilibili::recording::set_danmaku_recording_enabled,
            bilibili::recording::retry_danmaku_recording,
            bilibili::recording::open_danmaku_record_dir,
            bilibili::send::send_bilibili_danmaku,
            bilibili::send::get_send_danmaku_status,
            bilibili::diagnostics::test_bilibili_api,
            bilibili::auth::auth_get_status,
            bilibili::auth::auth_start_qr_login,
            bilibili::auth::auth_poll_qr_login,
            bilibili::auth::auth_validate_session,
            bilibili::auth::auth_logout,
            update_check::get_app_version,
            update_check::get_portable_update,
            update_check::check_app_update,
            update_check::install_app_update,
            open_help_window
        ])
        .build(context)
        .expect("error while building tauri application");
    if let Err(error) = logging::init(app.handle()) {
        eprintln!("Drift: {error}");
    }
    tracing::info!(target: "drift::app", "starting desktop windows");
    app.run(|_, _| {});
}
