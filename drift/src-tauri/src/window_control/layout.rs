mod placement;
#[cfg(test)]
mod tests;

use std::{fs, sync::Mutex};

use placement::{place, Screen};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Position, Size};

const WINDOW_LAYOUT_FILE: &str = "window-layout.json";
const MIN_WINDOW_WIDTH: u32 = 320;
const MIN_WINDOW_HEIGHT: u32 = 160;
const CONTROL_MIN_WINDOW_WIDTH: u32 = 440;
const CONTROL_MIN_WINDOW_HEIGHT: u32 = 420;
const CONTROL_WINDOW_MARGIN: i32 = 32;

#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Flow {
    Horizontal,
    Vertical,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WindowLayout {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    screen: Option<Screen>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct WindowLayouts {
    horizontal: Option<WindowLayout>,
    vertical: Option<WindowLayout>,
    control: Option<WindowLayout>,
}

impl WindowLayouts {
    fn slot(&mut self, flow: Flow) -> &mut Option<WindowLayout> {
        match flow {
            Flow::Horizontal => &mut self.horizontal,
            Flow::Vertical => &mut self.vertical,
        }
    }
}

#[derive(Clone, Copy)]
enum LayoutPhase {
    Starting(Option<Flow>),
    Inactive,
    Active(Flow),
}

pub(crate) struct LayoutState {
    phase: LayoutPhase,
    layouts: WindowLayouts,
}

impl Default for LayoutState {
    fn default() -> Self {
        Self {
            phase: LayoutPhase::Starting(None),
            layouts: WindowLayouts::default(),
        }
    }
}

impl LayoutState {
    fn initialize(&mut self, layouts: WindowLayouts, configured: Flow) -> Flow {
        let requested = match self.phase {
            LayoutPhase::Starting(Some(flow)) => flow,
            _ => configured,
        };
        self.layouts = layouts;
        self.phase = LayoutPhase::Inactive;
        requested
    }

    fn begin_switch(&mut self, flow: Flow) -> Option<(LayoutPhase, Option<WindowLayout>)> {
        match self.phase {
            LayoutPhase::Starting(_) => {
                self.phase = LayoutPhase::Starting(Some(flow));
                None
            }
            LayoutPhase::Active(current) if current == flow => None,
            previous => {
                self.phase = LayoutPhase::Inactive;
                Some((previous, self.layouts.slot(flow).clone()))
            }
        }
    }

    fn current(&mut self) -> Option<WindowLayout> {
        match self.phase {
            LayoutPhase::Active(flow) => self.layouts.slot(flow).clone(),
            _ => None,
        }
    }

    fn store(&mut self, label: &str, layout: &WindowLayout) -> Result<bool, String> {
        let target = match (label, self.phase) {
            (_, LayoutPhase::Starting(_)) => return Ok(false),
            ("main", LayoutPhase::Active(flow)) => self.layouts.slot(flow),
            ("main", LayoutPhase::Inactive) => return Ok(false),
            ("control", _) => &mut self.layouts.control,
            _ => return Err(format!("unsupported window layout label: {label}")),
        };
        if target.as_ref() == Some(layout) {
            return Ok(false);
        }
        *target = Some(layout.clone());
        Ok(true)
    }
}

fn layout_state(app: &AppHandle) -> Result<tauri::State<'_, Mutex<LayoutState>>, String> {
    app.try_state::<Mutex<LayoutState>>()
        .ok_or_else(|| "window layout state not registered".to_string())
}

pub fn save_window_layout(app: AppHandle) -> Result<WindowLayout, String> {
    save_window_layout_for_label(&app, "main")
}

pub fn save_window_layout_for_label(app: &AppHandle, label: &str) -> Result<WindowLayout, String> {
    let layout = current_window_layout(app, label)?;
    let state = layout_state(app)?;
    let mut state = state.lock().map_err(|error| error.to_string())?;
    if !state.store(label, &layout)? {
        return Ok(layout);
    }
    write_window_layouts(app, &state.layouts)?;
    tracing::info!(
        target: "drift::window",
        label = label,
        x = layout.x,
        y = layout.y,
        width = layout.width,
        height = layout.height,
        "window layout saved"
    );
    Ok(layout)
}

pub fn load_window_layout(app: AppHandle) -> Result<Option<WindowLayout>, String> {
    let state = layout_state(&app)?;
    let mut state = state.lock().map_err(|error| error.to_string())?;
    Ok(state.current())
}

pub(super) fn restore_window_layout(app: &AppHandle, message_flow: &str) {
    let flow = if message_flow == "vertical" {
        Flow::Vertical
    } else {
        Flow::Horizontal
    };
    let layouts = match read_window_layouts(app, flow) {
        Ok(layouts) => layouts,
        Err(error) => {
            tracing::warn!(
                target: "drift::window",
                error = %error,
                "failed to read saved window layout"
            );
            WindowLayouts::default()
        }
    };

    let control = layouts.control.clone();
    if let Err(error) = apply_layout_request(app, flow, Some(layouts)) {
        tracing::warn!(target: "drift::window", %error, "failed to restore overlay layout");
    }

    if let Some(layout) = control {
        restore_window_layout_for_label(app, "control", &layout);
    } else {
        position_control_window_below_overlay(app);
    }
}

pub(super) fn switch_layout(app: &AppHandle, flow: Flow) -> Result<(), String> {
    apply_layout_request(app, flow, None)
}

fn apply_layout_request(
    app: &AppHandle,
    flow: Flow,
    startup: Option<WindowLayouts>,
) -> Result<(), String> {
    let state = layout_state(app)?;
    let (flow, previous, saved) = {
        let mut state = state.lock().map_err(|error| error.to_string())?;
        let flow = match startup {
            Some(layouts) => state.initialize(layouts, flow),
            None => flow,
        };
        let Some((previous, saved)) = state.begin_switch(flow) else {
            return Ok(());
        };
        (flow, previous, saved)
    };
    let result = apply_overlay_layout(app, flow, saved.as_ref());
    let mut state = state.lock().map_err(|error| error.to_string())?;
    match result {
        Ok(target) => {
            state.phase = LayoutPhase::Active(flow);
            state.store("main", &target)?;
            write_window_layouts(app, &state.layouts)
        }
        Err(error) => {
            state.phase = previous;
            Err(error)
        }
    }
}

fn apply_overlay_layout(
    app: &AppHandle,
    flow: Flow,
    saved: Option<&WindowLayout>,
) -> Result<WindowLayout, String> {
    let window = app
        .get_webview_window("main")
        .ok_or("main window not found")?;
    let screens: Vec<_> = window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(Screen::from)
        .collect();
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten());
    let fallback = monitor
        .as_ref()
        .map(Screen::from)
        .or_else(|| screens.first().cloned())
        .ok_or("no monitor available")?;
    let target = place(flow, saved, &screens, &fallback);
    window
        .set_position(PhysicalPosition::new(target.x, target.y))
        .map_err(|error| error.to_string())?;
    window
        .set_size(PhysicalSize::new(target.width, target.height))
        .map_err(|error| error.to_string())?;
    Ok(target)
}

fn restore_window_layout_for_label(app: &AppHandle, label: &str, layout: &WindowLayout) {
    let Some(window) = app.get_webview_window(label) else {
        tracing::warn!(
            target: "drift::window",
            label = label,
            "window not found when restoring layout"
        );
        return;
    };

    let size = PhysicalSize::new(
        layout.width.max(min_window_width(label)),
        layout.height.max(min_window_height(label)),
    );
    if let Err(error) = window.set_size(Size::Physical(PhysicalSize::new(size.width, size.height)))
    {
        tracing::warn!(
            target: "drift::window",
            label = label,
            error = %error,
            "failed to restore window size"
        );
    }

    let position = clamp_window_position(&window, PhysicalPosition::new(layout.x, layout.y), size);
    if let Err(error) = window.set_position(Position::Physical(position)) {
        tracing::warn!(
            target: "drift::window",
            label = label,
            error = %error,
            "failed to restore window position"
        );
    }

    tracing::info!(
        target: "drift::window",
        label = label,
        x = position.x,
        y = position.y,
        width = size.width,
        height = size.height,
        "window layout restored"
    );
}

fn position_control_window_below_overlay(app: &AppHandle) {
    let position = || -> Result<PhysicalPosition<i32>, String> {
        let main = app
            .get_webview_window("main")
            .ok_or_else(|| "main window not found".to_string())?;
        let control = app
            .get_webview_window("control")
            .ok_or_else(|| "control window not found".to_string())?;
        let main_position = main.outer_position().map_err(|error| error.to_string())?;
        let main_size = main.outer_size().map_err(|error| error.to_string())?;
        let control_size = control.outer_size().map_err(|error| error.to_string())?;

        let x = main_position.x + (main_size.width as i32 - control_size.width as i32) / 2;
        let y = main_position.y + main_size.height as i32 + CONTROL_WINDOW_MARGIN;

        Ok(clamp_window_position(
            &control,
            PhysicalPosition::new(x, y),
            control_size,
        ))
    };

    match position() {
        Ok(position) => {
            if let Some(window) = app.get_webview_window("control") {
                if let Err(error) = window.set_position(Position::Physical(position)) {
                    tracing::warn!(
                        target: "drift::window",
                        error = %error,
                        "failed to position control window"
                    );
                }
            }
        }
        Err(error) => tracing::warn!(
            target: "drift::window",
            error = %error,
            "failed to calculate control window position"
        ),
    }
}

fn current_window_layout(app: &AppHandle, label: &str) -> Result<WindowLayout, String> {
    let window = app
        .get_webview_window(label)
        .ok_or_else(|| format!("window not found: {}", label))?;
    let position = window.outer_position().map_err(|error| error.to_string())?;
    let size = window.outer_size().map_err(|error| error.to_string())?;
    let screen = if label == "main" {
        window
            .current_monitor()
            .ok()
            .flatten()
            .as_ref()
            .map(Screen::from)
    } else {
        None
    };

    Ok(WindowLayout {
        x: position.x,
        y: position.y,
        width: size.width.max(min_window_width(label)),
        height: size.height.max(min_window_height(label)),
        screen,
    })
}

fn read_window_layouts(app: &AppHandle, flow: Flow) -> Result<WindowLayouts, String> {
    let path = window_layout_path(app)?;
    if !path.exists() {
        return Ok(WindowLayouts::default());
    }

    let content = fs::read_to_string(&path).map_err(|error| error.to_string())?;
    parse_layouts(&content, flow)
}

fn parse_layouts(content: &str, flow: Flow) -> Result<WindowLayouts, String> {
    let value: serde_json::Value =
        serde_json::from_str(content).map_err(|error| error.to_string())?;
    let mut layouts: WindowLayouts =
        serde_json::from_value(value.clone()).map_err(|error| error.to_string())?;
    if layouts.horizontal.is_none() && layouts.vertical.is_none() {
        let legacy = value
            .get("main")
            .or_else(|| value.get("width").map(|_| &value));
        if let Some(rect) = legacy {
            *layouts.slot(flow) =
                serde_json::from_value(rect.clone()).map_err(|error| error.to_string())?;
        }
    }
    Ok(layouts)
}

fn write_window_layouts(app: &AppHandle, layout: &WindowLayouts) -> Result<(), String> {
    let path = window_layout_path(app)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }

    let content = serde_json::to_string_pretty(layout).map_err(|error| error.to_string())?;
    fs::write(path, content).map_err(|error| error.to_string())
}

fn min_window_width(label: &str) -> u32 {
    if label == "main" {
        MIN_WINDOW_WIDTH
    } else {
        CONTROL_MIN_WINDOW_WIDTH
    }
}

fn min_window_height(label: &str) -> u32 {
    if label == "main" {
        MIN_WINDOW_HEIGHT
    } else {
        CONTROL_MIN_WINDOW_HEIGHT
    }
}

fn clamp_window_position(
    window: &tauri::WebviewWindow,
    position: PhysicalPosition<i32>,
    window_size: PhysicalSize<u32>,
) -> PhysicalPosition<i32> {
    let Ok(Some(monitor)) = window.primary_monitor() else {
        return position;
    };
    let work_area = monitor.work_area();
    let min_x = work_area.position.x;
    let min_y = work_area.position.y;
    let max_x = min_x + work_area.size.width.saturating_sub(window_size.width) as i32;
    let max_y = min_y + work_area.size.height.saturating_sub(window_size.height) as i32;

    PhysicalPosition::new(
        position.x.clamp(min_x, max_x.max(min_x)),
        position.y.clamp(min_y, max_y.max(min_y)),
    )
}

fn window_layout_path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|path| path.join(WINDOW_LAYOUT_FILE))
        .map_err(|error| error.to_string())
}
