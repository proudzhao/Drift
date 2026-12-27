use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder,
};

use super::EditModeState;

const LABEL: &str = "edit-dock";

#[derive(Clone, Copy, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Panel {
    History,
    Stats,
    Performance,
    Mock,
}

#[derive(Clone, Copy, Default)]
pub(super) struct DockState {
    panel: Option<Panel>,
    mock: bool,
    last: Option<Placement>,
}

#[derive(Clone, Copy, serde::Serialize)]
struct Layout {
    above: bool,
    compact: bool,
}

#[derive(Clone, Copy)]
struct Placement {
    position: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    layout: Layout,
    manual: bool,
}

fn placement(
    origin: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    work: PhysicalPosition<i32>,
    area: PhysicalSize<u32>,
    scale: f64,
    state: DockState,
    current: Option<PhysicalPosition<i32>>,
) -> Placement {
    let px = |value: f64| (value * scale).round() as i32;
    let compact = size.width < px(560.0) as u32 || area.width < px(428.0) as u32;
    let toolbar = match (compact, state.mock) {
        (true, true) => 252.0,
        (true, false) => 212.0,
        (false, true) => 412.0,
        (false, false) => 336.0,
    };
    let (panel_width, extra) = match state.panel {
        None => (0.0, 0.0),
        Some(Panel::History) => (412.0, 390.0),
        Some(Panel::Stats) => (412.0, 556.0),
        Some(Panel::Performance) => (368.0, 338.0),
        Some(Panel::Mock) => (412.0, 448.0),
    };
    let width = px(f64::max(toolbar, panel_width) + 16.0).min(area.width as i32);
    let height = px(62.0 + extra).min(area.height as i32);
    let gap = px(4.0);
    let right = work.x + area.width as i32;
    let bottom = work.y + area.height as i32;
    let below = origin.y + size.height as i32 + gap;
    let above = origin.y - gap;
    let place = |left: i32, top: i32, panel_height: i32, above, manual| Placement {
        position: PhysicalPosition::new(
            left.clamp(work.x, right - width),
            top.clamp(work.y, bottom - panel_height),
        ),
        size: PhysicalSize::new(width as u32, panel_height as u32),
        layout: Layout { above, compact },
        manual,
    };
    if let (Some(last), Some(pos)) = (state.last, current) {
        if last.manual || pos != last.position {
            let left = pos.x + (last.size.width as i32 - width) / 2;
            let anchor = if last.layout.above {
                pos.y + last.size.height as i32 - px(62.0)
            } else {
                pos.y
            };
            let flip = anchor + height > bottom && anchor + px(62.0) - height >= work.y;
            let top = if flip {
                anchor + px(62.0) - height
            } else {
                anchor
            };
            return place(left, top, height, flip, true);
        }
    }
    let left = origin.x + (size.width as i32 - width) / 2;
    let down = bottom - below;
    let up = above - work.y;
    if down >= height {
        return place(left, below, height, false, false);
    }
    if up >= height {
        return place(left, above - height, height, true, false);
    }
    for side in [origin.x + size.width as i32 + gap, origin.x - gap - width] {
        if side >= work.x && side + width <= right {
            return place(side, origin.y, height, false, false);
        }
    }
    let available = down.max(up);
    if available >= px(210.0) {
        return if down >= up {
            place(left, below, available, false, false)
        } else {
            place(left, work.y, available, true, false)
        };
    }
    place(right - width, bottom - height, height, true, false)
}

fn editing(app: &AppHandle) -> bool {
    app.state::<EditModeState>()
        .enabled
        .lock()
        .is_ok_and(|enabled| *enabled)
}

pub fn dispose(app: &AppHandle) {
    if let Ok(mut state) = app.state::<EditModeState>().dock.lock() {
        *state = DockState::default();
    }
    if let Some(dock) = app.get_webview_window(LABEL) {
        let _ = dock.hide();
        let _ = dock.destroy();
    }
}

#[tauri::command]
pub async fn create_edit_dock(app: AppHandle) -> Result<(), String> {
    if !editing(&app) {
        return Ok(());
    }
    if app.get_webview_window(LABEL).is_none() {
        let mut builder =
            WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("index.html".into()));
        if let Some(runtime) = app.try_state::<crate::runtime::RuntimePaths>() {
            if runtime.is_portable() {
                builder = builder.data_directory(runtime.webview_data_dir(&app)?);
            }
        }
        builder
            .title("Drift 编辑工作台")
            .inner_size(352.0, 62.0)
            .visible(false)
            .focused(false)
            .resizable(false)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .build()
            .map_err(|error| error.to_string())?;
    } else {
        let _ = app.emit_to(LABEL, "dock-query", ());
    }
    if !editing(&app) {
        dispose(&app);
    }
    Ok(())
}

pub fn sync(app: &AppHandle, moving: bool) -> tauri::Result<()> {
    let (Some(main), Some(dock)) = (
        app.get_webview_window("main"),
        app.get_webview_window(LABEL),
    ) else {
        return Ok(());
    };
    if !editing(app) || !main.is_visible()? || main.is_minimized()? {
        return dock.hide();
    }
    let origin = main.outer_position()?;
    let size = main.outer_size()?;
    let edit = app.state::<EditModeState>();
    let state = *edit.dock.lock().unwrap();
    let current = if moving {
        None
    } else {
        Some(dock.outer_position()?)
    };
    let target = main
        .current_monitor()?
        .or(main.primary_monitor()?)
        .map(|monitor| {
            let work = monitor.work_area();
            placement(
                origin,
                size,
                work.position,
                work.size,
                monitor.scale_factor(),
                state,
                current,
            )
        });
    if let Some(target) = target {
        if moving {
            dock.emit_to(LABEL, "dock-moving", ())?;
        }
        dock.set_position(target.position)?;
        if dock.inner_size()? != target.size {
            dock.set_size(target.size)?;
        }
        edit.dock.lock().unwrap().last = Some(target);
        dock.emit_to(LABEL, "dock-layout", target.layout)?;
        if !dock.is_visible()? {
            dock.show()?;
        }
    } else if dock.is_visible()? {
        dock.hide()?;
    }
    app.emit_to("main", "dock-attached", target.is_some())
}

#[tauri::command]
pub fn position_edit_dock(app: AppHandle, panel: Option<Panel>, mock: bool) -> Result<(), String> {
    {
        let edit = app.state::<EditModeState>();
        let mut state = edit.dock.lock().map_err(|error| error.to_string())?;
        state.panel = panel;
        state.mock = mock;
    }
    sync(&app, false).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn centers_below_or_flips_above_and_clamps_on_scaled_secondary_display() {
        let locate = |top, width, height| {
            placement(
                PhysicalPosition::new(-2020, top),
                PhysicalSize::new(width, height),
                PhysicalPosition::new(-2000, 40),
                PhysicalSize::new(2000, 1160),
                2.0,
                DockState::default(),
                None,
            )
        };
        let wide = locate(60, 1600, 400);
        assert_eq!(wide.position, PhysicalPosition::new(-1572, 468));
        assert_eq!(wide.size, PhysicalSize::new(704, 124));
        let narrow = locate(800, 460, 400);
        assert!(narrow.layout.above && narrow.layout.compact);
        assert_eq!(narrow.position, PhysicalPosition::new(-2000, 668));
    }

    #[test]
    fn manual_drag_keeps_toolbar_center_and_flips_up_near_bottom() {
        let locate = |state, current| {
            placement(
                PhysicalPosition::new(100, 10),
                PhysicalSize::new(800, 200),
                PhysicalPosition::new(0, 0),
                PhysicalSize::new(1200, 800),
                1.0,
                state,
                current,
            )
        };
        let initial = locate(DockState::default(), None);
        let dragged = PhysicalPosition::new(400, 700);
        let panel = locate(
            DockState {
                panel: Some(Panel::Performance),
                last: Some(initial),
                mock: false,
            },
            Some(dragged),
        );
        assert!(panel.manual && panel.layout.above);
        assert_eq!(panel.position, PhysicalPosition::new(384, 362));
        let closed = locate(
            DockState {
                last: Some(panel),
                ..Default::default()
            },
            Some(panel.position),
        );
        assert_eq!(closed.position, dragged);
    }

    #[test]
    fn panels_prefer_free_space_then_scroll_or_float() {
        let locate = |left, top, width, height| {
            placement(
                PhysicalPosition::new(left, top),
                PhysicalSize::new(width, height),
                PhysicalPosition::new(0, 0),
                PhysicalSize::new(1200, 800),
                1.0,
                DockState {
                    panel: Some(Panel::History),
                    ..Default::default()
                },
                None,
            )
        };
        let side = locate(10, 0, 400, 800);
        assert_eq!(side.position.x, 414);
        assert!(side.layout.compact);
        assert_eq!(side.size.width, 428);
        assert_eq!(locate(800, 0, 400, 800).position.x, 368);
        let short = locate(0, 300, 1200, 400);
        assert!(short.layout.above);
        assert_eq!(short.size.height, 296);
        let floating = locate(0, 0, 1200, 800);
        assert_eq!(floating.position, PhysicalPosition::new(772, 348));
    }
}
