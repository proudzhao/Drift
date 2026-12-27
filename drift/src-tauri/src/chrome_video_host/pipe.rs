use super::{send_frame, HOST};
use crate::video_probe::{IO_TIMEOUT, MAX_FRAME};
use std::ffi::{c_void, CStr, CString};
use std::io::{self, Read, Write};
use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
use std::ptr::null_mut;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::windows::named_pipe::{
    ClientOptions, NamedPipeClient, NamedPipeServer, ServerOptions,
};
use tokio::runtime::{Builder, Runtime};
use tokio::time::timeout;
use windows_sys::Win32::{
    Foundation::{LocalFree, ERROR_BROKEN_PIPE, ERROR_NO_DATA},
    Security::{
        Authorization::{
            ConvertSidToStringSidA, ConvertStringSecurityDescriptorToSecurityDescriptorA,
            GetSecurityInfo, SDDL_REVISION_1, SE_KERNEL_OBJECT,
        },
        GetTokenInformation, TokenUser, OWNER_SECURITY_INFORMATION, SECURITY_ATTRIBUTES,
        SECURITY_MAX_SID_SIZE, TOKEN_QUERY, TOKEN_USER,
    },
    System::Threading::{GetCurrentProcess, OpenProcessToken},
};

struct LocalAllocation(*mut c_void);

impl Drop for LocalAllocation {
    fn drop(&mut self) {
        unsafe {
            LocalFree(self.0);
        }
    }
}

unsafe fn sid_string(sid: *mut c_void) -> io::Result<String> {
    let mut text = null_mut();
    if ConvertSidToStringSidA(sid, &mut text) == 0 {
        return Err(io::Error::last_os_error());
    }
    let _allocation = LocalAllocation(text.cast());
    Ok(CStr::from_ptr(text.cast()).to_string_lossy().into_owned())
}

fn user_sid() -> io::Result<String> {
    unsafe {
        let mut handle = null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut handle) == 0 {
            return Err(io::Error::last_os_error());
        }
        let token = OwnedHandle::from_raw_handle(handle);
        let mut buffer = [0usize;
            (size_of::<TOKEN_USER>() + SECURITY_MAX_SID_SIZE as usize).div_ceil(size_of::<usize>())];
        let mut length = 0;
        if GetTokenInformation(
            token.as_raw_handle(),
            TokenUser,
            buffer.as_mut_ptr().cast(),
            size_of_val(&buffer) as u32,
            &mut length,
        ) == 0
        {
            return Err(io::Error::last_os_error());
        }
        sid_string((*buffer.as_ptr().cast::<TOKEN_USER>()).User.Sid)
    }
}

fn check_owner(client: &NamedPipeClient, sid: &str) -> io::Result<()> {
    unsafe {
        let mut owner = null_mut();
        let mut descriptor = null_mut();
        let result = GetSecurityInfo(
            client.as_raw_handle(),
            SE_KERNEL_OBJECT,
            OWNER_SECURITY_INFORMATION,
            &mut owner,
            null_mut(),
            null_mut(),
            null_mut(),
            &mut descriptor,
        );
        if result != 0 {
            return Err(io::Error::from_raw_os_error(result as i32));
        }
        let _allocation = LocalAllocation(descriptor);
        if owner.is_null() || sid_string(owner)? != sid {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        Ok(())
    }
}

struct Endpoint {
    name: String,
    sid: String,
}

impl Endpoint {
    fn new(host: &str) -> io::Result<Self> {
        let sid = user_sid()?;
        Ok(Self {
            name: format!(r"\\.\pipe\{host}-{sid}"),
            sid,
        })
    }

    fn server(&self, first: bool) -> io::Result<NamedPipeServer> {
        let sddl = CString::new(format!("O:{0}D:P(A;;GA;;;{0})", self.sid)).unwrap();
        let mut descriptor = null_mut();
        unsafe {
            if ConvertStringSecurityDescriptorToSecurityDescriptorA(
                sddl.as_ptr().cast(),
                SDDL_REVISION_1,
                &mut descriptor,
                null_mut(),
            ) == 0
            {
                return Err(io::Error::last_os_error());
            }
            let _allocation = LocalAllocation(descriptor);
            let mut attributes = SECURITY_ATTRIBUTES {
                nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
                lpSecurityDescriptor: descriptor,
                bInheritHandle: 0,
            };
            ServerOptions::new()
                .first_pipe_instance(first)
                .reject_remote_clients(true)
                .create_with_security_attributes_raw(
                    &self.name,
                    (&mut attributes as *mut SECURITY_ATTRIBUTES).cast(),
                )
        }
    }

    fn connect(&self) -> io::Result<NamedPipeClient> {
        let client = ClientOptions::new().open(&self.name)?;
        check_owner(&client, &self.sid)?;
        Ok(client)
    }
}

pub(crate) struct Listener {
    endpoint: Endpoint,
    pending: NamedPipeServer,
    runtime: Arc<Runtime>,
}

impl Listener {
    pub(crate) fn bind() -> io::Result<Self> {
        Self::listen(Endpoint::new(&format!(
            "{HOST}-{}",
            crate::runtime::current_instance_namespace()
        ))?)
    }

    fn listen(endpoint: Endpoint) -> io::Result<Self> {
        let runtime = Arc::new(
            Builder::new_multi_thread()
                .worker_threads(1)
                .enable_all()
                .build()?,
        );
        let pending = {
            let _entered = runtime.enter();
            endpoint.server(true)?
        };
        Ok(Self {
            endpoint,
            pending,
            runtime,
        })
    }

    fn accept(&mut self) -> io::Result<Stream> {
        loop {
            let connected = self.runtime.block_on(self.pending.connect());
            let _entered = self.runtime.enter();
            let next = self.endpoint.server(false)?;
            let pipe = std::mem::replace(&mut self.pending, next);
            if let Err(error) = connected {
                if matches!(
                    error.raw_os_error().map(|code| code as u32),
                    Some(ERROR_NO_DATA | ERROR_BROKEN_PIPE)
                ) {
                    continue;
                }
                return Err(error);
            }
            return Ok(Stream {
                pipe,
                runtime: self.runtime.clone(),
                read_timeout: Some(IO_TIMEOUT),
                write_timeout: Some(IO_TIMEOUT),
            });
        }
    }

    pub(crate) fn incoming(mut self) -> impl Iterator<Item = io::Result<Stream>> {
        std::iter::from_fn(move || Some(self.accept()))
    }
}

pub(crate) struct Stream {
    pipe: NamedPipeServer,
    runtime: Arc<Runtime>,
    read_timeout: Option<Duration>,
    write_timeout: Option<Duration>,
}

impl Stream {
    pub(crate) fn set_read_timeout(&mut self, duration: Option<Duration>) -> io::Result<()> {
        self.read_timeout = duration;
        Ok(())
    }

    pub(crate) fn set_write_timeout(&mut self, duration: Option<Duration>) -> io::Result<()> {
        self.write_timeout = duration;
        Ok(())
    }
}

impl Read for Stream {
    fn read(&mut self, bytes: &mut [u8]) -> io::Result<usize> {
        self.runtime.block_on(async {
            match self.read_timeout {
                Some(limit) => timeout(limit, self.pipe.read(bytes)).await?,
                None => self.pipe.read(bytes).await,
            }
        })
    }
}

impl Write for Stream {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.runtime.block_on(async {
            match self.write_timeout {
                Some(limit) => timeout(limit, self.pipe.write(bytes)).await?,
                None => self.pipe.write(bytes).await,
            }
        })
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

async fn relay(
    mut reader: impl AsyncReadExt + Unpin,
    mut writer: impl AsyncWriteExt + Unpin,
) -> io::Result<()> {
    let mut frame = [0u8; MAX_FRAME + 4];
    loop {
        if reader.read(&mut frame[..1]).await? == 0 {
            return Ok(());
        }
        timeout(IO_TIMEOUT, async {
            reader.read_exact(&mut frame[1..4]).await?;
            let size = u32::from_ne_bytes(frame[..4].try_into().unwrap()) as usize;
            if !(1..=MAX_FRAME).contains(&size) {
                return Err(io::ErrorKind::InvalidData.into());
            }
            reader.read_exact(&mut frame[4..4 + size]).await?;
            writer.write_all(&frame[..4 + size]).await?;
            writer.flush().await
        })
        .await??;
    }
}

pub(super) fn run_host() -> io::Result<()> {
    let runtime = Builder::new_current_thread().enable_all().build()?;
    let result = runtime.block_on(async {
        let Ok(pipe) = Endpoint::new(&format!(
            "{HOST}-{}",
            crate::runtime::current_instance_namespace()
        ))
        .and_then(|endpoint| endpoint.connect()) else {
            return send_frame(
                &mut io::stdout().lock(),
                br#"{"kind":"receiver-unavailable"}"#,
            );
        };
        let (reader, writer) = tokio::io::split(pipe);
        tokio::select! {
            result = relay(tokio::io::stdin(), writer) => result,
            result = relay(reader, tokio::io::stdout()) => result,
        }
    });
    runtime.shutdown_background();
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relay_preserves_binary_frames_and_rejects_invalid_lengths() {
        let runtime = Builder::new_current_thread().enable_all().build().unwrap();
        let mut input = Vec::new();
        send_frame(&mut input, b"start").unwrap();
        send_frame(&mut input, "开始跟随".as_bytes()).unwrap();
        let mut output = Vec::new();
        runtime
            .block_on(relay(input.as_slice(), &mut output))
            .unwrap();
        assert_eq!(output, input);
        for size in [0_u32, MAX_FRAME as u32 + 1] {
            let header = size.to_ne_bytes();
            let error = runtime
                .block_on(relay(header.as_slice(), &mut output))
                .unwrap_err();
            assert_eq!(error.kind(), io::ErrorKind::InvalidData);
        }
    }

    #[test]
    fn private_pipe_has_one_listener_and_recovers_after_disconnect() {
        let host = format!("drift-test-{}", std::process::id());
        let mut listener = Listener::listen(Endpoint::new(&host).unwrap()).unwrap();
        assert!(Listener::listen(Endpoint::new(&host).unwrap()).is_err());
        for _ in 0..2 {
            let mut client = listener
                .runtime
                .block_on(async { listener.endpoint.connect() })
                .unwrap();
            let mut server = listener.accept().unwrap();
            listener
                .runtime
                .block_on(client.write_all(b"request"))
                .unwrap();
            let mut request = [0; 7];
            server.read_exact(&mut request).unwrap();
            assert_eq!(&request, b"request");
            server.write_all(b"reply").unwrap();
            let mut reply = [0; 5];
            listener
                .runtime
                .block_on(client.read_exact(&mut reply))
                .unwrap();
            assert_eq!(&reply, b"reply");
            drop(client);
            assert!(!matches!(server.read(&mut request), Ok(1..)));
        }
    }
}
