use open_robot_app::{ReportedField, RoomTarget, Setting, SupplyNote};
use open_robot_domain::{
    BatteryLevel, BinStatus, Diagnostics, Fault, FloorPose, MissionPhase, RobotStatus, RunKind,
};
use serde_json::{Value, json};

use super::protocol::MapRef;
use super::settings;

const MAP_REFUSED: u16 = 224;

/// The robot's reported state, kept whole. Fields the app does not understand stay in.
#[derive(Debug, Clone, Default)]
pub struct Shadow {
    root: Value,
}

impl Shadow {
    pub fn merge(&mut self, reported: &Value) {
        deep_merge(&mut self.root, reported);
    }

    /// The mission state has arrived, so the phase is known rather than assumed.
    pub fn has_mission(&self) -> bool {
        self.root.get("cleanMissionStatus").is_some()
    }

    pub fn fields(&self) -> Vec<ReportedField> {
        let mut fields = Vec::new();
        flatten_value("", &self.root, &mut fields);
        fields.sort_by(|left, right| left.0.cmp(&right.0));
        fields
            .into_iter()
            .map(|(path, value)| ReportedField { path, value })
            .collect()
    }

    pub fn status(&self) -> RobotStatus {
        let flag = |pointer| self.root.pointer(pointer).and_then(Value::as_bool);
        RobotStatus {
            phase: self.phase(),
            battery: self
                .root
                .get("batPct")
                .and_then(Value::as_u64)
                .and_then(|percent| BatteryLevel::from_percent(percent.min(100) as u8).ok()),
            bin: self.root.get("bin").map(|_| BinStatus {
                present: flag("/bin/present").unwrap_or(true),
                full: flag("/bin/full").unwrap_or(false),
            }),
            fault: Fault::from_code(self.mission_number("error")),
            diagnostics: Diagnostics {
                software_version: self.text("/softwareVer"),
                model_sku: self.text("/sku"),
            },
        }
    }

    fn phase(&self) -> MissionPhase {
        let phase = self.text("/cleanMissionStatus/phase").unwrap_or_default();
        let cycle = self.text("/cleanMissionStatus/cycle").unwrap_or_default();
        let on_mission = !matches!(cycle.as_str(), "" | "none" | "dock");
        match phase.as_str() {
            "charge" | "recharge" if on_mission => MissionPhase::Recharging,
            "charge" | "recharge" | "chargingerror" => MissionPhase::Docked,
            "run" | "new" | "resume" | "spot" if cycle == "train" => MissionPhase::Training,
            "run" | "new" | "resume" | "spot" | "refill" => MissionPhase::Cleaning,
            "train" => MissionPhase::Training,
            "hmMidMsn" | "hmPostMsn" | "hmUsrDock" | "dock" | "dockend" => MissionPhase::Returning,
            "stop" | "pause" if on_mission => MissionPhase::Paused,
            "pause" => MissionPhase::Paused,
            "stop" | "cancelled" => MissionPhase::Stopped,
            "stuck" => MissionPhase::Stuck,
            "evac" => MissionPhase::Emptying,
            "finished" | "completed" => MissionPhase::Completed,
            "none" | "" => MissionPhase::Idle,
            other => MissionPhase::Unrecognized(other.to_owned()),
        }
    }

    pub fn run_kind(&self) -> RunKind {
        if self.phase() == MissionPhase::Training {
            RunKind::Mapping
        } else {
            RunKind::Clean
        }
    }

    /// Names the current mission. Older firmware only counts missions.
    pub fn mission_id(&self) -> Option<String> {
        let mission = self.root.get("cleanMissionStatus")?;
        mission
            .get("missionId")
            .and_then(json_text)
            .or_else(|| mission.get("nMssn").and_then(json_text))
    }

    pub fn not_ready(&self) -> u16 {
        self.mission_number("notReady")
    }

    /// The last command the robot took, with the time that was sent along with it.
    pub fn last_command(&self) -> Option<(&str, u64)> {
        let command = self.root.get("lastCommand")?;
        Some((
            command.get("command")?.as_str()?,
            command.get("time")?.as_u64()?,
        ))
    }

    pub fn keeps_maps(&self) -> bool {
        self.root.get("pmaps").is_some_and(Value::is_array)
    }

    pub fn maps(&self) -> Vec<MapRef> {
        self.root
            .get("pmaps")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(map_entry)
            .collect()
    }

    /// Rooms of the last command. The next command without rooms erases them. The rooms of a
    /// command the robot refused may not exist, so they are left out.
    pub fn rooms(&self) -> Vec<RoomTarget> {
        let is_refused = self
            .text("/lastCommand/pmap_id")
            .is_some_and(|map_id| self.refused_version(&map_id).is_some());
        self.root
            .get("lastCommand")
            .filter(|_| !is_refused)
            .map(rooms_of)
            .unwrap_or_default()
    }

    /// Rooms the schedule on the robot names, each once. The robot keeps it without the cloud, so
    /// it is the one list of real room numbers it gives away.
    pub fn scheduled_rooms(&self) -> Vec<RoomTarget> {
        let mut rooms: Vec<RoomTarget> = Vec::new();
        let commands = ["cleanSchedule2", "cleanSchedule"]
            .into_iter()
            .filter_map(|key| self.root.get(key)?.as_array())
            .flatten()
            .filter_map(scheduled_command);
        for room in commands.flat_map(|command| rooms_of(&command)) {
            let is_known = rooms
                .iter()
                .any(|known| known.id == room.id && known.map_id == room.map_id);
            if !is_known {
                rooms.push(room);
            }
        }
        rooms
    }

    /// The number of the room the robot was started for, when it was just one.
    pub fn only_room(&self) -> Option<u16> {
        let command = self.root.get("lastCommand")?;
        let rooms = rooms_of(command);
        let [room] = rooms.as_slice() else {
            return None;
        };
        let is_start = command.get("command").and_then(Value::as_str) == Some("start");
        (is_start && room.kind == "rid")
            .then(|| room.id.parse().ok())
            .flatten()
    }

    /// Whether the robot was sent home or stopped before it finished by itself.
    pub fn was_called_back(&self) -> bool {
        self.root
            .get("lastCommand")
            .and_then(|last| last.get("command"))
            .and_then(Value::as_str)
            .is_some_and(|command| matches!(command, "dock" | "stop"))
    }

    /// The room the last command was for.
    pub fn last_room(&self) -> Option<String> {
        self.root
            .pointer("/lastCommand/regions/0/region_id")
            .and_then(json_text)
    }

    /// The version of this map the robot just refused to clean by.
    ///
    /// It takes such a start, writes it into `lastCommand`, and then reports error 224.
    pub fn refused_version(&self, map_id: &str) -> Option<String> {
        let same_map = self.text("/lastCommand/pmap_id").as_deref() == Some(map_id);
        (same_map && self.mission_number("error") == MAP_REFUSED)
            .then(|| self.text("/lastCommand/user_pmapv_id"))
            .flatten()
    }

    /// A robot with a mop. Some of these answer position requests without ever knowing.
    pub fn mops(&self) -> bool {
        ["detectedPad", "mopReady", "tankPresent"]
            .iter()
            .any(|key| self.root.get(key).is_some_and(|value| !value.is_null()))
    }

    /// The 900 series pushes its position: millimetres and degrees in the dock frame.
    pub fn pose(&self) -> Option<FloorPose> {
        let number = |pointer| self.root.pointer(pointer).and_then(Value::as_f64);
        Some(FloorPose {
            x_mm: number("/pose/point/x")?.round() as i32,
            y_mm: number("/pose/point/y")?.round() as i32,
            heading_mrad: (number("/pose/theta")?.to_radians() * 1000.0).round() as i32,
        })
    }

    /// The fields worth a line in the session log when they change.
    pub fn mission_view(&self) -> Value {
        let field = |key: &str| self.root.get(key).cloned().unwrap_or(Value::Null);
        json!({
            "cleanMissionStatus": field("cleanMissionStatus"),
            "lastCommand": field("lastCommand"),
            "pmaps": field("pmaps"),
            "bin": field("bin"),
            "sku": field("sku"),
            "softwareVer": field("softwareVer"),
        })
    }

    /// Fields that explain a state but change too often to be logged for their own sake.
    pub fn surroundings(&self) -> Value {
        let mut found = serde_json::Map::new();
        for key in ["batPct", "signal", "dock", "mssnNavStats", "detectedPad"] {
            if let Some(value) = self.root.get(key) {
                found.insert(key.to_owned(), value.clone());
            }
        }
        Value::Object(found)
    }

    pub fn supplies(&self) -> Vec<SupplyNote> {
        let mut notes = Vec::new();
        if let Some(dock) = self.root.get("dock").and_then(Value::as_object) {
            if (dock_ident(dock.get("fwVer")) || dock_ident(dock.get("pn")))
                && let Some(state) = dock.get("state").and_then(Value::as_u64)
            {
                notes.push(note("bag", bag_label(state)));
            }
            if let Some(level) = percent(dock.get("tankLvl")) {
                notes.push(note("dockTank", format!("{level}%")));
            }
        }
        let mop_ready = self.root.get("mopReady");
        let tank_present = mop_ready
            .and_then(|value| value.get("tankPresent"))
            .and_then(Value::as_bool)
            .or_else(|| self.root.get("tankPresent").and_then(Value::as_bool));
        let lid_open = mop_ready
            .and_then(|value| value.get("lidClosed"))
            .and_then(Value::as_bool)
            .map(|closed| !closed)
            .or_else(|| self.root.get("lidOpen").and_then(Value::as_bool));
        if tank_present == Some(false) {
            notes.push(note("mopTank", "missing".to_owned()));
        } else if lid_open == Some(true) {
            notes.push(note("mopTank", "lid open".to_owned()));
        } else if let Some(level) = percent(self.root.get("tankLvl")) {
            notes.push(note("mopTank", format!("{level}%")));
        }
        if let Some(label) = self
            .root
            .get("detectedPad")
            .and_then(Value::as_str)
            .and_then(pad_label)
        {
            notes.push(note("pad", label));
        }
        notes
    }

    /// The robot is drawing a new map, also on its way home at the end.
    pub fn draws_map(&self) -> bool {
        self.text("/cleanMissionStatus/cycle").as_deref() == Some("train")
    }

    pub fn settings(&self) -> Vec<Setting> {
        settings::read(&self.root)
    }

    fn text(&self, pointer: &str) -> Option<String> {
        self.root
            .pointer(pointer)
            .and_then(Value::as_str)
            .filter(|text| !text.is_empty())
            .map(str::to_owned)
    }

    fn mission_number(&self, key: &str) -> u16 {
        self.root
            .get("cleanMissionStatus")
            .and_then(|mission| mission.get(key))
            .and_then(Value::as_u64)
            .and_then(|value| u16::try_from(value).ok())
            .unwrap_or(0)
    }
}

fn note(id: &str, label: String) -> SupplyNote {
    SupplyNote {
        id: id.to_owned(),
        label,
    }
}

/// Maps come as `{"<id>": "<version>"}`.
pub(super) fn map_entry(entry: &Value) -> Option<MapRef> {
    let object = entry.as_object()?;
    let (id, version) = match object.get("pmap_id") {
        Some(id) => (
            id.as_str()?,
            object
                .get("user_pmapv_id")
                .or_else(|| object.get("pmapv_id"))?
                .as_str()?,
        ),
        None => {
            let (id, version) = object.iter().next()?;
            (id.as_str(), version.as_str()?)
        }
    };
    (!id.is_empty() && !version.is_empty()).then(|| MapRef {
        id: id.to_owned(),
        version: version.to_owned(),
    })
}

fn deep_merge(target: &mut Value, patch: &Value) {
    match (target, patch) {
        (Value::Object(destination), Value::Object(source)) => {
            for (key, value) in source {
                match destination.get_mut(key) {
                    Some(existing) => deep_merge(existing, value),
                    None => {
                        destination.insert(key.clone(), value.clone());
                    }
                }
            }
        }
        (destination, source) => {
            *destination = source.clone();
        }
    }
}

fn flatten_value(prefix: &str, value: &Value, out: &mut Vec<(String, String)>) {
    match value {
        Value::Object(map) if !map.is_empty() => {
            for (key, child) in map {
                let path = if prefix.is_empty() {
                    key.clone()
                } else {
                    format!("{prefix}.{key}")
                };
                flatten_value(&path, child, out);
            }
        }
        Value::Object(_) => {
            if !prefix.is_empty() {
                out.push((prefix.to_owned(), "{}".to_owned()));
            }
        }
        Value::Array(items) => {
            if items.is_empty() {
                if !prefix.is_empty() {
                    out.push((prefix.to_owned(), "[]".to_owned()));
                }
                return;
            }
            for (index, child) in items.iter().enumerate() {
                let path = if prefix.is_empty() {
                    format!("[{index}]")
                } else {
                    format!("{prefix}[{index}]")
                };
                flatten_value(&path, child, out);
            }
        }
        Value::Null => {
            if !prefix.is_empty() {
                out.push((prefix.to_owned(), "null".to_owned()));
            }
        }
        Value::Bool(flag) => {
            if !prefix.is_empty() {
                out.push((prefix.to_owned(), flag.to_string()));
            }
        }
        Value::Number(number) => {
            if !prefix.is_empty() {
                out.push((prefix.to_owned(), number.to_string()));
            }
        }
        Value::String(text) => {
            if !prefix.is_empty() {
                out.push((prefix.to_owned(), text.clone()));
            }
        }
    }
}

fn json_text(value: &Value) -> Option<String> {
    match value {
        Value::String(text) if !text.is_empty() => Some(text.clone()),
        Value::Number(number) => Some(number.to_string()),
        _ => None,
    }
}

fn dock_ident(value: Option<&Value>) -> bool {
    value.and_then(json_text).is_some()
}

fn percent(value: Option<&Value>) -> Option<u64> {
    let number = value?.as_u64()?;
    (number <= 100).then_some(number)
}

fn bag_label(state: u64) -> String {
    match state {
        300 | 301 => "ok".to_owned(),
        302 | 303 => "emptying".to_owned(),
        350 => "missing".to_owned(),
        351 => "clogged".to_owned(),
        352 => "unsealed".to_owned(),
        353 => "full".to_owned(),
        360 => "silent".to_owned(),
        other => other.to_string(),
    }
}

fn pad_label(value: &str) -> Option<String> {
    let label = match value {
        "reusableDry" => "dry",
        "reusableWet" => "wet",
        "dispDry" => "disposable dry",
        "dispWet" => "disposable wet",
        "invalid" => "none",
        other if !other.is_empty() => other,
        _ => return None,
    };
    Some(label.to_owned())
}

fn rooms_of(command: &Value) -> Vec<RoomTarget> {
    let Some(map_id) = command.get("pmap_id").and_then(json_text) else {
        return Vec::new();
    };
    let map_version = command.get("user_pmapv_id").and_then(json_text);
    command
        .get("regions")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|region| {
            let id = region.get("region_id").and_then(json_text)?;
            let text = |key| {
                region
                    .get(key)
                    .and_then(Value::as_str)
                    .filter(|text| !text.is_empty())
                    .map(str::to_owned)
            };
            Some(RoomTarget {
                name: text("region_name").unwrap_or_else(|| format!("Room {id}")),
                kind: text("type").unwrap_or_else(|| "rid".to_owned()),
                map_id: map_id.clone(),
                map_version: map_version.clone(),
                id,
            })
        })
        .collect()
}

/// The command of one entry of the schedule. The robot writes it as text with single quotes.
fn scheduled_command(entry: &Value) -> Option<Value> {
    if let Some(command) = entry.get("cmd").filter(|command| command.is_object()) {
        return Some(command.clone());
    }
    let text = entry.get("cmdStr")?.as_str()?;
    serde_json::from_str(text)
        .or_else(|_| serde_json::from_str(&text.replace('\'', "\"")))
        .ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shadow(reported: &str) -> Shadow {
        let mut shadow = Shadow::default();
        shadow.merge(&serde_json::from_str(reported).expect("json"));
        shadow
    }

    fn phase(phase: &str, cycle: &str) -> MissionPhase {
        shadow(&json!({ "cleanMissionStatus": { "phase": phase, "cycle": cycle } }).to_string())
            .status()
            .phase
    }

    #[test]
    fn a_paused_robot_reports_stop_and_keeps_its_cycle() {
        assert_eq!(phase("stop", "clean"), MissionPhase::Paused);
        assert_eq!(phase("stop", "train"), MissionPhase::Paused);
        assert_eq!(phase("stop", "none"), MissionPhase::Stopped);
        assert_eq!(phase("stop", "dock"), MissionPhase::Stopped);
    }

    #[test]
    fn charging_in_the_middle_of_a_mission_is_not_the_end_of_it() {
        assert_eq!(phase("charge", "clean"), MissionPhase::Recharging);
        assert_eq!(phase("charge", "none"), MissionPhase::Docked);
    }

    #[test]
    fn a_mapping_run_is_told_apart_from_a_clean() {
        assert_eq!(phase("run", "train"), MissionPhase::Training);
        assert_eq!(phase("run", "quick"), MissionPhase::Cleaning);
    }

    #[test]
    fn an_unknown_phase_is_kept_by_name() {
        assert_eq!(
            phase("somersault", "none"),
            MissionPhase::Unrecognized("somersault".to_owned())
        );
    }

    #[test]
    fn reads_battery_bin_and_fault() {
        let status = shadow(
            r#"{"batPct":77,"bin":{"present":true,"full":true},"cleanMissionStatus":{"phase":"stuck","error":1010},"sku":"i715820"}"#,
        )
        .status();
        assert_eq!(status.battery.map(BatteryLevel::percent), Some(77));
        assert_eq!(status.bin.map(|bin| bin.full), Some(true));
        assert_eq!(status.fault.map(Fault::code), Some(1010));
        assert_eq!(status.diagnostics.model_sku.as_deref(), Some("i715820"));
    }

    #[test]
    fn a_later_message_adds_to_the_earlier_ones() {
        let mut state = shadow(r#"{"batPct":50,"bin":{"present":true},"odd":{"new":[1]}}"#);
        state.merge(&json!({ "batPct": 80, "bin": { "full": true } }));
        let fields: Vec<_> = state
            .fields()
            .into_iter()
            .map(|field| format!("{}={}", field.path, field.value))
            .collect();
        assert_eq!(
            fields,
            [
                "batPct=80",
                "bin.full=true",
                "bin.present=true",
                "odd.new[0]=1"
            ]
        );
    }

    #[test]
    fn one_bad_map_entry_does_not_hide_the_others() {
        let state = shadow(r#"{"pmaps":[7,{"draft":""},{"home":"v1"},{"attic":"v2"}]}"#);
        let ids: Vec<_> = state.maps().into_iter().map(|map| map.id).collect();
        assert_eq!(ids, ["home", "attic"]);
    }

    #[test]
    fn rooms_come_with_their_map() {
        let state = shadow(
            r#"{"lastCommand":{"pmap_id":"home","regions":[{"region_id":5,"type":"rid","region_name":"Kitchen"},{"region_id":"2","type":"zid"}]}}"#,
        );
        let rooms = state.rooms();
        assert_eq!(
            (rooms[0].id.as_str(), rooms[0].name.as_str()),
            ("5", "Kitchen")
        );
        assert_eq!(
            (rooms[1].name.as_str(), rooms[1].kind.as_str()),
            ("Room 2", "zid")
        );
        assert_eq!(rooms[0].map_id, "home");
    }

    #[test]
    fn the_schedule_names_rooms_too() {
        let state = shadow(
            r#"{"cleanSchedule2":[
                {"enabled":false,"cmdStr":"{'command': 'start'}"},
                {"cmdStr":"{'command': 'start', 'pmap_id': 'home', 'regions': [{'params': {'twoPass': false}, 'region_id': '7', 'type': 'rid'}, {'region_id': '12', 'type': 'rid'}], 'user_pmapv_id': 'v1'}"},
                {"cmdStr":"{'command': 'start', 'pmap_id': 'home', 'regions': [{'region_id': '7', 'type': 'rid'}], 'user_pmapv_id': 'v1'}"},
                {"cmdStr":"not a command"}]}"#,
        );
        let rooms = state.scheduled_rooms();
        let ids: Vec<_> = rooms.iter().map(|room| room.id.as_str()).collect();
        assert_eq!(ids, ["7", "12"]);
        assert_eq!(rooms[0].map_version.as_deref(), Some("v1"));
    }

    #[test]
    fn a_mission_is_named_by_its_id_or_by_its_count() {
        let named = shadow(r#"{"cleanMissionStatus":{"missionId":"01M9","nMssn":3}}"#);
        assert_eq!(named.mission_id().as_deref(), Some("01M9"));
        let counted = shadow(r#"{"cleanMissionStatus":{"nMssn":3}}"#);
        assert_eq!(counted.mission_id().as_deref(), Some("3"));
    }

    #[test]
    fn reads_a_pushed_pose() {
        let pose = shadow(r#"{"pose":{"theta":180,"point":{"x":-16,"y":243}}}"#)
            .pose()
            .expect("pose");
        assert_eq!((pose.x_mm, pose.y_mm, pose.heading_mrad), (-16, 243, 3142));
    }

    #[test]
    fn names_a_clean_base_bag_and_skips_a_plain_dock() {
        let state =
            shadow(r#"{"dock":{"fwVer":"3.10.8","pn":"4672497","state":353,"tankLvl":40}}"#);
        assert_eq!(
            state.supplies(),
            vec![
                note("bag", "full".to_owned()),
                note("dockTank", "40%".to_owned()),
            ]
        );

        let plain = shadow(r#"{"dock":{"known":true,"fwVer":null,"pn":null,"state":300}}"#);
        assert!(plain.supplies().is_empty());
    }

    #[test]
    fn names_a_missing_mop_tank_and_pad() {
        let state = shadow(
            r#"{"mopReady":{"tankPresent":false,"lidClosed":true},"detectedPad":"invalid","tankLvl":0}"#,
        );
        assert_eq!(
            state.supplies(),
            vec![
                note("mopTank", "missing".to_owned()),
                note("pad", "none".to_owned()),
            ]
        );
    }
}
