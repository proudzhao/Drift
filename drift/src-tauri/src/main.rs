// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(all(
        any(target_os = "macos", windows),
        any(not(debug_assertions), feature = "chrome-video-probe")
    ))]
    if let Some(flag) = std::env::args_os().nth(1) {
        if let Some(result) =
            drift_lib::chrome_video_host::dispatch(&flag, std::env::args_os().skip(2))
        {
            if let Err(error) = result {
                eprintln!("Chrome video host: {error}");
                std::process::exit(1);
            }
            return;
        }
    }
    #[cfg(all(target_os = "macos", debug_assertions, feature = "chrome-video-probe"))]
    if let Some(flag) = std::env::args_os().nth(1) {
        let network = flag == "--chrome-video-danmaku-probe";
        let preview = flag == "--chrome-video-danmaku-preview";
        if preview || network || flag == "--chrome-video-probe" {
            if let Err(error) =
                drift_lib::video_probe::run(std::env::args_os().skip(2), network, preview)
            {
                eprintln!("Chrome video probe: {error}");
                std::process::exit(1);
            }
            return;
        }
    }
    drift_lib::run()
}
