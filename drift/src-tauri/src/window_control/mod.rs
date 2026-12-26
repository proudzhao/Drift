pub mod edit_dock;
mod edit_mode;
mod layout;
mod send_window;
mod shortcuts;
mod state;

pub use edit_mode::EditModeChanged;
pub(crate) use layout::LayoutState;
pub use layout::WindowLayout;
pub use shortcuts::ShortcutChanged;
pub use state::EditModeState;

use tauri::{App, AppHandle, State};

use crate::app_config;

#[tauri::command]
pub fn set_edit_mode(
    app: AppHandle,
    state: State<'_, EditModeState>,
    enabled: bool,
) -> Result<EditModeChanged, String> {
    edit_mode::set_edit_mode(app, state, enabled)
}

pub fn toggle_edit_mode(
    app: &AppHandle,
    state: &State<'_, EditModeState>,
) -> Result<EditModeChanged, String> {
    edit_mode::toggle_edit_mode(app, state)
}

pub fn set_click_through(app: &AppHandle, enabled: bool) -> Result<(), String> {
    edit_mode::set_click_through(app, enabled)
}

#[tauri::command]
pub fn set_edit_mode_shortcut(
    app: AppHandle,
    state: State<'_, EditModeState>,
    shortcut: String,
) -> Result<EditModeChanged, String> {
    shortcuts::set_edit_mode_shortcut(app, state, shortcut)
}

#[tauri::command]
pub fn set_overlay_window_shortcut(
    app: AppHandle,
    state: State<'_, EditModeState>,
    shortcut: String,
) -> Result<ShortcutChanged, String> {
    shortcuts::set_overlay_window_shortcut(app, state, shortcut)
}

#[tauri::command]
pub fn set_send_danmaku_shortcut(
    app: AppHandle,
    state: State<'_, EditModeState>,
    shortcut: String,
) -> Result<ShortcutChanged, String> {
    shortcuts::set_send_danmaku_shortcut(app, state, shortcut)
}

#[tauri::command]
pub fn open_send_danmaku_window(app: AppHandle) -> Result<(), String> {
    send_window::open_send_danmaku_window(app)
}

#[tauri::command]
pub fn hide_send_danmaku_window(app: AppHandle) -> Result<(), String> {
    send_window::hide_send_danmaku_window(app)
}

#[tauri::command]
pub fn begin_send_danmaku_window_drag(
    app: AppHandle,
    state: State<'_, EditModeState>,
    screen_x: f64,
    screen_y: f64,
) -> Result<(), String> {
    send_window::begin_send_danmaku_window_drag(app, state, screen_x, screen_y)
}

#[tauri::command]
pub fn drag_send_danmaku_window(
    app: AppHandle,
    state: State<'_, EditModeState>,
    screen_x: f64,
    screen_y: f64,
) -> Result<(), String> {
    send_window::drag_send_danmaku_window(app, state, screen_x, screen_y)
}

#[tauri::command]
pub fn end_send_danmaku_window_drag(state: State<'_, EditModeState>) -> Result<(), String> {
    send_window::end_send_danmaku_window_drag(state)
}

#[tauri::command]
pub fn set_overlay_layout(
    window: tauri::WebviewWindow,
    app: AppHandle,
    flow: layout::Flow,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("only main can switch overlay layout".into());
    }
    layout::switch_layout(&app, flow)
}

#[tauri::command]
pub fn save_window_layout(app: AppHandle) -> Result<WindowLayout, String> {
    layout::save_window_layout(app)
}

#[tauri::command]
pub fn load_window_layout(app: AppHandle) -> Result<Option<WindowLayout>, String> {
    layout::load_window_layout(app)
}

pub fn save_window_layout_for_label(app: &AppHandle, label: &str) -> Result<WindowLayout, String> {
    layout::save_window_layout_for_label(app, label)
}

pub fn setup(app: &mut App) -> Result<(), Box<dyn std::error::Error>> {
    let config = app_config::read_app_config(app.handle()).unwrap_or_else(|error| {
        tracing::warn!(
            target: "drift::window",
            error = %error,
            "failed to read app config; using default window settings"
        );
        app_config::AppConfig::default()
    });
    layout::restore_window_layout(app.handle(), &config.appearance.message_flow);
    shortcuts::register_global_shortcuts(app, &config.shortcuts)?;
    Ok(())
}
