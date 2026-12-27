use std::{
    fs,
    path::{Path, PathBuf},
};

use serde::Serialize;
use tauri::{AppHandle, Manager};

#[cfg(windows)]
const PORTABLE_FLAG: &str = "portable.flag";
const DATA_DIR: &str = "data";
const CONFIG_DIR: &str = "config";
const LOG_DIR: &str = "logs";
const RECORD_DIR: &str = "records";
const WEBVIEW_DIR: &str = "cache/webview2";
const INSTALLED_RECORD_DIR: &str = "danmaku-records";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum RuntimeMode {
    Installed,
    Portable,
}

#[derive(Clone, Debug)]
pub struct RuntimePaths {
    mode: RuntimeMode,
    executable_dir: PathBuf,
    data_dir: Option<PathBuf>,
}

impl RuntimePaths {
    pub fn detect_current() -> Result<Self, String> {
        let executable =
            std::env::current_exe().map_err(|error| format!("无法定位应用：{error}"))?;
        Self::from_executable_path(&executable)
    }

    pub fn from_executable_path(executable: &Path) -> Result<Self, String> {
        let executable_dir = executable
            .parent()
            .filter(|path| !path.as_os_str().is_empty())
            .ok_or_else(|| "应用路径没有有效的父目录".to_string())?
            .to_path_buf();

        #[cfg(windows)]
        let mode = match fs::symlink_metadata(executable_dir.join(PORTABLE_FLAG)) {
            Ok(metadata) if metadata.file_type().is_file() => RuntimeMode::Portable,
            Ok(_) => return Err("portable.flag 必须是普通文件".to_string()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => RuntimeMode::Installed,
            Err(error) => return Err(format!("检查 portable.flag 失败：{error}")),
        };

        #[cfg(not(windows))]
        let mode = RuntimeMode::Installed;

        let data_dir = (mode == RuntimeMode::Portable).then(|| executable_dir.join(DATA_DIR));
        Ok(Self {
            mode,
            executable_dir,
            data_dir,
        })
    }

    pub fn mode(&self) -> RuntimeMode {
        self.mode
    }

    pub fn is_portable(&self) -> bool {
        self.mode == RuntimeMode::Portable
    }

    pub fn executable_dir(&self) -> &Path {
        &self.executable_dir
    }

    pub fn instance_namespace(&self) -> String {
        instance_namespace_for_path(&self.executable_dir, self.is_portable())
    }

    pub fn config_dir(&self, app: &AppHandle) -> Result<PathBuf, String> {
        self.portable_path(CONFIG_DIR, || app.path().app_config_dir())
    }

    pub fn data_dir(&self, app: &AppHandle) -> Result<PathBuf, String> {
        self.portable_path("", || app.path().app_data_dir())
    }

    pub fn log_dir(&self, app: &AppHandle) -> Result<PathBuf, String> {
        self.portable_path(LOG_DIR, || app.path().app_log_dir())
    }

    pub fn record_dir(&self, app: &AppHandle) -> Result<PathBuf, String> {
        if let Some(data_dir) = &self.data_dir {
            return Ok(data_dir.join(RECORD_DIR));
        }
        app.path()
            .app_data_dir()
            .map(|path| path.join(INSTALLED_RECORD_DIR))
            .map_err(|error| error.to_string())
    }

    pub fn webview_data_dir(&self, app: &AppHandle) -> Result<PathBuf, String> {
        self.portable_path(WEBVIEW_DIR, || app.path().app_data_dir())
    }

    pub fn initialize(&self, _app: &AppHandle) -> Result<(), String> {
        if !self.is_portable() {
            return Ok(());
        }

        self.initialize_portable()
    }

    pub fn initialize_portable(&self) -> Result<(), String> {
        if !self.is_portable() {
            return Ok(());
        }

        for path in [
            self.executable_dir.join(DATA_DIR).join(CONFIG_DIR),
            self.executable_dir.join(DATA_DIR).join(LOG_DIR),
            self.executable_dir.join(DATA_DIR).join(RECORD_DIR),
            self.executable_dir.join(DATA_DIR).join(WEBVIEW_DIR),
        ] {
            fs::create_dir_all(&path)
                .map_err(|error| format!("无法创建便携数据目录 {}：{error}", path.display()))?;
            ensure_writable(&path)?;
        }
        Ok(())
    }

    fn portable_path<F>(&self, suffix: &str, installed: F) -> Result<PathBuf, String>
    where
        F: FnOnce() -> Result<PathBuf, tauri::Error>,
    {
        if let Some(data_dir) = &self.data_dir {
            return Ok(if suffix.is_empty() {
                data_dir.clone()
            } else {
                data_dir.join(suffix)
            });
        }
        installed().map_err(|error| error.to_string())
    }
}

#[cfg(windows)]
pub fn webview2_runtime_available() -> bool {
    use winreg::{enums::*, RegKey};

    const KEY_PATHS: [&str; 2] = [
        "Software\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
        "Software\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",
    ];

    [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE]
        .into_iter()
        .any(|root| {
            KEY_PATHS.iter().any(|path| {
                RegKey::predef(root)
                    .open_subkey_with_flags(path, KEY_READ)
                    .and_then(|key: RegKey| key.get_value::<String, _>("pv"))
                    .is_ok_and(|version| !version.trim().is_empty())
            })
        })
}

pub fn show_startup_error(title: &str, message: &str) {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK};

        let title: Vec<u16> = std::ffi::OsStr::new(title)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        let message: Vec<u16> = std::ffi::OsStr::new(message)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();
        unsafe {
            MessageBoxW(
                std::ptr::null_mut(),
                message.as_ptr(),
                title.as_ptr(),
                MB_OK | MB_ICONERROR,
            );
        }
    }

    #[cfg(not(windows))]
    eprintln!("{title}: {message}");
}

pub fn runtime_paths(app: &AppHandle) -> Result<tauri::State<'_, RuntimePaths>, String> {
    app.try_state::<RuntimePaths>()
        .ok_or_else(|| "运行模式状态未注册".to_string())
}

pub fn current_instance_namespace() -> String {
    RuntimePaths::detect_current()
        .map(|runtime| runtime.instance_namespace())
        .unwrap_or_else(|_| "installed".to_string())
}

fn instance_namespace_for_path(path: &Path, portable: bool) -> String {
    if !portable {
        return "installed".to_string();
    }
    let digest = md5::compute(path.to_string_lossy().as_bytes());
    format!("portable-{:x}", digest)[..22].to_string()
}

fn ensure_writable(path: &Path) -> Result<(), String> {
    let probe = path.join(format!(".drift-write-test-{}", std::process::id()));
    fs::write(&probe, b"drift")
        .map_err(|error| format!("便携数据目录不可写 {}：{error}", path.display()))?;
    fs::remove_file(&probe).map_err(|error| format!("无法清理便携数据目录测试文件：{error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn portable_flag_is_resolved_relative_to_executable_not_working_directory() {
        let root = tempfile::tempdir().unwrap();
        let executable = root.path().join("中文 目录").join("drift.exe");
        fs::create_dir_all(executable.parent().unwrap()).unwrap();
        fs::write(executable.parent().unwrap().join(PORTABLE_FLAG), b"").unwrap();

        let paths = RuntimePaths::from_executable_path(&executable).unwrap();

        assert_eq!(paths.mode(), RuntimeMode::Portable);
        assert_eq!(
            paths.data_dir.unwrap(),
            executable.parent().unwrap().join(DATA_DIR)
        );
    }

    #[test]
    fn missing_flag_uses_installed_mode() {
        let root = tempfile::tempdir().unwrap();
        let executable = root.path().join("drift.exe");

        let paths = RuntimePaths::from_executable_path(&executable).unwrap();

        assert_eq!(paths.mode(), RuntimeMode::Installed);
        assert!(paths.data_dir.is_none());
    }

    #[test]
    fn installed_instances_keep_a_stable_namespace() {
        assert_eq!(
            instance_namespace_for_path(Path::new("C:/Drift"), false),
            "installed"
        );
    }

    #[test]
    fn portable_instances_are_namespaced_by_executable_directory() {
        let first = instance_namespace_for_path(Path::new("C:/Drift-A"), true);
        let second = instance_namespace_for_path(Path::new("C:/Drift-B"), true);
        assert!(first.starts_with("portable-"));
        assert_ne!(first, second);
    }

    #[cfg(windows)]
    #[test]
    fn directory_flag_is_rejected() {
        let root = tempfile::tempdir().unwrap();
        let executable = root.path().join("drift.exe");
        fs::create_dir_all(executable.parent().unwrap().join(PORTABLE_FLAG)).unwrap();

        let error = RuntimePaths::from_executable_path(&executable).unwrap_err();

        assert!(error.contains("portable.flag"));
    }
}
