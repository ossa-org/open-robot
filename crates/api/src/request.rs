use open_robot_app::{
    AppServices, ArrangeRooms, ArrangeRoomsCommand, ChangeSetting, ChangeSettingCommand,
    CommandOutcome, ConnectRobot, ConnectRobotCommand, ControlRobot, ControlRobotCommand,
    DiscoverRobots, DiscoverRobotsQuery, ForgetRobot, ForgetRobotCommand, GetDashboard,
    GetDashboardQuery, GetDiagnostics, GetDiagnosticsQuery, GetFloor, GetFloorQuery, GetLayout,
    GetLayoutQuery, GetTraffic, GetTrafficQuery, ListPairedRobots, ListPairedRobotsQuery,
    PairRobot, PairRobotCommand, RecognizeRooms, RecognizeRoomsCommand, RenameRobot,
    RenameRobotCommand,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::ApiError;
use crate::dto::{
    DashboardDto, DiscoveredRobotDto, LayoutDto, PairedRobotDto, PointDto, ReportedFieldDto,
    RunDto, SurveyReportDto, TrafficDto, point,
};

const PROBLEM_CHARS: usize = 4000;

/// One request of the interface, as `{"command": "get_runs", "input": {"robotId": "…"}}`.
#[derive(Debug, Deserialize)]
#[serde(
    tag = "command",
    content = "input",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum Request {
    ListRobots,
    DiscoverRobots {
        address: Option<String>,
    },
    PairRobot {
        robot_id: String,
        address: String,
        name: Option<String>,
        model: Option<String>,
    },
    RenameRobot {
        robot_id: String,
        name: String,
    },
    ForgetRobot {
        robot_id: String,
    },
    ConnectRobot {
        robot_id: String,
    },
    ControlRobot {
        robot_id: String,
        command: String,
        region_id: Option<String>,
    },
    RecognizeRooms {
        robot_id: String,
        rooms: Vec<Vec<PointDto>>,
        thorough: bool,
    },
    ChangeSetting {
        robot_id: String,
        setting: String,
        value: String,
    },
    GetDashboard {
        robot_id: String,
    },
    GetRuns {
        robot_id: String,
    },
    GetLayout {
        robot_id: String,
        map_id: Option<String>,
    },
    SaveLayout {
        robot_id: String,
        map_id: Option<String>,
        layout: LayoutDto,
    },
    GetDiagnostics {
        robot_id: String,
    },
    GetTraffic {
        robot_id: String,
        after: u64,
    },
    ReportProblem {
        message: String,
    },
}

/// Does what a request asks for. It does not check who asks.
///
/// Steering a robot by hand ends a search for its rooms. The search itself answers once it is
/// done, which can take hours.
pub async fn answer(services: &AppServices, request: Request) -> Result<Value, ApiError> {
    let services = services.clone();
    match request {
        Request::ListRobots => {
            let found = ListPairedRobots::new(services)
                .execute(ListPairedRobotsQuery)
                .await?;
            list::<PairedRobotDto, _>(found)
        }
        Request::DiscoverRobots { address } => {
            let found = DiscoverRobots::new(services)
                .execute(DiscoverRobotsQuery { address })
                .await?;
            list::<DiscoveredRobotDto, _>(found)
        }
        Request::PairRobot {
            robot_id,
            address,
            name,
            model,
        } => {
            let command = PairRobotCommand {
                robot_id,
                address,
                name,
                model,
            };
            let robot = PairRobot::new(services).execute(command).await?;
            json(PairedRobotDto::from(robot))
        }
        Request::RenameRobot { robot_id, name } => {
            let command = RenameRobotCommand { robot_id, name };
            let robot = RenameRobot::new(services).execute(command).await?;
            json(PairedRobotDto::from(robot))
        }
        Request::ForgetRobot { robot_id } => {
            let command = ForgetRobotCommand { robot_id };
            ForgetRobot::new(services).execute(command).await?;
            Ok(Value::Null)
        }
        Request::ConnectRobot { robot_id } => {
            let command = ConnectRobotCommand { robot_id };
            ConnectRobot::new(services).execute(command).await?;
            Ok(Value::Null)
        }
        Request::ControlRobot {
            robot_id,
            command,
            region_id,
        } => {
            services.surveys.stop(&robot_id);
            let command = ControlRobotCommand {
                robot_id,
                command,
                region_id,
            };
            let outcome = ControlRobot::new(services).execute(command).await?;
            json(outcome == CommandOutcome::Accepted)
        }
        Request::RecognizeRooms {
            robot_id,
            rooms,
            thorough,
        } => {
            let command = RecognizeRoomsCommand {
                robot_id,
                rooms: rooms
                    .into_iter()
                    .map(|cells| cells.into_iter().map(point).collect())
                    .collect(),
                thorough,
            };
            let report = RecognizeRooms::new(services).execute(command).await?;
            json(SurveyReportDto::from(report))
        }
        Request::ChangeSetting {
            robot_id,
            setting,
            value,
        } => {
            let command = ChangeSettingCommand {
                robot_id,
                setting,
                value,
            };
            let outcome = ChangeSetting::new(services).execute(command).await?;
            json(outcome == CommandOutcome::Accepted)
        }
        Request::GetDashboard { robot_id } => {
            let found = GetDashboard::new(services)
                .execute(GetDashboardQuery { robot_id })
                .await?;
            json(DashboardDto::from(found))
        }
        Request::GetRuns { robot_id } => {
            let found = GetFloor::new(services)
                .execute(GetFloorQuery { robot_id })
                .await?;
            list::<RunDto, _>(found)
        }
        Request::GetLayout { robot_id, map_id } => {
            let query = GetLayoutQuery { robot_id, map_id };
            let layout = GetLayout::new(services).execute(query).await?;
            json(LayoutDto::from(layout))
        }
        Request::SaveLayout {
            robot_id,
            map_id,
            layout,
        } => {
            let command = ArrangeRoomsCommand {
                robot_id,
                map_id,
                layout: layout.into(),
            };
            ArrangeRooms::new(services).execute(command).await?;
            Ok(Value::Null)
        }
        Request::GetDiagnostics { robot_id } => {
            let found = GetDiagnostics::new(services)
                .execute(GetDiagnosticsQuery { robot_id })
                .await?;
            list::<ReportedFieldDto, _>(found)
        }
        Request::GetTraffic { robot_id, after } => {
            let found = GetTraffic::new(services)
                .execute(GetTrafficQuery { robot_id, after })
                .await?;
            list::<TrafficDto, _>(found)
        }
        Request::ReportProblem { message } => {
            let problem: String = message.chars().take(PROBLEM_CHARS).collect();
            tracing::error!(%problem, "the interface failed");
            Ok(Value::Null)
        }
    }
}

fn list<D: Serialize, T: Into<D>>(items: Vec<T>) -> Result<Value, ApiError> {
    json(items.into_iter().map(Into::into).collect::<Vec<D>>())
}

fn json(value: impl Serialize) -> Result<Value, ApiError> {
    serde_json::to_value(value).map_err(|error| ApiError {
        code: "other",
        message: error.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn requests_read_like_the_interface_writes_them() {
        for text in [
            json!({ "command": "list_robots" }),
            json!({ "command": "discover_robots", "input": {} }),
            json!({ "command": "control_robot", "input": { "robotId": "A1", "command": "start", "regionId": null } }),
            json!({ "command": "recognize_rooms", "input": { "robotId": "A1", "rooms": [[[1, 2]]], "thorough": true } }),
        ] {
            let read = serde_json::from_value::<Request>(text.clone());
            assert!(read.is_ok(), "{text}: {read:?}");
        }
        let unknown = json!({ "command": "format_disk" });
        assert!(serde_json::from_value::<Request>(unknown).is_err());
    }
}
