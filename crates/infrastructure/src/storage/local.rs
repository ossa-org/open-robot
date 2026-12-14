use std::path::Path;
use std::sync::Arc;

use open_home_documents::{Database, Documents, open};
use open_robot_app::AppError;

use super::backup::archive_of;
use super::{MODEL, RobotStore, failed, tables};

const FILE: &str = "open-robot.sqlite3";
const OLD_FILE: &str = "robots.sqlite3";

impl RobotStore {
    /// Opens the data of the standalone app. The first time it copies what an older version kept
    /// in tables. That file stays until a robot is forgotten.
    pub async fn in_directory(directory: &Path) -> Result<Self, AppError> {
        let documents = Database::file(&directory.join(FILE))
            .await
            .map_err(failed)?
            .of(MODEL.app);
        let old = directory.join(OLD_FILE);
        if old.exists() && documents.all().await.map_err(failed)?.is_empty() {
            archive_of(tables::read(&old).await?)
                .await?
                .import(&documents, &MODEL)
                .await
                .map_err(failed)?;
        }
        open(&documents, &MODEL).await.map_err(failed)?;
        Ok(Self {
            documents: Arc::new(documents),
            old_file: Some(old),
        })
    }
}

#[cfg(test)]
mod tests {
    use open_robot_app::{CredentialStorePort, FloorStorePort, RobotRepositoryPort};
    use open_robot_domain::{RobotId, RunKind};

    use super::*;

    const ROBOTS: [&str; 4] = [
        "CREATE TABLE robots (id TEXT PRIMARY KEY, name TEXT, model TEXT, address TEXT NOT NULL)",
        "INSERT INTO robots VALUES ('A1', 'Dusty', NULL, '192.168.1.2')",
        "CREATE TABLE credentials (robot_id TEXT PRIMARY KEY, password TEXT NOT NULL)",
        "INSERT INTO credentials VALUES ('A1', ':1:1486937829:secret')",
    ];
    const FLOORS: [&str; 6] = [
        "CREATE TABLE runs (robot_id TEXT, mission_id TEXT, kind TEXT, map_id TEXT, started_at INTEGER, room INTEGER, segments TEXT)",
        "INSERT INTO runs VALUES ('A1', 'm1', 'mapping', 'home', 5, 7, '[[[1,2]],[]]')",
        "CREATE TABLE rooms (robot_id TEXT, map_id TEXT, room_id TEXT, name TEXT, kind TEXT, map_version TEXT)",
        "INSERT INTO rooms VALUES ('A1', 'home', '5', 'Kitchen', 'rid', 'v1')",
        "CREATE TABLE layouts (robot_id TEXT, map_id TEXT, contents TEXT)",
        r#"INSERT INTO layouts VALUES ('A1', 'home', '{"names":[[1,2,"Kuchnia"]],"dividers":[],"joins":[]}')"#,
    ];
    const EARLIER_FLOORS: [&str; 4] = [
        "CREATE TABLE runs (robot_id TEXT, mission_id TEXT, kind TEXT, map_id TEXT, started_at INTEGER, segments TEXT)",
        "INSERT INTO runs VALUES ('A1', 'm1', 'clean', 'home', 1, '[[[1,2]]]')",
        "CREATE TABLE rooms (robot_id TEXT, map_id TEXT, room_id TEXT, name TEXT, kind TEXT)",
        "INSERT INTO rooms VALUES ('A1', 'home', '5', 'Kitchen', 'rid')",
    ];

    fn id() -> RobotId {
        RobotId::parse("A1").expect("id")
    }

    async fn older(statements: &[&'static str]) -> tempfile::TempDir {
        let directory = tempfile::tempdir().expect("directory");
        tables::write(&directory.path().join(OLD_FILE), statements).await;
        directory
    }

    #[tokio::test]
    async fn the_tables_of_an_older_version_are_taken_over_once() {
        let directory = older(&[&ROBOTS[..], &FLOORS[..]].concat()).await;
        let store = RobotStore::in_directory(directory.path())
            .await
            .expect("open");
        let robots = store.list().await.expect("robots");
        assert_eq!(robots[0].name.as_deref(), Some("Dusty"));
        assert!(store.load(&id()).await.expect("password").is_some());
        let runs = store.runs(&id()).await.expect("runs");
        assert_eq!((runs[0].kind, runs[0].room), (RunKind::Mapping, Some(7)));
        assert_eq!(runs[0].point_count(), 1);
        let rooms = store.rooms(&id()).await.expect("rooms");
        assert_eq!(rooms[0].map_version.as_deref(), Some("v1"));
        let layout = store.layout(&id(), Some("home")).await.expect("layout");
        assert_eq!(layout.names[0].name, "Kuchnia");

        store.remove(&id()).await.expect("remove");
        let again = RobotStore::in_directory(directory.path())
            .await
            .expect("open again");
        assert_eq!(again.list().await, Ok(Vec::new()));
    }

    #[tokio::test]
    async fn tables_from_before_there_were_rooms_are_enough() {
        let directory = older(&[&ROBOTS[..], &EARLIER_FLOORS[..]].concat()).await;
        let store = RobotStore::in_directory(directory.path())
            .await
            .expect("open");
        assert_eq!(store.runs(&id()).await.expect("runs")[0].room, None);
        let rooms = store.rooms(&id()).await.expect("rooms");
        assert_eq!(rooms[0].map_version, None);
        let directory = older(&ROBOTS).await;
        let store = RobotStore::in_directory(directory.path())
            .await
            .expect("open");
        assert_eq!(store.list().await.expect("robots").len(), 1);
    }

    #[tokio::test]
    async fn no_password_stays_behind_in_the_older_file() {
        let directory = older(&ROBOTS).await;
        let store = RobotStore::in_directory(directory.path())
            .await
            .expect("open");
        let old = directory.path().join(OLD_FILE);
        assert!(old.exists());
        store.delete(&id()).await.expect("forget");
        assert!(!old.exists());
    }
}
