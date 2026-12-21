use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Action {
    Status,
    Enable,
    Repair,
    OpenFolder,
    Unregister,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(
    not(all(
        any(target_os = "macos", windows),
        any(not(debug_assertions), feature = "chrome-video-probe")
    )),
    allow(dead_code)
)]
pub(crate) enum Files {
    Missing,
    Ready,
    Outdated,
    Conflict,
    Unavailable,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SetupStatus {
    pub registered: bool,
    pub can_repair: bool,
    pub files: Files,
    pub folder: std::path::PathBuf,
}

#[tauri::command]
pub(crate) fn chrome_video_setup(
    window: tauri::WebviewWindow,
    action: Action,
) -> Result<Option<SetupStatus>, String> {
    if window.label() != "control" {
        return Err("只能从设置窗口管理视频弹幕".into());
    }
    #[cfg(all(
        any(target_os = "macos", windows),
        any(not(debug_assertions), feature = "chrome-video-probe")
    ))]
    return crate::chrome_video_host::setup::run(&window, action).map(Some);

    #[cfg(not(all(
        any(target_os = "macos", windows),
        any(not(debug_assertions), feature = "chrome-video-probe")
    )))]
    {
        let _ = action;
        Ok(None)
    }
}
