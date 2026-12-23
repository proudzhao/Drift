use serde::{Deserialize, Serialize};
use tauri::Monitor;

use super::{Flow, WindowLayout, MIN_WINDOW_HEIGHT, MIN_WINDOW_WIDTH};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub(super) struct Screen {
    pub name: Option<String>,
    pub left: i32,
    pub top: i32,
    pub width: u32,
    pub height: u32,
    pub scale: f64,
}

impl From<&Monitor> for Screen {
    fn from(monitor: &Monitor) -> Self {
        let work = monitor.work_area();
        Self {
            name: monitor.name().cloned(),
            left: work.position.x,
            top: work.position.y,
            width: work.size.width,
            height: work.size.height,
            scale: monitor.scale_factor(),
        }
    }
}

fn overlap(layout: &WindowLayout, screen: &Screen) -> i64 {
    let width = (i64::from(layout.x) + i64::from(layout.width))
        .min(i64::from(screen.left) + i64::from(screen.width))
        - i64::from(layout.x.max(screen.left));
    let height = (i64::from(layout.y) + i64::from(layout.height))
        .min(i64::from(screen.top) + i64::from(screen.height))
        - i64::from(layout.y.max(screen.top));
    width.max(0) * height.max(0)
}

fn select_screen<'a>(layout: &WindowLayout, screens: &'a [Screen]) -> Option<&'a Screen> {
    if let Some(name) = layout
        .screen
        .as_ref()
        .and_then(|screen| screen.name.as_ref())
    {
        let mut matching = screens
            .iter()
            .filter(|screen| screen.name.as_ref() == Some(name));
        if let (Some(unique), None) = (matching.next(), matching.next()) {
            return Some(unique);
        }
    }
    screens
        .iter()
        .max_by_key(|screen| overlap(layout, screen))
        .filter(|screen| overlap(layout, screen) > 0)
}

pub(super) fn place(
    flow: Flow,
    saved: Option<&WindowLayout>,
    screens: &[Screen],
    fallback: &Screen,
) -> WindowLayout {
    let screen = saved
        .and_then(|layout| select_screen(layout, screens))
        .unwrap_or(fallback);
    let pixels = |logical: u32| (f64::from(logical) * screen.scale).round() as u32;
    let old = saved
        .and_then(|layout| layout.screen.as_ref())
        .filter(|old| old.scale > 0.0);
    let ratio = old.map_or(1.0, |old| screen.scale / old.scale);
    let (default_width, default_height) = match flow {
        Flow::Horizontal => (1280, 220),
        Flow::Vertical => (360, 600),
    };
    let dimension = |value: Option<u32>, default, minimum, available: u32| {
        value
            .map_or_else(
                || pixels(default).min(available.saturating_sub(pixels(48))),
                |value| (f64::from(value) * ratio).round() as u32,
            )
            .max(pixels(minimum))
            .min(available)
    };
    let width = dimension(
        saved.map(|layout| layout.width),
        default_width,
        MIN_WINDOW_WIDTH,
        screen.width,
    );
    let height = dimension(
        saved.map(|layout| layout.height),
        default_height,
        MIN_WINDOW_HEIGHT,
        screen.height,
    );
    let free_x = screen.width - width;
    let free_y = screen.height - height;
    let (offset_x, offset_y) = match saved {
        Some(layout) => {
            let offset =
                |value, origin| ((f64::from(value) - f64::from(origin)) * ratio).round() as u32;
            (
                offset(layout.x, old.map_or(screen.left, |old| old.left)),
                offset(layout.y, old.map_or(screen.top, |old| old.top)),
            )
        }
        None if flow == Flow::Vertical => (free_x.saturating_sub(pixels(24)), free_y / 2),
        None => (free_x / 2, pixels(24)),
    };
    WindowLayout {
        x: screen.left.saturating_add_unsigned(offset_x.min(free_x)),
        y: screen.top.saturating_add_unsigned(offset_y.min(free_y)),
        width,
        height,
        screen: Some(screen.clone()),
    }
}
