use open_home_plugin::protocol::{Caller, Failure, FailureCode, Level};
use open_robot_api::Request;

/// The right a request takes, on one robot or on all of them. `None` is open to everybody who can
/// see the view.
fn needed(request: &Request) -> Option<(Option<&str>, Level)> {
    let (robot, level) = match request {
        Request::ListRobots | Request::ReportProblem { .. } => return None,
        Request::DiscoverRobots { .. } => (None, Level::Manage),
        Request::PairRobot { robot_id, .. }
        | Request::RenameRobot { robot_id, .. }
        | Request::ForgetRobot { robot_id }
        | Request::GetDiagnostics { robot_id }
        | Request::GetTraffic { robot_id, .. } => (Some(robot_id), Level::Manage),
        Request::ControlRobot { robot_id, .. }
        | Request::RecognizeRooms { robot_id, .. }
        | Request::ChangeSetting { robot_id, .. }
        | Request::SaveLayout { robot_id, .. } => (Some(robot_id), Level::Control),
        Request::ConnectRobot { robot_id }
        | Request::GetDashboard { robot_id }
        | Request::GetRuns { robot_id }
        | Request::GetLayout { robot_id, .. } => (Some(robot_id), Level::View),
    };
    Some((robot.map(String::as_str), level))
}

/// Refuses a request that this person may not make.
pub fn check(caller: &Caller, request: &Request) -> Result<(), Failure> {
    let is_allowed = match needed(request) {
        None => true,
        Some((None, level)) => caller.may_all(level),
        Some((Some(robot), level)) => caller.may(robot, level),
    };
    if is_allowed {
        Ok(())
    } else {
        Err(Failure::new(
            FailureCode::Refused,
            "you may not do this with this robot",
        ))
    }
}

/// The highest level a person has on a robot.
pub fn level(caller: &Caller, robot: &str) -> Option<Level> {
    [Level::Manage, Level::Control, Level::View]
        .into_iter()
        .find(|level| caller.may(robot, *level))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn may(caller: &Caller, command: &str) -> bool {
        let input = json!({
            "robotId": "A1", "address": "192.168.1.2", "name": "Dusty", "command": "start",
            "setting": "childLock", "value": "on", "after": 0, "rooms": [], "thorough": false,
            "layout": { "names": [], "dividers": [], "joins": [], "walls": [], "gone": [], "numbers": [] }
        });
        let request = json!({ "command": command, "input": input });
        let request = serde_json::from_value(request).expect("request");
        check(caller, &request).is_ok()
    }

    fn caller(thing: &str, level: Level) -> Caller {
        Caller {
            person: "Ala".to_owned(),
            all: None,
            things: [(thing.to_owned(), level)].into(),
        }
    }

    #[test]
    fn each_level_opens_a_little_more() {
        let view = ["connect_robot", "get_dashboard", "get_runs", "get_layout"];
        let control = [
            "control_robot",
            "recognize_rooms",
            "change_setting",
            "save_layout",
        ];
        let manage = [
            "pair_robot",
            "rename_robot",
            "forget_robot",
            "get_diagnostics",
            "get_traffic",
        ];
        for (level, opened) in [(Level::View, 1), (Level::Control, 2), (Level::Manage, 3)] {
            let person = caller("A1", level);
            for (at, commands) in [&view[..], &control[..], &manage[..]].iter().enumerate() {
                for command in *commands {
                    assert_eq!(may(&person, command), at < opened, "{level:?} {command}");
                    assert!(!may(&caller("B2", Level::Manage), command), "{command}");
                }
            }
            assert!(!may(&person, "discover_robots"));
        }
    }
}
