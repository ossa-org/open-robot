use async_trait::async_trait;
use open_robot_app::{AppError, FloorStorePort, RoomTarget};
use open_robot_domain::{FloorPoint, Layout, RobotId, RoomName, RoomNumber, Run, RunKind};
use sea_orm::sea_query::OnConflict;
use sea_orm::{
    ActiveValue::Set, ColumnTrait, ConnectionTrait, DatabaseConnection, DbErr, EntityTrait,
    QueryFilter, QueryOrder, QuerySelect, Schema, Statement,
};
use serde::{Deserialize, Serialize};

use super::floor_entities::{layout, room, run};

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
            schema.create_table_from_entity(layout::Entity),
        ] {
            table.if_not_exists();
            connection.execute(&table).await.map_err(storage)?;
        }
        add_column(connection, "rooms", "map_version", "TEXT").await?;
        add_column(connection, "runs", "room", "INTEGER").await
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
            room: Set(run.room.map(i32::from)),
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

    async fn save_layout(
        &self,
        robot_id: &RobotId,
        map_id: Option<&str>,
        layout: &Layout,
    ) -> Result<(), AppError> {
        let contents = serde_json::to_string(&StoredLayout::from(layout))
            .map_err(|error| AppError::Storage(error.to_string()))?;
        layout::Entity::insert(layout::ActiveModel {
            robot_id: Set(robot_id.as_str().to_owned()),
            map_id: Set(map_id.unwrap_or_default().to_owned()),
            contents: Set(contents),
        })
        .on_conflict(
            OnConflict::columns([layout::Column::RobotId, layout::Column::MapId])
                .update_column(layout::Column::Contents)
                .to_owned(),
        )
        .exec_without_returning(&self.connection)
        .await
        .map_err(storage)?;
        Ok(())
    }

    async fn layout(&self, robot_id: &RobotId, map_id: Option<&str>) -> Result<Layout, AppError> {
        let key = (
            robot_id.as_str().to_owned(),
            map_id.unwrap_or_default().to_owned(),
        );
        let Some(found) = layout::Entity::find_by_id(key)
            .one(&self.connection)
            .await
            .map_err(storage)?
        else {
            return Ok(Layout::default());
        };
        serde_json::from_str::<StoredLayout>(&found.contents)
            .map(Layout::from)
            .map_err(|error| AppError::Storage(error.to_string()))
    }

    async fn forget(&self, robot_id: &RobotId) -> Result<(), AppError> {
        run::Entity::delete_many()
            .filter(run::Column::RobotId.eq(robot_id.as_str()))
            .exec(&self.connection)
            .await
            .map_err(storage)?;
        layout::Entity::delete_many()
            .filter(layout::Column::RobotId.eq(robot_id.as_str()))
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

/// A layout as it is written to the database.
#[derive(Debug, Serialize, Deserialize)]
struct StoredLayout {
    names: Vec<(i32, i32, String)>,
    dividers: Vec<[(i32, i32); 2]>,
    joins: Vec<[(i32, i32); 2]>,
    #[serde(default)]
    walls: Vec<[(i32, i32); 2]>,
    #[serde(default)]
    gone: Vec<[(i32, i32); 2]>,
    #[serde(default)]
    numbers: Vec<(i32, i32, u16)>,
}

impl From<&Layout> for StoredLayout {
    fn from(layout: &Layout) -> Self {
        let pairs = |lines: &[[FloorPoint; 2]]| {
            lines
                .iter()
                .map(|line| line.map(|point| (point.x_mm, point.y_mm)))
                .collect()
        };
        Self {
            names: layout
                .names
                .iter()
                .map(|room| (room.place.x_mm, room.place.y_mm, room.name.clone()))
                .collect(),
            dividers: pairs(&layout.dividers),
            joins: pairs(&layout.joins),
            walls: pairs(&layout.walls),
            gone: pairs(&layout.gone),
            numbers: layout
                .numbers
                .iter()
                .map(|room| (room.place.x_mm, room.place.y_mm, room.number))
                .collect(),
        }
    }
}

impl From<StoredLayout> for Layout {
    fn from(stored: StoredLayout) -> Self {
        let lines = |pairs: Vec<[(i32, i32); 2]>| {
            pairs
                .into_iter()
                .map(|pair| pair.map(|(x_mm, y_mm)| FloorPoint { x_mm, y_mm }))
                .collect()
        };
        Self {
            names: stored
                .names
                .into_iter()
                .map(|(x_mm, y_mm, name)| RoomName {
                    place: FloorPoint { x_mm, y_mm },
                    name,
                })
                .collect(),
            dividers: lines(stored.dividers),
            joins: lines(stored.joins),
            walls: lines(stored.walls),
            gone: lines(stored.gone),
            numbers: stored
                .numbers
                .into_iter()
                .map(|(x_mm, y_mm, number)| RoomNumber {
                    place: FloorPoint { x_mm, y_mm },
                    number,
                })
                .collect(),
        }
    }
}

/// Databases made before rooms carried a map version lack the column.
/// Databases of earlier versions lack the columns that were added since.
async fn add_column(
    connection: &DatabaseConnection,
    table: &str,
    column: &str,
    kind: &str,
) -> Result<(), AppError> {
    let backend = connection.get_database_backend();
    let columns = connection
        .query_all_raw(Statement::from_string(
            backend,
            format!("SELECT name FROM pragma_table_info('{table}')"),
        ))
        .await
        .map_err(storage)?;
    let present = columns
        .iter()
        .filter_map(|row| row.try_get::<String>("", "name").ok())
        .any(|name| name == column);
    if !present {
        connection
            .execute_raw(Statement::from_string(
                backend,
                format!("ALTER TABLE {table} ADD COLUMN {column} {kind}"),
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
        room: model.room.and_then(|room| u16::try_from(room).ok()),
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
            room: Some(7),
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
    async fn a_layout_is_replaced_and_forgotten_with_the_robot() {
        let store = store().await;
        let id = robot("A1");
        let point = |x_mm, y_mm| FloorPoint { x_mm, y_mm };
        let mut layout = Layout {
            names: vec![RoomName {
                place: point(1, -2),
                name: "Kuchnia".to_owned(),
            }],
            dividers: vec![[point(0, 0), point(900, 0)]],
            joins: vec![[point(5, 5), point(7, 7)]],
            walls: vec![[point(0, 10), point(0, 900)]],
            gone: vec![[point(3, 10), point(3, 800)]],
            numbers: vec![RoomNumber {
                place: point(4, 5),
                number: 7,
            }],
        };
        store.save_layout(&id, None, &layout).await.expect("first");
        layout.joins.clear();
        store.save_layout(&id, None, &layout).await.expect("again");
        assert_eq!(store.layout(&id, None).await.expect("layout"), layout);
        let other = store.layout(&id, Some("home")).await.expect("other map");
        assert_eq!(other, Layout::default());

        let before_walls = r#"{"names":[],"dividers":[],"joins":[]}"#;
        let stored: StoredLayout = serde_json::from_str(before_walls).expect("older layout");
        assert_eq!(Layout::from(stored), Layout::default());

        store.forget(&id).await.expect("forget");
        let gone = store.layout(&id, None).await.expect("forgotten");
        assert_eq!(gone, Layout::default());
    }

    #[tokio::test]
    async fn an_older_database_gains_the_new_columns() {
        let store = store().await;
        for sql in [
            "DROP TABLE rooms",
            "CREATE TABLE rooms (robot_id TEXT NOT NULL, map_id TEXT NOT NULL, room_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, PRIMARY KEY (robot_id, map_id, room_id))",
            "INSERT INTO rooms VALUES ('A1', 'home', '5', 'Kitchen', 'rid')",
            "DROP TABLE runs",
            "CREATE TABLE runs (robot_id TEXT NOT NULL, mission_id TEXT NOT NULL, kind TEXT NOT NULL, map_id TEXT, started_at INTEGER NOT NULL, segments TEXT NOT NULL, PRIMARY KEY (robot_id, mission_id))",
            "INSERT INTO runs VALUES ('A1', 'm1', 'clean', 'home', 1, '[[[1,2]]]')",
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
        let runs = store.runs(&robot("A1")).await.expect("runs");
        assert_eq!((runs[0].room, runs[0].point_count()), (None, 1));
    }
}
