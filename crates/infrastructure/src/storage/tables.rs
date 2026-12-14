//! The tables of versions before documents. They are only read, once.

use std::path::Path;

use open_home_documents::Change;
use open_robot_app::AppError;
use open_robot_domain::RobotId;
use sqlx::sqlite::{SqliteConnectOptions, SqlitePool, SqliteRow};
use sqlx::{AssertSqlSafe, Row};

use super::floors::{StoredLayout, StoredRoom, StoredRun, layout_key, room_key, run_key};
use super::robots::{StoredPassword, StoredRobot};
use super::{CREDENTIALS, LAYOUTS, ROBOTS, ROOMS, RUNS, put, storage};

type Take = fn(&SqliteRow) -> Result<Change, AppError>;

/// Reads everything there is. A table or a column that the file does not have yet is empty.
pub async fn read(path: &Path) -> Result<Vec<Change>, AppError> {
    let options = SqliteConnectOptions::new().filename(path);
    let pool = SqlitePool::connect_with(options).await.map_err(storage)?;
    let tables: [(&str, Take); 5] = [
        ("robots", robot),
        ("credentials", password),
        ("runs", run),
        ("rooms", room),
        ("layouts", layout),
    ];
    let mut changes = Vec::new();
    for (table, take) in tables {
        let is_there = sqlx::query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
            .bind(table)
            .fetch_optional(&pool)
            .await
            .map_err(storage)?
            .is_some();
        if is_there {
            let rows = sqlx::query(AssertSqlSafe(format!("SELECT * FROM {table}")))
                .fetch_all(&pool)
                .await
                .map_err(storage)?;
            for row in &rows {
                changes.push(take(row)?);
            }
        }
    }
    pool.close().await;
    Ok(changes)
}

fn text(row: &SqliteRow, column: &str) -> Result<String, AppError> {
    row.try_get(column).map_err(storage)
}

fn robot_id(row: &SqliteRow) -> Result<RobotId, AppError> {
    Ok(RobotId::parse(&text(row, "robot_id")?)?)
}

fn robot(row: &SqliteRow) -> Result<Change, AppError> {
    let stored = StoredRobot {
        id: text(row, "id")?,
        name: row.try_get("name").map_err(storage)?,
        model: row.try_get("model").map_err(storage)?,
        address: text(row, "address")?.parse().map_err(storage)?,
    };
    put(ROBOTS, stored.id.clone(), &stored)
}

fn password(row: &SqliteRow) -> Result<Change, AppError> {
    let stored = StoredPassword {
        password: text(row, "password")?,
    };
    put(CREDENTIALS, text(row, "robot_id")?, &stored)
}

fn run(row: &SqliteRow) -> Result<Change, AppError> {
    let started_at: i64 = row.try_get("started_at").map_err(storage)?;
    let room: Option<i64> = row.try_get("room").unwrap_or_default();
    let stored = StoredRun {
        mission_id: text(row, "mission_id")?,
        is_mapping: text(row, "kind")? == "mapping",
        map_id: row.try_get("map_id").map_err(storage)?,
        started_at: u64::try_from(started_at).unwrap_or_default(),
        room: room.and_then(|room| u16::try_from(room).ok()),
        segments: serde_json::from_str(&text(row, "segments")?).map_err(storage)?,
    };
    put(RUNS, run_key(&robot_id(row)?, &stored.mission_id), &stored)
}

fn room(row: &SqliteRow) -> Result<Change, AppError> {
    let stored = StoredRoom {
        id: text(row, "room_id")?,
        name: text(row, "name")?,
        kind: text(row, "kind")?,
        map_id: text(row, "map_id")?,
        map_version: row.try_get("map_version").unwrap_or_default(),
    };
    put(ROOMS, room_key(&robot_id(row)?, &stored), &stored)
}

fn layout(row: &SqliteRow) -> Result<Change, AppError> {
    let stored: StoredLayout = serde_json::from_str(&text(row, "contents")?).map_err(storage)?;
    let map_id = text(row, "map_id")?;
    put(LAYOUTS, layout_key(&robot_id(row)?, Some(&map_id)), &stored)
}

#[cfg(test)]
pub(super) async fn write(path: &Path, statements: &[&'static str]) {
    let options = SqliteConnectOptions::new()
        .filename(path)
        .create_if_missing(true);
    let pool = SqlitePool::connect_with(options).await.expect("connect");
    for statement in statements {
        sqlx::query(*statement)
            .execute(&pool)
            .await
            .expect("statement");
    }
    pool.close().await;
}
