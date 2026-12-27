use crate::video_probe;
use serde::{Deserialize, Serialize};
#[cfg(target_os = "macos")]
use std::env;
use std::ffi::OsString;
use std::fs::{self, File, OpenOptions};
#[cfg(target_os = "macos")]
use std::fs::{DirBuilder, Permissions};
use std::io::{self, Read, Write};
#[cfg(target_os = "macos")]
use std::net::Shutdown;
#[cfg(target_os = "macos")]
use std::os::unix::fs::{DirBuilderExt, FileTypeExt, MetadataExt, OpenOptionsExt, PermissionsExt};
#[cfg(target_os = "macos")]
use std::os::unix::io::AsRawFd;
#[cfg(target_os = "macos")]
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::{Manager, WebviewWindow};

#[cfg(windows)]
pub(crate) mod pipe;
#[cfg(windows)]
mod registry;
pub(crate) mod setup;

#[cfg(debug_assertions)]
const HOST: &str = "app.drift.chrome_video_preview";
#[cfg(debug_assertions)]
const ORIGIN: &str = "chrome-extension://idbahpdmejpacifalaaomehlalhceafa/";
#[cfg(not(debug_assertions))]
const HOST: &str = "app.drift.chrome_video_local";
#[cfg(not(debug_assertions))]
const ORIGIN: &str = "chrome-extension://pinnmkoigljndeodpofbbhllkkafpjoa/";
#[cfg(target_os = "macos")]
const SOCKET: &str = "preview.sock";

pub fn dispatch(flag: &OsString, args: impl Iterator<Item = OsString>) -> Option<io::Result<()>> {
    if flag == ORIGIN {
        // Chrome may supply additional platform arguments after the caller origin.
        return Some(run_host());
    }
    #[cfg(all(debug_assertions, target_os = "macos"))]
    if flag == "--start-chrome-video-preview" {
        return Some(if args.count() == 0 {
            run_preview()
        } else {
            Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "unexpected preview argument",
            ))
        });
    }
    #[cfg(target_os = "macos")]
    let install = flag == "--install-chrome-video-host";
    #[cfg(target_os = "macos")]
    if install || flag == "--uninstall-chrome-video-host" {
        return Some(register(args, install));
    }
    #[cfg(windows)]
    let _ = args;
    if flag.to_string_lossy().starts_with("chrome-extension://") {
        return Some(Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "unexpected Chrome extension origin",
        )));
    }
    None
}

#[derive(Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    name: String,
    description: String,
    path: PathBuf,
    #[serde(rename = "type")]
    transport: String,
    allowed_origins: Vec<String>,
}

impl Manifest {
    fn new(path: PathBuf) -> Self {
        Self {
            name: HOST.into(),
            description: if cfg!(debug_assertions) {
                "Drift Chrome video preview"
            } else {
                "Drift Chrome video"
            }
            .into(),
            path,
            transport: "stdio".into(),
            allowed_origins: vec![ORIGIN.into()],
        }
    }
}

#[cfg(target_os = "macos")]
fn chrome_data_dir() -> Option<PathBuf> {
    env::var_os("HOME")
        .map(|home| PathBuf::from(home).join("Library/Application Support/Google/Chrome"))
        .filter(|path| path.is_absolute())
}

fn registration_path(data: &Path) -> PathBuf {
    data.join("NativeMessagingHosts")
        .join(format!("{HOST}.json"))
}

#[cfg(target_os = "macos")]
fn register(mut args: impl Iterator<Item = OsString>, install: bool) -> io::Result<()> {
    let data = match args.next() {
        Some(flag) if flag == "--user-data-dir" => args.next().map(PathBuf::from),
        Some(_) => None,
        None => chrome_data_dir(),
    };
    let data = data
        .filter(|path| path.is_absolute() && args.next().is_none())
        .ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::InvalidInput,
                "expected an absolute Chrome user data directory",
            )
        })?;
    let manifest = Manifest::new(env::current_exe()?.canonicalize()?);
    let path = registration_path(&data);
    update_registration(&path, &manifest, install)?;
    println!(
        "{}: {}",
        if install {
            "Registered"
        } else {
            "Unregistered"
        },
        path.display()
    );
    Ok(())
}

fn open_local(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.read(true);
    #[cfg(target_os = "macos")]
    options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(windows_sys::Win32::Storage::FileSystem::FILE_FLAG_OPEN_REPARSE_POINT);
    }
    let file = options.open(path)?;
    let metadata = file.metadata()?;
    if !metadata.is_file() || redirected(&metadata) {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(file)
}

#[cfg(windows)]
fn redirected(metadata: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    metadata.file_attributes()
        & windows_sys::Win32::Storage::FileSystem::FILE_ATTRIBUTE_REPARSE_POINT
        != 0
}

#[cfg(target_os = "macos")]
fn redirected(metadata: &fs::Metadata) -> bool {
    metadata.is_symlink()
}

fn read_registration(path: &Path) -> io::Result<Option<Manifest>> {
    let file = match open_local(path) {
        Ok(file) => file,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error),
    };
    if file.metadata()?.len() > 8192 {
        return Err(io::ErrorKind::InvalidData.into());
    }
    serde_json::from_reader(file.take(8192))
        .map(Some)
        .map_err(|_| io::ErrorKind::InvalidData.into())
}

fn matches_registration(path: &Path, expected: &Manifest) -> io::Result<bool> {
    match read_registration(path)? {
        None => Ok(false),
        Some(value) if value == *expected => Ok(true),
        Some(_) => Err(io::Error::new(
            io::ErrorKind::AlreadyExists,
            "conflicting Chrome host registration",
        )),
    }
}

fn stage_registration(path: &Path, manifest: &Manifest) -> io::Result<tempfile::NamedTempFile> {
    let directory = path.parent().expect("registration has a parent directory");
    fs::create_dir_all(directory)?;
    let mut staged = tempfile::NamedTempFile::new_in(directory)?;
    serde_json::to_writer_pretty(&mut staged, manifest)?;
    writeln!(staged)?;
    staged.as_file().sync_all()?;
    Ok(staged)
}

fn update_registration(path: &Path, manifest: &Manifest, install: bool) -> io::Result<()> {
    let registered = matches_registration(path, manifest)?;
    if !install {
        if registered {
            match fs::remove_file(path) {
                Err(error) if error.kind() == io::ErrorKind::NotFound => (),
                result => result?,
            }
        }
        return Ok(());
    }
    if registered {
        return Ok(());
    }
    let staged = stage_registration(path, manifest)?;
    match staged.persist_noclobber(path) {
        Ok(_) => Ok(()),
        Err(error)
            if error.error.kind() == io::ErrorKind::AlreadyExists
                && matches_registration(path, manifest)? =>
        {
            Ok(())
        }
        Err(error) => Err(error.error),
    }
}

#[cfg(target_os = "macos")]
fn effective_uid() -> u32 {
    // geteuid takes no arguments and has no safety preconditions.
    unsafe { libc::geteuid() }
}

#[cfg(target_os = "macos")]
fn socket_directory() -> PathBuf {
    // Keep the path short enough for macOS sockaddr_un, even with a long home path.
    let prefix = if cfg!(debug_assertions) {
        "drift-chrome-video"
    } else {
        "drift-chrome-video-local"
    };
    PathBuf::from(format!(
        "/tmp/{prefix}-{}-{}",
        crate::runtime::current_instance_namespace(),
        effective_uid()
    ))
}

#[cfg(target_os = "macos")]
fn check_private_path(path: &Path, directory: bool) -> io::Result<()> {
    let metadata = fs::symlink_metadata(path)?;
    let valid_type = if directory {
        metadata.is_dir()
    } else {
        metadata.file_type().is_socket()
    };
    let mode = if directory { 0o700 } else { 0o600 };
    if valid_type && metadata.uid() == effective_uid() && metadata.mode() & 0o777 == mode {
        Ok(())
    } else {
        Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "invalid private Chrome video socket path",
        ))
    }
}

#[cfg(target_os = "macos")]
struct ReceiverSocket {
    path: PathBuf,
    _lock: File,
}

#[cfg(target_os = "macos")]
impl ReceiverSocket {
    fn bind(directory: &Path) -> io::Result<(Self, UnixListener)> {
        match DirBuilder::new().mode(0o700).create(directory) {
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => (),
            result => result?,
        }
        check_private_path(directory, true)?;
        let lock = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(false)
            .mode(0o600)
            .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
            .open(directory.join("preview.lock"))?;
        if !lock.metadata()?.is_file() {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "invalid Chrome video receiver lock",
            ));
        }
        // The open file owns the lock until the socket is removed or the process exits.
        if unsafe { libc::flock(lock.as_raw_fd(), libc::LOCK_EX | libc::LOCK_NB) } != 0 {
            return Err(io::Error::last_os_error());
        }
        let path = directory.join(SOCKET);
        match check_private_path(&path, false) {
            Ok(()) => fs::remove_file(&path)?,
            Err(error) if error.kind() == io::ErrorKind::NotFound => (),
            Err(error) => return Err(error),
        }
        let listener = UnixListener::bind(&path)?;
        let guard = Self { path, _lock: lock };
        fs::set_permissions(&guard.path, Permissions::from_mode(0o600))?;
        Ok((guard, listener))
    }
}

#[cfg(target_os = "macos")]
impl Drop for ReceiverSocket {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

#[derive(Default)]
pub(crate) struct OverlayReceiver(Mutex<bool>);

pub(crate) fn start_overlay(window: WebviewWindow) -> Result<(), &'static str> {
    let receiver = window.try_state::<OverlayReceiver>().ok_or_else(|| {
        tracing::warn!(target: "drift::video", "Chrome video receiver state unavailable");
        "video-receiver-unavailable"
    })?;
    let mut started = receiver
        .0
        .lock()
        .map_err(|_| "video-receiver-unavailable")?;
    if *started {
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    let binding = ReceiverSocket::bind(&socket_directory());
    #[cfg(windows)]
    let binding = pipe::Listener::bind().map(|listener| ((), listener));
    let (guard, listener) = binding.map_err(|error| {
        tracing::warn!(target: "drift::video", kind = ?error.kind(), "could not start Chrome video receiver");
        "video-receiver-unavailable"
    })?;
    *started = true;
    drop(started);

    let publisher = Arc::new(video_probe::FramePublisher::new(window));

    std::thread::spawn(move || {
        if let Err(error) = video_probe::serve_listener(listener, true, Some(publisher.clone())) {
            publisher.reset(video_probe::Status::Unavailable);
            tracing::warn!(target: "drift::video", kind = ?error.kind(), "Chrome video receiver stopped");
        }
        let _guard = guard;
    });
    Ok(())
}

#[cfg(all(debug_assertions, target_os = "macos"))]
fn run_preview() -> io::Result<()> {
    let (_guard, listener) = ReceiverSocket::bind(&socket_directory())?;
    video_probe::run_preview(listener)
}

fn send_frame(output: &mut impl Write, body: &[u8]) -> io::Result<()> {
    output.write_all(&(body.len() as u32).to_ne_bytes())?;
    output.write_all(body)?;
    output.flush()
}

#[cfg(any(test, target_os = "macos"))]
fn forward_frames(mut input: impl Read, mut output: impl Write) -> io::Result<()> {
    while let Some(frame) = video_probe::read_frame(&mut input, |_| Ok(()))? {
        send_frame(&mut output, &frame)?;
    }
    Ok(())
}

#[cfg(windows)]
fn run_host() -> io::Result<()> {
    pipe::run_host()
}

#[cfg(target_os = "macos")]
fn run_host() -> io::Result<()> {
    let directory = socket_directory();
    let socket = directory.join(SOCKET);
    let connection = check_private_path(&directory, true)
        .and_then(|()| check_private_path(&socket, false))
        .and_then(|()| UnixStream::connect(&socket));
    let reader = match connection {
        Ok(connection) => connection,
        Err(_) => {
            return send_frame(
                &mut io::stdout().lock(),
                br#"{"kind":"receiver-unavailable"}"#,
            )
        }
    };
    let writer = reader.try_clone()?;
    writer.set_write_timeout(Some(video_probe::IO_TIMEOUT))?;
    std::thread::spawn(move || {
        let _ = forward_frames(io::stdin().lock(), &writer);
        let _ = writer.shutdown(Shutdown::Both);
    });
    // This is a Chrome-owned process. Returning from main also ends a blocked stdin thread.
    match forward_frames(reader, io::stdout().lock()) {
        Err(error)
            if matches!(
                error.kind(),
                io::ErrorKind::BrokenPipe | io::ErrorKind::ConnectionReset
            ) =>
        {
            Ok(())
        }
        result => result,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_other_extensions_before_opening_a_window() {
        let origin = OsString::from(format!("{ORIGIN}extra"));
        let error = dispatch(&origin, std::iter::empty()).unwrap().unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::PermissionDenied);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn uninstall_preserves_symlinks_and_oversized_conflicts() {
        let temp = tempfile::tempdir().unwrap();
        let ours = Manifest::new("/Applications/drift.app/Contents/MacOS/drift".into());
        let path = temp.path().join("host.json");
        let link = temp.path().join("link.json");
        update_registration(&path, &ours, true).unwrap();
        std::os::unix::fs::symlink(&path, &link).unwrap();
        assert!(update_registration(&link, &ours, false).is_err());
        assert!(link.is_symlink());
        let mut data = fs::read(&path).unwrap();
        data.resize(8192, b' ');
        data.push(b'!');
        fs::write(&path, &data).unwrap();
        assert!(update_registration(&path, &ours, false).is_err());
        assert_eq!(fs::read(path).unwrap(), data);
    }

    #[test]
    fn registration_is_idempotent_and_leaves_conflicts_intact() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("NativeMessagingHosts/host.json");
        let ours = Manifest::new("/path with spaces/drift".into());
        let other = Manifest::new("/other/drift".into());
        update_registration(&path, &ours, true).unwrap();
        let original = fs::read(&path).unwrap();
        update_registration(&path, &ours, true).unwrap();
        assert_eq!(
            update_registration(&path, &other, true)
                .unwrap_err()
                .to_string(),
            "conflicting Chrome host registration"
        );
        assert!(update_registration(&path, &other, false).is_err());
        assert_eq!(fs::read(&path).unwrap(), original);
        update_registration(&path, &ours, false).unwrap();
        update_registration(&path, &ours, false).unwrap();
        assert!(!path.exists());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn preview_socket_has_single_owner_and_recovers_stale_socket() {
        let temp = tempfile::tempdir_in("/tmp").unwrap();
        let directory = temp.path().join("private");
        let (guard, listener) = ReceiverSocket::bind(&directory).unwrap();
        assert!(ReceiverSocket::bind(&directory).is_err());
        let path = guard.path.clone();
        assert!(UnixStream::connect(&path).is_ok());
        drop(listener);
        drop(guard);
        assert!(!path.exists());
        drop(UnixListener::bind(&path).unwrap());
        fs::set_permissions(&path, Permissions::from_mode(0o600)).unwrap();
        let (_guard, _listener) = ReceiverSocket::bind(&directory).unwrap();
        assert!(UnixStream::connect(&path).is_ok());
    }

    #[test]
    fn native_transport_preserves_framing_and_rejects_invalid_lengths() {
        let mut input = Vec::new();
        send_frame(&mut input, br#"{"kind":"start"}"#).unwrap();
        send_frame(&mut input, br#"{"kind":"stop"}"#).unwrap();
        let mut output = Vec::new();
        forward_frames(input.as_slice(), &mut output).unwrap();
        assert_eq!(input, output);
        assert_eq!(
            forward_frames(u32::MAX.to_ne_bytes().as_slice(), &mut output)
                .unwrap_err()
                .kind(),
            io::ErrorKind::InvalidData,
        );
        assert!(forward_frames(&input[..input.len() - 1], Vec::new()).is_err());
    }
}
