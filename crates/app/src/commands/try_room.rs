use std::time::Duration;

use open_robot_domain::{RobotCommand, RobotId};
use tokio::time::{Instant, sleep};

use crate::error::AppError;
use crate::ports::{CommandOutcome, CommandRequest, LinkState, RoomTarget};
use crate::services::AppServices;

const MAP_REFUSED: u16 = 224;
const POLL: Duration = Duration::from_millis(250);
const SETTLES_FOR: Duration = Duration::from_secs(3);
const DRIVES_FOR: Duration = Duration::from_secs(8);
const ANSWERS_WITHIN: Duration = Duration::from_secs(20);
const PATIENCE: Duration = Duration::from_secs(40);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TryRoomCommand {
    pub robot_id: RobotId,
    pub room: RoomTarget,
    pub versions: Vec<Option<String>>,
}

/// What a robot did with the number of a room.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TryOutcome {
    SetOff(Option<String>),
    Refused,
    Silent,
}

/// Sends a robot to a room that may not exist, or by a version of its map it may not take.
///
/// A robot takes every such start and refuses it about nine seconds later, out loud. So each
/// version is asked once, and the next one only after the robot has answered.
#[derive(Debug, Clone)]
pub struct TryRoom {
    services: AppServices,
}

impl TryRoom {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(&self, command: TryRoomCommand) -> Result<TryOutcome, AppError> {
        let TryRoomCommand {
            robot_id,
            room,
            versions,
        } = command;
        for version in versions {
            let snapshot = self.services.gateway.snapshot(&robot_id).await;
            if snapshot.link != LinkState::Online {
                return Err(AppError::RobotNotConnected(robot_id.as_str().to_owned()));
            }
            let request = CommandRequest {
                command: RobotCommand::Start,
                room: Some(RoomTarget {
                    map_version: version.clone(),
                    ..room.clone()
                }),
            };
            if self.services.gateway.send(&robot_id, request).await? == CommandOutcome::Ignored {
                return Ok(TryOutcome::Silent);
            }
            match self.watch(&robot_id, snapshot.mission_id).await {
                Answer::Drives => return Ok(TryOutcome::SetOff(version)),
                Answer::Nothing => return Ok(TryOutcome::Silent),
                Answer::Refuses => sleep(SETTLES_FOR).await,
            }
            if self.services.surveys.get(&robot_id).is_none() {
                break;
            }
        }
        Ok(TryOutcome::Refused)
    }

    /// A robot keeps showing its last refusal while it thinks about the next start. It has only
    /// answered once the refused start was counted as a mission.
    async fn watch(&self, robot_id: &RobotId, mission: Option<String>) -> Answer {
        let sent = Instant::now();
        let mut driving_since = None;
        while sent.elapsed() < PATIENCE {
            sleep(POLL).await;
            let snapshot = self.services.gateway.snapshot(robot_id).await;
            let Some(status) = snapshot.status else {
                continue;
            };
            if status.phase.is_driving() {
                let since = *driving_since.get_or_insert_with(Instant::now);
                if since.elapsed() >= DRIVES_FOR {
                    return Answer::Drives;
                }
                continue;
            }
            driving_since = None;
            let is_refused = status
                .fault
                .is_some_and(|fault| fault.code() == MAP_REFUSED);
            let is_answered = snapshot.mission_id != mission || sent.elapsed() >= ANSWERS_WITHIN;
            if is_refused && is_answered {
                return Answer::Refuses;
            }
        }
        Answer::Nothing
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Answer {
    Drives,
    Refuses,
    Nothing,
}
