use std::cmp::Reverse;

use async_trait::async_trait;
use open_robot_app::{AppError, FloorStorePort, RoomTarget};
use open_robot_domain::{
    FloorPoint, Layout, RobotId, RoomLabel, RoomName, RoomNumber, Run, RunKind,
};
use serde::{Deserialize, Serialize};

use super::{LAYOUTS, ROOMS, RUNS, RobotStore, delete, failed, owned, put, read};

const RUNS_KEPT: usize = 60;

type Point = (i32, i32);
type Line = [Point; 2];

fn pair(point: FloorPoint) -> Point {
    (point.x_mm, point.y_mm)
}

fn place((x_mm, y_mm): Point) -> FloorPoint {
    FloorPoint { x_mm, y_mm }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct StoredRun {
    pub mission_id: String,
    pub is_mapping: bool,
    pub map_id: Option<String>,
    pub started_at: u64,
    pub room: Option<u16>,
    pub segments: Vec<Vec<Point>>,
}

impl From<&Run> for StoredRun {
    fn from(run: &Run) -> Self {
        Self {
            mission_id: run.mission_id.clone(),
            is_mapping: run.kind == RunKind::Mapping,
            map_id: run.map_id.clone(),
            started_at: run.started_at,
            room: run.room,
            segments: run
                .segments
                .iter()
                .map(|segment| segment.iter().copied().map(pair).collect())
                .collect(),
        }
    }
}

impl From<StoredRun> for Run {
    fn from(stored: StoredRun) -> Self {
        Self {
            mission_id: stored.mission_id,
            kind: if stored.is_mapping {
                RunKind::Mapping
            } else {
                RunKind::Clean
            },
            map_id: stored.map_id,
            started_at: stored.started_at,
            room: stored.room,
            segments: stored
                .segments
                .into_iter()
                .map(|segment| segment.into_iter().map(place).collect())
                .collect(),
        }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct StoredRoom {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub map_id: String,
    pub map_version: Option<String>,
}

impl From<StoredRoom> for RoomTarget {
    fn from(stored: StoredRoom) -> Self {
        Self {
            id: stored.id,
            name: stored.name,
            kind: stored.kind,
            map_id: stored.map_id,
            map_version: stored.map_version,
        }
    }
}

/// What a person told about the rooms of one map.
#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
pub(super) struct StoredLayout {
    names: Vec<(i32, i32, String)>,
    dividers: Vec<Line>,
    joins: Vec<Line>,
    walls: Vec<Line>,
    gone: Vec<Line>,
    numbers: Vec<(i32, i32, u16)>,
    labels: Vec<(u16, String)>,
}

impl From<&Layout> for StoredLayout {
    fn from(layout: &Layout) -> Self {
        let pairs = |lines: &[[FloorPoint; 2]]| lines.iter().map(|line| line.map(pair)).collect();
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
            labels: layout
                .labels
                .iter()
                .map(|label| (label.number, label.name.clone()))
                .collect(),
        }
    }
}

impl From<StoredLayout> for Layout {
    fn from(stored: StoredLayout) -> Self {
        let lines = |lines: Vec<Line>| lines.into_iter().map(|line| line.map(place)).collect();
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
            labels: stored
                .labels
                .into_iter()
                .map(|(number, name)| RoomLabel { number, name })
                .collect(),
        }
    }
}

pub(super) fn run_key(robot_id: &RobotId, mission_id: &str) -> String {
    format!("{}{mission_id}", owned(robot_id))
}

pub(super) fn room_key(robot_id: &RobotId, room: &StoredRoom) -> String {
    format!("{}{}:{}", owned(robot_id), room.map_id, room.id)
}

pub(super) fn layout_key(robot_id: &RobotId, map_id: Option<&str>) -> String {
    format!("{}{}", owned(robot_id), map_id.unwrap_or_default())
}

impl RobotStore {
    /// Newest first.
    async fn stored_runs(&self, robot_id: &RobotId) -> Result<Vec<StoredRun>, AppError> {
        let documents = self.documents.list(RUNS, &owned(robot_id)).await;
        let mut runs = documents
            .map_err(failed)?
            .into_iter()
            .map(|document| read::<StoredRun>(document.value))
            .collect::<Result<Vec<_>, _>>()?;
        runs.sort_by_key(|run| Reverse(run.started_at));
        Ok(runs)
    }
}

#[async_trait]
impl FloorStorePort for RobotStore {
    async fn save_run(&self, robot_id: &RobotId, run: &Run) -> Result<(), AppError> {
        let key = run_key(robot_id, &run.mission_id);
        let known = self.documents.get(RUNS, &key).await.map_err(failed)?;
        let mut changes = Vec::new();
        let mut stored = StoredRun::from(run);
        if let Some(known) = known {
            let known: StoredRun = read(known)?;
            stored.is_mapping = known.is_mapping;
            stored.started_at = known.started_at;
            stored.room = known.room;
        } else {
            let older = self.stored_runs(robot_id).await?;
            let surplus = older.iter().skip(RUNS_KEPT - 1);
            changes.extend(surplus.map(|old| delete(RUNS, run_key(robot_id, &old.mission_id))));
        }
        changes.push(put(RUNS, key, &stored)?);
        self.documents.apply(changes).await.map_err(failed)
    }

    async fn runs(&self, robot_id: &RobotId) -> Result<Vec<Run>, AppError> {
        let runs = self.stored_runs(robot_id).await?;
        Ok(runs.into_iter().map(Run::from).collect())
    }

    async fn save_rooms(&self, robot_id: &RobotId, rooms: &[RoomTarget]) -> Result<(), AppError> {
        let known = self.rooms(robot_id).await?;
        let mut changes = Vec::with_capacity(rooms.len());
        for room in rooms {
            let kept = known
                .iter()
                .find(|old| old.id == room.id && old.map_id == room.map_id)
                .and_then(|old| old.map_version.clone());
            let stored = StoredRoom {
                id: room.id.clone(),
                name: room.name.clone(),
                kind: room.kind.clone(),
                map_id: room.map_id.clone(),
                map_version: room.map_version.clone().or(kept),
            };
            changes.push(put(ROOMS, room_key(robot_id, &stored), &stored)?);
        }
        self.documents.apply(changes).await.map_err(failed)
    }

    async fn rooms(&self, robot_id: &RobotId) -> Result<Vec<RoomTarget>, AppError> {
        self.documents
            .list(ROOMS, &owned(robot_id))
            .await
            .map_err(failed)?
            .into_iter()
            .map(|document| read::<StoredRoom>(document.value).map(RoomTarget::from))
            .collect()
    }

    async fn save_layout(
        &self,
        robot_id: &RobotId,
        map_id: Option<&str>,
        layout: &Layout,
    ) -> Result<(), AppError> {
        let key = layout_key(robot_id, map_id);
        let change = put(LAYOUTS, key, &StoredLayout::from(layout))?;
        self.documents.apply(vec![change]).await.map_err(failed)
    }

    async fn layout(&self, robot_id: &RobotId, map_id: Option<&str>) -> Result<Layout, AppError> {
        let found = self
            .documents
            .get(LAYOUTS, &layout_key(robot_id, map_id))
            .await
            .map_err(failed)?;
        found.map_or_else(
            || Ok(Layout::default()),
            |value| read::<StoredLayout>(value).map(Layout::from),
        )
    }

    async fn forget(&self, robot_id: &RobotId) -> Result<(), AppError> {
        let mut changes = Vec::new();
        for collection in [RUNS, ROOMS, LAYOUTS] {
            let documents = self.documents.list(collection, &owned(robot_id)).await;
            let documents = documents.map_err(failed)?.into_iter();
            changes.extend(documents.map(|document| delete(collection, document.key)));
        }
        self.documents.apply(changes).await.map_err(failed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::in_memory;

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

    #[tokio::test]
    async fn a_growing_run_stays_one_run() {
        let store = in_memory();
        let id = robot("A1");
        store.save_run(&id, &run("m1", 5, 3)).await.expect("first");
        let later = Run {
            kind: RunKind::Clean,
            room: None,
            ..run("m1", 6, 8)
        };
        store.save_run(&id, &later).await.expect("second");
        store.save_run(&id, &run("m2", 9, 1)).await.expect("other");
        let runs = store.runs(&id).await.expect("runs");
        assert_eq!(runs, vec![run("m2", 9, 1), run("m1", 5, 8)]);
    }

    #[tokio::test]
    async fn old_runs_are_dropped() {
        let store = in_memory();
        let id = robot("A1");
        for index in 0..RUNS_KEPT as u64 + 5 {
            store
                .save_run(&id, &run(&format!("m{index}"), index, 1))
                .await
                .expect("save");
        }
        let runs = store.runs(&id).await.expect("runs");
        assert_eq!(runs.len(), RUNS_KEPT);
        assert_eq!(runs[0].mission_id, format!("m{}", RUNS_KEPT + 4));
    }

    #[tokio::test]
    async fn rooms_are_updated_in_place_and_forgotten_with_the_robot() {
        let store = in_memory();
        let (first, second) = (robot("A1"), robot("A12"));
        let mut room = RoomTarget {
            id: "5".to_owned(),
            name: "Room 5".to_owned(),
            kind: "rid".to_owned(),
            map_id: "home".to_owned(),
            map_version: Some("v1".to_owned()),
        };
        for id in [&first, &second] {
            store.save_rooms(id, &[room.clone()]).await.expect("save");
        }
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
        let store = in_memory();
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
            labels: vec![RoomLabel {
                number: 7,
                name: "Kitchen".to_owned(),
            }],
        };
        store.save_layout(&id, None, &layout).await.expect("first");
        layout.joins.clear();
        store.save_layout(&id, None, &layout).await.expect("again");
        assert_eq!(store.layout(&id, None).await.expect("layout"), layout);
        let other = store.layout(&id, Some("home")).await.expect("other map");
        assert_eq!(other, Layout::default());

        store.forget(&id).await.expect("forget");
        let gone = store.layout(&id, None).await.expect("forgotten");
        assert_eq!(gone, Layout::default());
    }
}
