use std::time::Duration;

use open_robot_app::{LinkState, LinkTrouble, RobotSnapshot, RoomTarget};
use open_robot_domain::{Capabilities, FloorPose, MissionPhase, Position, PositionSource, Run};
use tokio::time::Instant;

use super::protocol::{MapRef, PositionReply, RobotEvent};
use super::shadow::Shadow;

const POINT_SPACING_MM: i64 = 40;
const JUMP_MM: i64 = 1_500;
const MAX_RUN_POINTS: usize = 20_000;
const SILENT_REQUESTS: u32 = 10;

/// One robot as last reported. Events go in, snapshots come out.
#[derive(Debug, Default)]
pub struct Twin {
    pub link: LinkState,
    pub trouble: Option<LinkTrouble>,
    shadow: Shadow,
    position: Position,
    source: PositionSource,
    unanswered: u32,
    answered: bool,
    placed: bool,
    lost_since: Option<Instant>,
    current_map: Option<MapRef>,
    run: Option<Run>,
    broken: bool,
    older_maps: Vec<MapRef>,
    refused: Vec<(String, String)>,
}

impl Twin {
    pub fn apply(&mut self, event: RobotEvent, now: Instant, epoch_secs: u64) {
        match event {
            RobotEvent::Reported(reported) => {
                self.shadow.merge(&reported);
                if reported.pointer("/pose/point").is_some()
                    && let Some(pose) = self.shadow.pose()
                {
                    self.source = PositionSource::Shadow;
                    self.place(Some(pose), now, epoch_secs);
                }
            }
            RobotEvent::Position(PositionReply { map, pose, .. }) => {
                self.note_position_answer();
                self.source = PositionSource::Request;
                if map.is_some() {
                    self.current_map = map;
                }
                let pose = pose.filter(|_| !self.is_on_another_floor());
                self.place(pose, now, epoch_secs);
            }
            RobotEvent::Other => {}
        }
        if !self.phase().is_driving() {
            self.lost_since = None;
        }
    }

    pub fn shadow(&self) -> &Shadow {
        &self.shadow
    }

    pub fn position(&self) -> Position {
        self.position
    }

    pub fn phase(&self) -> MissionPhase {
        self.shadow.status().phase
    }

    /// Only robots that keep maps answer position requests, and some of those never do.
    /// One that has answered before is asked on, because it can fall silent for a minute.
    pub fn wants_position_requests(&self) -> bool {
        self.shadow.keeps_maps()
            && self.source != PositionSource::Shadow
            && (self.answered || self.unanswered < SILENT_REQUESTS)
    }

    pub fn note_position_request(&mut self) {
        self.unanswered += 1;
        if self.position_stalled() {
            self.broken = true;
        }
    }

    pub fn note_position_answer(&mut self) {
        self.unanswered = 0;
        self.answered = true;
    }

    /// The robot has stopped answering for now.
    pub fn position_stalled(&self) -> bool {
        self.unanswered >= SILENT_REQUESTS
    }

    /// Keeps what was learned about the robot and drops what belongs to one session.
    pub fn begin_session(&mut self) {
        self.unanswered = 0;
        self.position = Position::Unavailable;
        self.lost_since = None;
        self.broken = true;
    }

    /// The map and version to send a room start with.
    ///
    /// The version the robot last took a room command with comes first. The listed one
    /// can be a draft the robot refuses. One it has refused for this room in this session is used
    /// only when there is no other.
    pub fn map_for(&mut self, room: &RoomTarget) -> Option<MapRef> {
        if let Some(version) = self.shadow.refused_version(&room.map_id)
            && let Some(id) = self.shadow.last_room()
        {
            let refused = (id, version);
            if !self.refused.contains(&refused) {
                self.refused.push(refused);
            }
        }
        let mut versions = self.versions_of(&room.map_id);
        if let Some(version) = room.map_version.clone().filter(|text| !text.is_empty()) {
            versions.insert(0, version);
        }
        versions
            .iter()
            .find(|version| {
                !self
                    .refused
                    .contains(&(room.id.clone(), (*version).clone()))
            })
            .or_else(|| versions.first())
            .map(|version| MapRef {
                id: room.map_id.clone(),
                version: version.clone(),
            })
    }

    /// Versions of a map, the likeliest first: the listed one, those of the schedule, then those
    /// listed in earlier sessions, the newest first.
    fn versions_of(&self, map_id: &str) -> Vec<String> {
        let listed = self.shadow.maps().into_iter();
        let scheduled = self
            .shadow
            .scheduled_rooms()
            .into_iter()
            .map(|room| MapRef {
                id: room.map_id,
                version: room.map_version.unwrap_or_default(),
            });
        let mut versions = Vec::new();
        for map in listed
            .chain(scheduled)
            .chain(self.older_maps.iter().rev().cloned())
        {
            if map.id == map_id && !map.version.is_empty() && !versions.contains(&map.version) {
                versions.push(map.version);
            }
        }
        versions
    }

    /// Versions of its maps the robot listed in earlier sessions, the oldest first.
    pub fn remember_maps(&mut self, maps: Vec<MapRef>) {
        self.older_maps = maps;
    }

    pub fn snapshot(&self, now: Instant) -> RobotSnapshot {
        RobotSnapshot {
            link: self.link,
            trouble: self.trouble,
            status: self.shadow.has_mission().then(|| self.shadow.status()),
            capabilities: Capabilities {
                position: self.source,
                keeps_maps: self.shadow.keeps_maps(),
            },
            position: self.position,
            lost_for_secs: self
                .lost_since
                .filter(|_| self.placed || !self.shadow.mops())
                .filter(|_| !self.shadow.draws_map())
                .map(|since| now.saturating_duration_since(since))
                .as_ref()
                .map(Duration::as_secs),
            run: self.run.clone(),
            map_versions: self
                .floor_id()
                .map(|map_id| self.versions_of(&map_id))
                .unwrap_or_default(),
            map_id: self.floor_id(),
            mission_id: self.shadow.mission_id(),
            scheduled_rooms: self.shadow.scheduled_rooms(),
            rooms: self.shadow.rooms(),
            not_ready: self.shadow.not_ready(),
            supplies: self.shadow.supplies(),
            settings: self.shadow.settings(),
        }
    }

    fn place(&mut self, pose: Option<FloorPose>, now: Instant, epoch_secs: u64) {
        match pose {
            Some(pose) => {
                self.position = Position::Known(pose);
                self.placed = true;
                self.lost_since = None;
                if self.phase().is_driving() {
                    self.record(pose, epoch_secs);
                }
            }
            None => {
                self.position = Position::Lost;
                self.broken = true;
                self.lost_since.get_or_insert(now);
            }
        }
    }

    fn record(&mut self, pose: FloorPose, epoch_secs: u64) {
        let Some(mission_id) = self.shadow.mission_id() else {
            return;
        };
        if self
            .run
            .as_ref()
            .is_none_or(|run| run.mission_id != mission_id)
        {
            self.run = Some(Run {
                mission_id,
                kind: self.shadow.run_kind(),
                map_id: None,
                started_at: epoch_secs,
                room: self.shadow.only_room(),
                segments: Vec::new(),
            });
            self.broken = true;
        }
        let map_id = self.floor_id();
        let was_called_back = self.shadow.was_called_back();
        let Some(run) = self.run.as_mut() else {
            return;
        };
        if was_called_back {
            run.room = None;
        }
        if map_id.is_some() && map_id != run.map_id {
            run.map_id = map_id;
            run.segments.clear();
            self.broken = true;
        }
        if run.point_count() >= MAX_RUN_POINTS {
            return;
        }
        let point = pose.point();
        let distance = run
            .segments
            .last()
            .and_then(|segment| segment.last())
            .map(|last| last.distance_squared(point));
        if self.broken || distance.is_none_or(|squared| squared > JUMP_MM * JUMP_MM) {
            run.segments.push(vec![point]);
            self.broken = false;
        } else if distance.is_some_and(|squared| squared >= POINT_SPACING_MM * POINT_SPACING_MM)
            && let Some(segment) = run.segments.last_mut()
        {
            segment.push(point);
        }
    }

    /// The map whose origin the drawn floor uses.
    ///
    /// Now and then a robot places itself on a draft without a version, and on its base it
    /// may always do so. A draft has an origin of its own, so it only counts when the robot
    /// drives and has not found itself on a saved map during this mission.
    fn floor_id(&self) -> Option<String> {
        let current = self.current_map.as_ref();
        if let Some(map) = current.filter(|map| !map.version.is_empty()) {
            return Some(map.id.clone());
        }
        let driving = self.phase().is_driving();
        let mission = self.shadow.mission_id();
        let drawn = self
            .run
            .as_ref()
            .filter(|run| !driving || Some(&run.mission_id) == mission.as_ref())
            .and_then(|run| run.map_id.clone());
        let draft = current.map(|map| map.id.clone());
        let saved = self.shadow.maps();
        let only = (saved.len() == 1).then(|| saved[0].id.clone());
        if driving {
            drawn.or(draft).or(only)
        } else {
            drawn.or(only).or(draft)
        }
    }

    fn is_on_another_floor(&self) -> bool {
        self.current_map
            .as_ref()
            .is_some_and(|map| map.version.is_empty() && self.floor_id().as_ref() != Some(&map.id))
    }
}

#[cfg(test)]
mod tests {
    use open_robot_domain::RunKind;
    use serde_json::{Value, json};

    use super::*;

    struct Scene {
        twin: Twin,
        now: Instant,
    }

    impl Scene {
        fn new(reported: Value) -> Self {
            let mut scene = Self {
                twin: Twin::default(),
                now: Instant::now(),
            };
            scene.report(reported);
            scene
        }

        fn report(&mut self, reported: Value) {
            self.twin
                .apply(RobotEvent::Reported(reported), self.now, 100);
        }

        fn at(&mut self, x_mm: i32, y_mm: i32) {
            self.answer(
                Some(FloorPose {
                    x_mm,
                    y_mm,
                    heading_mrad: 0,
                }),
                "home",
                "v1",
            );
        }

        fn answer(&mut self, pose: Option<FloorPose>, map: &str, version: &str) {
            self.now += Duration::from_secs(1);
            let map = Some(MapRef {
                id: map.to_owned(),
                version: version.to_owned(),
            });
            self.twin.apply(
                RobotEvent::Position(PositionReply {
                    request: None,
                    map,
                    pose,
                }),
                self.now,
                100,
            );
        }

        fn segments(&self) -> Vec<usize> {
            let run = self.twin.snapshot(self.now).run;
            run.map(|run| run.segments.iter().map(Vec::len).collect())
                .unwrap_or_default()
        }
    }

    fn driving(cycle: &str, mission: &str) -> Value {
        json!({
            "pmaps": [{ "home": "v1" }],
            "cleanMissionStatus": { "phase": "run", "cycle": cycle, "missionId": mission },
        })
    }

    #[test]
    fn status_is_unknown_until_the_robot_reports_its_mission() {
        let scene = Scene::new(json!({ "batPct": 80 }));
        assert_eq!(scene.twin.snapshot(scene.now).status, None);
    }

    #[test]
    fn standing_still_adds_no_points() {
        let mut scene = Scene::new(driving("clean", "m1"));
        for x in [0, 10, 20, 50, 100] {
            scene.at(x, 0);
        }
        assert_eq!(scene.segments(), [3]);
    }

    #[test]
    fn a_lost_position_or_a_jump_breaks_the_line() {
        let mut scene = Scene::new(driving("clean", "m1"));
        scene.at(0, 0);
        scene.at(100, 0);
        scene.answer(None, "home", "v1");
        scene.at(200, 0);
        scene.at(5_000, 0);
        assert_eq!(scene.segments(), [2, 1, 1]);
    }

    #[test]
    fn a_new_mission_starts_a_new_run() {
        let mut scene = Scene::new(driving("clean", "m1"));
        scene.at(0, 0);
        scene.report(driving("train", "m2"));
        scene.at(100, 0);
        let run = scene.twin.snapshot(scene.now).run.expect("run");
        assert_eq!(
            (run.mission_id.as_str(), run.kind),
            ("m2", RunKind::Mapping)
        );
        assert_eq!(run.point_count(), 1);
    }

    #[test]
    fn a_run_knows_the_only_room_it_was_sent_to() {
        let start = |regions: Value| {
            let mut scene = Scene::new(driving("clean", "m1"));
            scene.report(json!({
                "lastCommand": { "command": "start", "pmap_id": "home", "regions": regions },
            }));
            scene.at(0, 0);
            scene.report(json!({ "lastCommand": { "command": "pause", "regions": null } }));
            scene.at(100, 0);
            scene.twin.snapshot(scene.now).run.expect("run").room
        };
        assert_eq!(start(json!([{ "region_id": "5", "type": "rid" }])), Some(5));
        assert_eq!(start(json!([{ "region_id": "5", "type": "zid" }])), None);
        assert_eq!(
            start(json!([{ "region_id": "5" }, { "region_id": "7" }])),
            None
        );
        assert_eq!(start(Value::Null), None);
    }

    #[test]
    fn a_run_that_was_called_back_does_not_stand_for_the_room() {
        let mut scene = Scene::new(driving("clean", "m1"));
        scene.report(json!({
            "lastCommand": {
                "command": "start",
                "pmap_id": "home",
                "regions": [{ "region_id": "5", "type": "rid" }],
            },
        }));
        scene.at(0, 0);
        scene.report(json!({ "lastCommand": { "command": "dock", "regions": null } }));
        scene.at(100, 0);
        assert_eq!(scene.twin.snapshot(scene.now).run.expect("run").room, None);
    }

    #[test]
    fn a_docked_robot_records_nothing() {
        let mut scene = Scene::new(json!({
            "pmaps": [{ "home": "v1" }],
            "cleanMissionStatus": { "phase": "charge", "cycle": "none", "missionId": "m1" },
        }));
        scene.at(0, 0);
        assert!(scene.segments().is_empty());
        scene.answer(None, "home", "v1");
        assert_eq!(scene.twin.snapshot(scene.now).lost_for_secs, None);
    }

    #[test]
    fn counts_how_long_a_driving_robot_has_been_lost() {
        let mut scene = Scene::new(driving("clean", "m1"));
        for _ in 0..60 {
            scene.answer(None, "home", "v1");
        }
        let snapshot = scene.twin.snapshot(scene.now);
        assert_eq!(snapshot.position, Position::Lost);
        assert_eq!(snapshot.lost_for_secs, Some(59));
        scene.at(0, 0);
        assert_eq!(scene.twin.snapshot(scene.now).lost_for_secs, None);
    }

    #[test]
    fn a_robot_drawing_a_map_is_never_called_lost_not_even_on_its_way_home() {
        let mut scene = Scene::new(driving("train", "m1"));
        scene.report(json!({ "cleanMissionStatus": { "phase": "hmMidMsn" } }));
        for _ in 0..60 {
            scene.answer(None, "draft", "");
        }
        assert_eq!(scene.twin.phase(), MissionPhase::Returning);
        assert_eq!(scene.twin.snapshot(scene.now).lost_for_secs, None);
    }

    fn pose(x_mm: i32) -> Option<FloorPose> {
        Some(FloorPose {
            x_mm,
            y_mm: 0,
            heading_mrad: 0,
        })
    }

    #[test]
    fn a_draft_in_the_middle_of_a_run_leaves_a_gap() {
        let mut scene = Scene::new(driving("train", "m1"));
        scene.at(0, 0);
        scene.at(100, 0);
        scene.answer(pose(200), "draft", "");
        let snapshot = scene.twin.snapshot(scene.now);
        assert_eq!(snapshot.position, Position::Lost);
        assert_eq!(snapshot.map_id.as_deref(), Some("home"));
        scene.at(300, 0);
        assert_eq!(scene.segments(), [2, 1]);
    }

    #[test]
    fn a_robot_on_its_base_keeps_the_floor_it_drove_on() {
        let mut scene = Scene::new(json!({
            "pmaps": [{ "home": "v1" }],
            "cleanMissionStatus": { "phase": "charge", "cycle": "none" },
        }));
        scene.answer(pose(0), "draft", "");
        let snapshot = scene.twin.snapshot(scene.now);
        assert_eq!(snapshot.map_id.as_deref(), Some("home"));
    }

    #[test]
    fn a_first_map_is_drawn_until_the_robot_finds_itself_on_a_saved_one() {
        let mut scene = Scene::new(driving("train", "m1"));
        scene.answer(pose(0), "draft", "");
        scene.answer(pose(100), "draft", "");
        assert_eq!(scene.segments(), [2]);
        scene.at(5_000, 0);
        assert_eq!(scene.segments(), [1]);
    }

    #[test]
    fn several_maps_without_a_hint_leave_the_floor_open() {
        let mut scene = Scene::new(json!({ "pmaps": [{ "home": "v1" }, { "attic": "v7" }] }));
        assert_eq!(scene.twin.floor_id(), None);
        scene.answer(None, "attic", "v6");
        assert_eq!(scene.twin.floor_id().as_deref(), Some("attic"));
    }

    #[test]
    fn a_robot_without_maps_is_never_asked_for_a_position() {
        let scene = Scene::new(json!({ "cleanMissionStatus": { "phase": "run" } }));
        assert!(!scene.twin.wants_position_requests());
    }

    #[test]
    fn a_silent_robot_stops_being_asked() {
        let mut scene = Scene::new(driving("clean", "m1"));
        for _ in 0..SILENT_REQUESTS {
            assert!(scene.twin.wants_position_requests());
            scene.twin.note_position_request();
        }
        assert!(!scene.twin.wants_position_requests());
        assert!(scene.segments().is_empty());
        scene.twin.begin_session();
        assert!(scene.twin.wants_position_requests());
    }

    #[test]
    fn a_robot_that_pushes_its_pose_is_drawn_without_asking() {
        let mut scene = Scene::new(json!({
            "cleanMissionStatus": { "phase": "run", "cycle": "clean", "nMssn": 4 },
        }));
        scene.report(json!({ "pose": { "theta": 0, "point": { "x": 100, "y": 0 } } }));
        scene.report(json!({ "pose": { "theta": 0, "point": { "x": 300, "y": 0 } } }));
        assert_eq!(scene.segments(), [2]);
        assert!(!scene.twin.wants_position_requests());
    }

    #[test]
    fn a_robot_that_has_answered_is_asked_on_through_a_silent_spell() {
        let mut scene = Scene::new(driving("clean", "m1"));
        scene.at(0, 0);
        scene.at(100, 0);
        for _ in 0..SILENT_REQUESTS * 3 {
            scene.twin.note_position_request();
        }
        assert!(scene.twin.position_stalled());
        assert!(scene.twin.wants_position_requests());
        scene.at(300, 0);
        assert!(!scene.twin.position_stalled());
        assert_eq!(scene.segments(), [2, 1], "the gap is not drawn over");
    }

    #[test]
    fn a_mop_that_never_knew_its_place_is_not_called_lost() {
        let mut scene = Scene::new(driving("clean", "m1"));
        scene.report(json!({ "detectedPad": "reusableWet" }));
        for _ in 0..60 {
            scene.answer(None, "home", "v1");
        }
        assert_eq!(scene.twin.snapshot(scene.now).lost_for_secs, None);
        scene.at(0, 0);
        for _ in 0..60 {
            scene.answer(None, "home", "v1");
        }
        assert!(scene.twin.snapshot(scene.now).lost_for_secs.is_some());
    }

    #[test]
    fn a_room_start_uses_the_version_the_robot_took_before() {
        let room = |version: Option<&str>| RoomTarget {
            id: "5".to_owned(),
            name: "Kitchen".to_owned(),
            kind: "rid".to_owned(),
            map_id: "home".to_owned(),
            map_version: version.map(str::to_owned),
        };
        let version =
            |scene: &mut Scene, room: RoomTarget| scene.twin.map_for(&room).map(|map| map.version);
        let mut scene = Scene::new(json!({ "pmaps": [{ "home": "draft" }] }));
        assert_eq!(version(&mut scene, room(Some("v1"))).as_deref(), Some("v1"));
        assert_eq!(version(&mut scene, room(None)).as_deref(), Some("draft"));

        scene.report(json!({
            "lastCommand": { "command": "start", "pmap_id": "home", "user_pmapv_id": "v1",
                "regions": [{ "region_id": "5", "type": "rid" }] },
            "cleanMissionStatus": { "phase": "charge", "cycle": "none", "error": 224 },
        }));
        assert_eq!(
            version(&mut scene, room(Some("v1"))).as_deref(),
            Some("draft")
        );
        assert!(scene.twin.snapshot(scene.now).rooms.is_empty());

        scene.twin.remember_maps(
            ["v0", "v1"]
                .map(|version| MapRef {
                    id: "home".to_owned(),
                    version: version.to_owned(),
                })
                .to_vec(),
        );
        scene.report(json!({ "lastCommand": { "user_pmapv_id": "draft" } }));
        assert_eq!(version(&mut scene, room(None)).as_deref(), Some("v0"));
    }
}
