use async_trait::async_trait;
use open_roomba_app::{AppError, FloorStorePort, RoomTarget};
use open_roomba_domain::{FloorPoint, RobotId, Run, RunKind};
use sea_orm::sea_query::OnConflict;
use sea_orm::{
    ActiveValue::Set, ColumnTrait, ConnectionTrait, DatabaseConnection, DbErr, EntityTrait,
    QueryFilter, QueryOrder, QuerySelect, Schema, Statement,
};

use super::floor_entities::{room, run};

const RUNS_KEPT: u64 = 60;

/// Recorded runs and remembered rooms, next to the robots they belong to.
#[derive(Debug, Clone)]
pub struct SqliteFloorStore {
    connection: DatabaseConnection,
}

impl SqliteFloorStore {
    pub fn new(connection: DatabaseConnection) -> Self {
        Self { connection }
    }

    pub async fn migrate(connection: &DatabaseConnection) -> Result<(), AppError> {
        let backend = connection.get_database_backend();
        let schema = Schema::new(backend);
        for mut table in [
            schema.create_table_from_entity(run::Entity),
            schema.create_table_from_entity(room::Entity),
        ] {
            table.if_not_exists();
            connection
                .execute(backend.build(&table))
                .await
                .map_err(storage)?;
        }
        add_map_version(connection).await
    }

    async fn prune(&self, robot_id: &RobotId) -> Result<(), DbErr> {
        let oldest_kept: Option<i64> = run::Entity::find()
            .select_only()
            .column(run::Column::StartedAt)
            .filter(run::Column::RobotId.eq(robot_id.as_str()))
            .order_by_desc(run::Column::StartedAt)
            .offset(RUNS_KEPT - 1)
            .limit(1)
            .into_tuple()
            .one(&self.connection)
            .await?;
        if let Some(oldest_kept) = oldest_kept {
            run::Entity::delete_many()
                .filter(run::Column::RobotId.eq(robot_id.as_str()))
                .filter(run::Column::StartedAt.lt(oldest_kept))
                .exec(&self.connection)
                .await?;
        }
        Ok(())
    }
}

#[async_trait]
impl FloorStorePort for SqliteFloorStore {
    async fn save_run(&self, robot_id: &RobotId, run: &Run) -> Result<(), AppError> {
        let segments: Vec<Vec<(i32, i32)>> = run
            .segments
            .iter()
            .map(|segment| {
                segment
                    .iter()
                    .map(|point| (point.x_mm, point.y_mm))
                    .collect()
            })
            .collect();
        let model = run::ActiveModel {
            robot_id: Set(robot_id.as_str().to_owned()),
            mission_id: Set(run.mission_id.clone()),
            kind: Set(match run.kind {
                RunKind::Clean => "clean".to_owned(),
                RunKind::Mapping => "mapping".to_owned(),
            }),
            map_id: Set(run.map_id.clone()),
            started_at: Set(i64::try_from(run.started_at).unwrap_or(i64::MAX)),
            segments: Set(serde_json::to_string(&segments)
                .map_err(|error| AppError::Storage(error.to_string()))?),
        };
        run::Entity::insert(model)
            .on_conflict(
                OnConflict::columns([run::Column::RobotId, run::Column::MissionId])
                    .update_columns([run::Column::MapId, run::Column::Segments])
                    .to_owned(),
            )
            .exec_without_returning(&self.connection)
            .await
            .map_err(storage)?;
        self.prune(robot_id).await.map_err(storage)
    }

    async fn runs(&self, robot_id: &RobotId) -> Result<Vec<Run>, AppError> {
        run::Entity::find()
            .filter(run::Column::RobotId.eq(robot_id.as_str()))
            .order_by_desc(run::Column::StartedAt)
            .all(&self.connection)
            .await
            .map_err(storage)?
            .into_iter()
            .map(read_run)
            .collect()
    }

    async fn save_rooms(&self, robot_id: &RobotId, rooms: &[RoomTarget]) -> Result<(), AppError> {
        if rooms.is_empty() {
            return Ok(());
        }
        let mut updated = vec![room::Column::Name, room::Column::Kind];
        if rooms.iter().all(|room| room.map_version.is_some()) {
            updated.push(room::Column::MapVersion);
        }
        let models = rooms.iter().map(|room| room::ActiveModel {
            robot_id: Set(robot_id.as_str().to_owned()),
            map_id: Set(room.map_id.clone()),
            room_id: Set(room.id.clone()),
            name: Set(room.name.clone()),
            kind: Set(room.kind.clone()),
            map_version: Set(room.map_version.clone()),
        });
        room::Entity::insert_many(models)
            .on_conflict(
                OnConflict::columns([
                    room::Column::RobotId,
                    room::Column::MapId,
                    room::Column::RoomId,
                ])
                .update_columns(updated)
                .to_owned(),
            )
            .exec_without_returning(&self.connection)
            .await
            .map_err(storage)?;
        Ok(())
    }

    async fn rooms(&self, robot_id: &RobotId) -> Result<Vec<RoomTarget>, AppError> {
        Ok(room::Entity::find()
            .filter(room::Column::RobotId.eq(robot_id.as_str()))
            .all(&self.connection)
            .await
            .map_err(storage)?
            .into_iter()
            .map(|room| RoomTarget {
                id: room.room_id,
                name: room.name,
                kind: room.kind,
                map_id: room.map_id,
                map_version: room.map_version,
            })
            .collect())
    }

    async fn forget(&self, robot_id: &RobotId) -> Result<(), AppError> {
        run::Entity::delete_many()
            .filter(run::Column::RobotId.eq(robot_id.as_str()))
            .exec(&self.connection)
            .await
            .map_err(storage)?;
        room::Entity::delete_many()
            .filter(room::Column::RobotId.eq(robot_id.as_str()))
            .exec(&self.connection)
            .await
            .map_err(storage)?;
        Ok(())
    }
}

/// Databases made before rooms carried a map version lack the column.
async fn add_map_version(connection: &DatabaseConnection) -> Result<(), AppError> {
    let backend = connection.get_database_backend();
    let columns = connection
        .query_all(Statement::from_string(
            backend,
            "SELECT name FROM pragma_table_info('rooms')",
        ))
        .await
        .map_err(storage)?;
    let present = columns
        .iter()
        .filter_map(|row| row.try_get::<String>("", "name").ok())
        .any(|name| name == "map_version");
    if !present {
        connection
            .execute(Statement::from_string(
                backend,
                "ALTER TABLE rooms ADD COLUMN map_version TEXT",
            ))
            .await
            .map_err(storage)?;
    }
    Ok(())
}

fn read_run(model: run::Model) -> Result<Run, AppError> {
    let segments: Vec<Vec<(i32, i32)>> = serde_json::from_str(&model.segments)
        .map_err(|error| AppError::Storage(error.to_string()))?;
    Ok(Run {
        mission_id: model.mission_id,
        kind: if model.kind == "mapping" {
            RunKind::Mapping
        } else {
            RunKind::Clean
        },
        map_id: model.map_id,
        started_at: u64::try_from(model.started_at).unwrap_or(0),
        segments: segments
            .into_iter()
            .map(|segment| {
                segment
                    .into_iter()
                    .map(|(x_mm, y_mm)| FloorPoint { x_mm, y_mm })
                    .collect()
            })
            .collect(),
    })
}

fn storage(error: DbErr) -> AppError {
    AppError::Storage(error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::LocalDataStore;

    fn robot(id: &str) -> RobotId {
        RobotId::parse(id).expect("id")
    }

    fn run(mission_id: &str, started_at: u64, points: i32) -> Run {
        Run {
            mission_id: mission_id.to_owned(),
            kind: RunKind::Mapping,
            map_id: Some("home".to_owned()),
            started_at,
            segments: vec![
                (0..points)
                    .map(|x_mm| FloorPoint { x_mm, y_mm: -x_mm })
                    .collect(),
                vec![FloorPoint { x_mm: 9, y_mm: 9 }],
            ],
        }
    }

    async fn store() -> SqliteFloorStore {
        LocalDataStore::open_in_memory().await.expect("open").floors
    }

    #[tokio::test]
    async fn a_growing_run_stays_one_run() {
        let store = store().await;
        let id = robot("A1");
        store.save_run(&id, &run("m1", 5, 3)).await.expect("first");
        store.save_run(&id, &run("m1", 5, 8)).await.expect("second");
        store.save_run(&id, &run("m2", 9, 1)).await.expect("other");
        let runs = store.runs(&id).await.expect("runs");
        assert_eq!(runs, vec![run("m2", 9, 1), run("m1", 5, 8)]);
    }

    #[tokio::test]
    async fn old_runs_are_dropped() {
        let store = store().await;
        let id = robot("A1");
        for index in 0..RUNS_KEPT + 5 {
            store
                .save_run(&id, &run(&format!("m{index}"), index, 1))
                .await
                .expect("save");
        }
        let runs = store.runs(&id).await.expect("runs");
        assert_eq!(runs.len() as u64, RUNS_KEPT);
        assert_eq!(runs[0].mission_id, format!("m{}", RUNS_KEPT + 4));
    }

    #[tokio::test]
    async fn rooms_are_updated_in_place_and_forgotten_with_the_robot() {
        let store = store().await;
        let (first, second) = (robot("A1"), robot("B2"));
        let mut room = RoomTarget {
            id: "5".to_owned(),
            name: "Room 5".to_owned(),
            kind: "rid".to_owned(),
            map_id: "home".to_owned(),
            map_version: Some("v1".to_owned()),
        };
        store
            .save_rooms(&first, &[room.clone()])
            .await
            .expect("save");
        store
            .save_rooms(&second, &[room.clone()])
            .await
            .expect("save");
        room.name = "Kitchen".to_owned();
        let refused = RoomTarget {
            map_version: None,
            ..room.clone()
        };
        store.save_rooms(&first, &[refused]).await.expect("save");
        assert_eq!(store.rooms(&first).await.expect("rooms"), vec![room]);

        store.forget(&first).await.expect("forget");
        assert!(store.rooms(&first).await.expect("rooms").is_empty());
        assert_eq!(store.rooms(&second).await.expect("rooms").len(), 1);
    }

    #[tokio::test]
    async fn an_older_database_gains_the_map_version() {
        let store = store().await;
        for sql in [
            "DROP TABLE rooms",
            "CREATE TABLE rooms (robot_id TEXT NOT NULL, map_id TEXT NOT NULL, room_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, PRIMARY KEY (robot_id, map_id, room_id))",
            "INSERT INTO rooms VALUES ('A1', 'home', '5', 'Kitchen', 'rid')",
        ] {
            store.connection.execute_unprepared(sql).await.expect("sql");
        }
        for _ in 0..2 {
            SqliteFloorStore::migrate(&store.connection)
                .await
                .expect("migrate");
        }
        let rooms = store.rooms(&robot("A1")).await.expect("rooms");
        assert_eq!(rooms[0].name, "Kitchen");
        assert_eq!(rooms[0].map_version, None);
    }
}
