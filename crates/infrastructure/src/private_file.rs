use std::io;
use std::path::Path;

/// Creates the file if needed and makes it readable by its owner only.
pub fn keep_private(path: &Path) -> io::Result<()> {
    let mut options = std::fs::OpenOptions::new();
    options.create(true).append(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        let file = options.mode(0o600).open(path)?;
        file.set_permissions(std::fs::Permissions::from_mode(0o600))
    }
    #[cfg(not(unix))]
    options.open(path).map(drop)
}

/// Replaces the file with the given secret contents.
pub fn write_private(path: &Path, contents: impl AsRef<[u8]>) -> io::Result<()> {
    keep_private(path)?;
    std::fs::write(path, contents)
}

#[cfg(all(test, unix))]
mod tests {
    use std::os::unix::fs::PermissionsExt;

    use super::*;

    #[test]
    fn a_file_that_was_open_to_others_is_closed_to_them() {
        let directory = tempfile::tempdir().expect("directory");
        let path = directory.path().join("secret");
        std::fs::write(&path, "old and longer").expect("write");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).expect("mode");
        write_private(&path, "new").expect("write");
        let mode = std::fs::metadata(&path)
            .expect("metadata")
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);
        assert_eq!(std::fs::read_to_string(&path).expect("read"), "new");
    }
}
