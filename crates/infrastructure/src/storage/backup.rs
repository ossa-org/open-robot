use async_trait::async_trait;
use open_home_documents::{Archive, Change, Documents, MemoryDocuments};
use open_robot_app::{AppError, BackupPort};
use open_robot_domain::{RobotId, RobotPassword};
use serde::Deserialize;

use super::robots::{StoredPassword, StoredRobot};
use super::{CREDENTIALS, MODEL, ROBOTS, RobotStore, failed, put, storage};

#[async_trait]
impl BackupPort for RobotStore {
    async fn make(&self) -> Result<Vec<u8>, AppError> {
        Archive::make(self.documents.as_ref(), MODEL.app, MODEL.version)
            .await
            .and_then(|archive| archive.write())
            .map_err(failed)
    }

    async fn bring_in(&self, bytes: &[u8]) -> Result<(), AppError> {
        let archive = match from_toml(bytes)? {
            Some(changes) => archive_of(changes).await?,
            None => Archive::read(bytes).map_err(failed)?,
        };
        archive
            .import(self.documents.as_ref(), &MODEL)
            .await
            .map_err(failed)
    }
}

/// Packs documents of the first schema, so an import brings them up to date like any others.
pub(super) async fn archive_of(changes: Vec<Change>) -> Result<Archive, AppError> {
    let documents = MemoryDocuments::default();
    documents.apply(changes).await.map_err(failed)?;
    Archive::make(&documents, MODEL.app, MODEL.version)
        .await
        .map_err(failed)
}

/// The robots of a backup made before there were archives. Such a file has no maps.
#[derive(Deserialize)]
struct TomlBackup {
    version: u32,
    robots: Vec<TomlRobot>,
}

#[derive(Deserialize)]
struct TomlRobot {
    #[serde(flatten)]
    robot: StoredRobot,
    password: Option<String>,
}

fn from_toml(bytes: &[u8]) -> Result<Option<Vec<Change>>, AppError> {
    let backup = std::str::from_utf8(bytes)
        .ok()
        .and_then(|text| toml::from_str::<TomlBackup>(text).ok());
    let Some(backup) = backup else {
        return Ok(None);
    };
    if backup.version != 1 {
        return Err(storage(format!(
            "unsupported backup version {}",
            backup.version
        )));
    }
    let mut changes = Vec::new();
    for TomlRobot { robot, password } in backup.robots {
        let key = RobotId::parse(&robot.id)?.to_string();
        if let Some(password) = password {
            let password = RobotPassword::parse(&password)?.expose().to_owned();
            let stored = StoredPassword { password };
            changes.push(put(CREDENTIALS, key.clone(), &stored)?);
        }
        changes.push(put(ROBOTS, key, &robot)?);
    }
    Ok(Some(changes))
}

#[cfg(test)]
mod tests {
    use open_robot_app::{CredentialStorePort, FloorStorePort, RobotRepositoryPort};
    use open_robot_domain::{FloorPoint, Layout, RoomName};

    use super::*;
    use crate::storage::in_memory;

    const TOML: &str = r#"
version = 1

[[robots]]
id = "A1"
name = "Kitchen"
model = "i715820"
address = "192.168.1.40"
password = ":1:1486937829:secret"

[[robots]]
id = "B2"
address = "192.168.1.41"
"#;

    #[tokio::test]
    async fn everything_travels_to_another_store_and_back() {
        let first = in_memory();
        first.bring_in(TOML.as_bytes()).await.expect("older backup");
        let id = RobotId::parse("A1").expect("id");
        let layout = Layout {
            names: vec![RoomName {
                place: FloorPoint { x_mm: 1, y_mm: 2 },
                name: "Kuchnia".to_owned(),
            }],
            ..Layout::default()
        };
        let saved = first.save_layout(&id, Some("home"), &layout).await;
        saved.expect("layout");

        let second = in_memory();
        let backup = first.make().await.expect("backup");
        second.bring_in(&backup).await.expect("there");
        let third = in_memory();
        let backup = second.make().await.expect("backup");
        third.bring_in(&backup).await.expect("back");

        assert_eq!(third.list().await, first.list().await);
        assert_eq!(third.list().await.expect("robots").len(), 2);
        assert!(third.load(&id).await.expect("password").is_some());
        assert_eq!(third.layout(&id, Some("home")).await, Ok(layout));
    }

    #[tokio::test]
    async fn a_backup_that_makes_no_sense_changes_nothing() {
        let store = in_memory();
        for wrong in [
            "nothing".to_owned(),
            TOML.replace("version = 1", "version = 2"),
            TOML.replace("A1", "A 1"),
            TOML.replace(":1:1486937829:secret", "secret"),
        ] {
            assert!(store.bring_in(wrong.as_bytes()).await.is_err(), "{wrong}");
        }
        assert_eq!(store.list().await, Ok(Vec::new()));
    }
}
