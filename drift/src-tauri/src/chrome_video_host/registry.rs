use super::{matches_registration, redirected, update_registration, Manifest, HOST};
use std::ffi::OsString;
use std::fs;
use std::io;
use std::path::Path;
use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE, REG_SZ};
use winreg::RegKey;

pub(super) struct Registration(String);

impl Registration {
    pub(super) fn chrome() -> Self {
        Self(format!(
            r"Software\Google\Chrome\NativeMessagingHosts\{HOST}"
        ))
    }

    #[cfg(test)]
    pub(super) fn isolated(root: &Path) -> Self {
        Self(format!(
            r"Software\Drift-Test-{}-{}",
            std::process::id(),
            root.file_name().unwrap().to_string_lossy()
        ))
    }

    fn key(&self, path: &Path, access: u32) -> io::Result<Option<RegKey>> {
        let key = match RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey_with_flags(&self.0, KEY_READ | access)
        {
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            result => result?,
        };
        match key.get_raw_value("") {
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error),
            Ok(value)
                if value.vtype == REG_SZ
                    && key.get_value::<OsString, _>("")? == path.as_os_str() =>
            {
                Ok(Some(key))
            }
            Ok(_) => Err(io::ErrorKind::AlreadyExists.into()),
        }
    }

    pub(super) fn linked(&self, path: &Path) -> io::Result<bool> {
        match fs::symlink_metadata(path.parent().unwrap()) {
            Ok(info) if redirected(&info) || !info.is_dir() => {
                return Err(io::ErrorKind::InvalidData.into())
            }
            Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
            _ => (),
        }
        Ok(self.key(path, 0)?.is_some())
    }

    fn status(&self, path: &Path, manifest: &Manifest) -> io::Result<bool> {
        let linked = self.linked(path)?;
        Ok(matches_registration(path, manifest)? && linked)
    }

    pub(super) fn update(&self, path: &Path, manifest: &Manifest, install: bool) -> io::Result<()> {
        if self.status(path, manifest)? && install {
            return Ok(());
        }
        let user = RegKey::predef(HKEY_CURRENT_USER);
        if install {
            let existed = matches_registration(path, manifest)?;
            update_registration(path, manifest, true)?;
            let register = || -> io::Result<()> {
                let (key, _) = user.create_subkey(&self.0)?;
                if self.key(path, 0)?.is_none() {
                    key.set_value("", &path.as_os_str())?;
                }
                Ok(())
            };
            if let Err(error) = register() {
                if !existed {
                    let _ = update_registration(path, manifest, false);
                }
                return Err(error);
            }
        } else {
            if let Some(key) = self.key(path, KEY_SET_VALUE)? {
                key.delete_value("")?;
                let info = key.query_info()?;
                if info.values == 0 && info.sub_keys == 0 {
                    user.delete_subkey(&self.0)?;
                }
            }
            update_registration(path, manifest, false)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repairs_missing_manifest_and_preserves_foreign_registration() {
        let temp = tempfile::tempdir().unwrap();
        let registration = Registration::isolated(temp.path());
        let path = temp.path().join("助手 目录/host.json");
        let manifest = Manifest::new(temp.path().join("Drift 测试/drift.exe"));
        let user = RegKey::predef(HKEY_CURRENT_USER);
        assert!(!registration.status(&path, &manifest).unwrap());
        assert!(user.open_subkey(&registration.0).is_err());
        registration.update(&path, &manifest, true).unwrap();
        fs::remove_file(&path).unwrap();
        assert!(!registration.status(&path, &manifest).unwrap());
        registration.update(&path, &manifest, true).unwrap();
        assert!(registration.status(&path, &manifest).unwrap());
        let (key, _) = user.create_subkey(&registration.0).unwrap();
        key.set_value("", &"foreign").unwrap();
        for install in [true, false] {
            assert!(registration.update(&path, &manifest, install).is_err());
        }
        assert_eq!(key.get_value::<String, _>("").unwrap(), "foreign");
        assert!(path.exists());
        key.set_value("", &path.as_os_str()).unwrap();
        key.set_value("other", &"keep").unwrap();
        registration.update(&path, &manifest, false).unwrap();
        assert!(!path.exists());
        assert_eq!(key.get_value::<String, _>("other").unwrap(), "keep");
        user.delete_subkey(&registration.0).unwrap();
    }
}
