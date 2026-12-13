use open_roomba_app::CommandRequest;
use open_roomba_domain::FloorPose;
use serde_json::{Value, json};

pub const COMMAND_TOPIC: &str = "cmd";
pub const SETTING_TOPIC: &str = "delta";
pub const POSITION_REQUEST_TOPIC: &str = "req";
pub const POSITION_REPLY_TOPIC: &str = "data";

/// Something a robot said.
#[derive(Debug, Clone, PartialEq)]
pub enum RobotEvent {
    Reported(Value),
    Position(PositionReply),
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PositionReply {
    pub request: Option<String>,
    pub map: Option<MapRef>,
    pub pose: Option<FloorPose>,
}

/// A map on the robot. The version is empty while the robot is still drawing it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MapRef {
    pub id: String,
    pub version: String,
}

pub fn read_event(topic: &str, payload: &[u8]) -> RobotEvent {
    let Ok(root) = serde_json::from_slice::<Value>(payload) else {
        return RobotEvent::Other;
    };
    if topic == POSITION_REPLY_TOPIC {
        return read_position(&root).map_or(RobotEvent::Other, RobotEvent::Position);
    }
    match root.pointer("/state/reported") {
        Some(reported @ Value::Object(_)) => RobotEvent::Reported(reported.clone()),
        _ => RobotEvent::Other,
    }
}

/// Two shapes are in use, sometimes by the same robot minutes apart: an object with
/// `xyt`, and the bare triple. A robot without a fix sends the object without `xyt`.
fn read_position(root: &Value) -> Option<PositionReply> {
    let entry = root.get("data")?.as_array()?.first()?;
    let coords = entry.get("coords")?.as_array()?;
    let triple = match coords.first() {
        Some(Value::Object(object)) => object.get("xyt").and_then(Value::as_array),
        _ => Some(coords),
    };
    let map = entry
        .get("pmap_id")
        .and_then(Value::as_str)
        .filter(|id| !id.is_empty())
        .map(|id| MapRef {
            id: id.to_owned(),
            version: entry
                .get("pmapv_id")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned(),
        });
    Some(PositionReply {
        request: root.get("reqId").and_then(Value::as_str).map(str::to_owned),
        map,
        pose: triple.and_then(|values| pose_from_metres(values)),
    })
}

fn pose_from_metres(values: &[Value]) -> Option<FloorPose> {
    let [x, y, theta] = values else {
        return None;
    };
    Some(FloorPose {
        x_mm: thousandths(x.as_f64()?),
        y_mm: thousandths(y.as_f64()?),
        heading_mrad: thousandths(theta.as_f64()?),
    })
}

fn thousandths(value: f64) -> i32 {
    (value * 1000.0).round() as i32
}

pub fn position_request(id: &str) -> String {
    json!({ "reqId": id, "reqType": "current", "conType": "local" }).to_string()
}

pub fn setting_payload(patch: &Value) -> String {
    json!({ "state": patch }).to_string()
}

/// Keys without a value are left out. Firmware lewis 22.52 drops a start that carries nulls.
pub fn command_payload(request: &CommandRequest, map: Option<&MapRef>, time: u64) -> Value {
    let mut body = json!({
        "command": request.command.name(),
        "time": time,
        "initiator": "localApp",
    });
    if request.command != open_roomba_domain::RobotCommand::Start {
        return body;
    }
    if let Some(map) = map {
        body["pmap_id"] = json!(map.id);
        body["user_pmapv_id"] = json!(map.version);
    }
    if let Some(room) = &request.room {
        body["ordered"] = json!(1);
        body["regions"] = json!([{ "region_id": room.id, "type": room.kind }]);
    }
    body
}

#[cfg(test)]
mod tests {
    use open_roomba_app::RoomTarget;
    use open_roomba_domain::RobotCommand;

    use super::*;

    fn position(payload: &str) -> PositionReply {
        match read_event(POSITION_REPLY_TOPIC, payload.as_bytes()) {
            RobotEvent::Position(reply) => reply,
            other => panic!("expected a position, got {other:?}"),
        }
    }

    fn start(room: Option<RoomTarget>) -> CommandRequest {
        CommandRequest {
            command: RobotCommand::Start,
            room,
        }
    }

    fn map() -> MapRef {
        MapRef {
            id: "home".to_owned(),
            version: "v1".to_owned(),
        }
    }

    #[test]
    fn reads_a_position_in_the_object_shape() {
        let reply = position(
            r#"{"ver":"1.0.0","data":[{"pmap_id":"home","pmapv_id":"v1","coords":[{"type":"current","xyt":[-3.63,3.17,1.74],"ts":1}]}]}"#,
        );
        assert_eq!(
            reply.pose,
            Some(FloorPose {
                x_mm: -3630,
                y_mm: 3170,
                heading_mrad: 1740
            })
        );
        assert_eq!(reply.map, Some(map()));
    }

    #[test]
    fn reads_a_position_in_the_bare_shape() {
        let reply = position(r#"{"ver":"1.0.0","data":[{"coords":[0.02,0.07,-1.56],"ts":1}]}"#);
        assert_eq!(reply.pose.map(|pose| pose.heading_mrad), Some(-1560));
        assert_eq!(reply.map, None);
    }

    #[test]
    fn a_robot_without_a_fix_still_names_its_map() {
        let reply = position(
            r#"{"reportType":"current","reqId":"00000001","ver":"1.0.0","data":[{"pmap_id":"new","pmapv_id":"","coords":[{"type":"unknown","ts":1797158547}]}]}"#,
        );
        assert_eq!(reply.pose, None);
        assert_eq!(reply.map.map(|map| map.version), Some(String::new()));
    }

    #[test]
    fn malformed_coordinates_are_not_a_position() {
        let reply = position(r#"{"data":[{"coords":[true,1.0,2.0]}]}"#);
        assert_eq!(reply.pose, None);
    }

    #[test]
    fn junk_and_foreign_topics_are_ignored() {
        assert_eq!(read_event("wifistat", b"not json"), RobotEvent::Other);
        assert_eq!(read_event("logs", b"[1,2]"), RobotEvent::Other);
        assert_eq!(
            read_event("x", br#"{"state":{"desired":{}}}"#),
            RobotEvent::Other
        );
        assert_eq!(read_event("data", b"{}"), RobotEvent::Other);
    }

    #[test]
    fn a_plain_start_carries_no_empty_keys() {
        let body = command_payload(&start(None), None, 10);
        assert_eq!(
            body,
            json!({ "command": "start", "time": 10, "initiator": "localApp" })
        );
    }

    #[test]
    fn a_room_start_names_the_map_and_one_region() {
        let room = RoomTarget {
            id: "5".to_owned(),
            name: "Kitchen".to_owned(),
            kind: "rid".to_owned(),
            map_id: "home".to_owned(),
            map_version: None,
        };
        let body = command_payload(&start(Some(room)), Some(&map()), 10);
        assert_eq!(body["pmap_id"], "home");
        assert_eq!(body["user_pmapv_id"], "v1");
        assert_eq!(
            body["regions"],
            json!([{ "region_id": "5", "type": "rid" }])
        );
    }

    #[test]
    fn only_a_start_carries_a_map() {
        let dock = CommandRequest {
            command: RobotCommand::Dock,
            room: None,
        };
        assert!(
            command_payload(&dock, Some(&map()), 10)
                .get("pmap_id")
                .is_none()
        );
    }
}
