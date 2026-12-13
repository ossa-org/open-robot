use std::time::Duration;

use open_roomba_domain::{RobotCommand, RobotId};
use tokio::time::{Instant, sleep};

use crate::dto::{parse_robot_command, parse_robot_id};
use crate::error::AppError;
use crate::ports::{CommandOutcome, CommandRequest, LinkState, RoomTarget};
use crate::queries::known_rooms;
use crate::services::AppServices;

const HALT_TIMEOUT: Duration = Duration::from_secs(10);
const SETTLE_TIME: Duration = Duration::from_secs(1);
const HALT_POLL: Duration = Duration::from_millis(200);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ControlRobotCommand {
    pub robot_id: String,
    pub command: String,
    pub region_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ControlRobot {
    services: AppServices,
}

impl ControlRobot {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(&self, command: ControlRobotCommand) -> Result<CommandOutcome, AppError> {
        let robot_id = parse_robot_id(&command.robot_id)?;
        let action = parse_robot_command(&command.command)?;
        let room = match command.region_id {
            Some(region_id) => Some(self.room(&robot_id, &region_id).await?),
            None => None,
        };

        if self.services.gateway.snapshot(&robot_id).await.link != LinkState::Online {
            return Err(AppError::RobotNotConnected(robot_id.as_str().to_owned()));
        }
        if action == RobotCommand::Dock {
            self.halt(&robot_id).await?;
        }
        self.services
            .gateway
            .send(
                &robot_id,
                CommandRequest {
                    command: action,
                    room,
                },
            )
            .await
    }

    async fn room(&self, robot_id: &RobotId, region_id: &str) -> Result<RoomTarget, AppError> {
        let snapshot = self.services.gateway.snapshot(robot_id).await;
        known_rooms(&self.services, robot_id, &snapshot)
            .await?
            .into_iter()
            .find(|room| room.id == region_id)
            .ok_or_else(|| AppError::UnknownRoom(region_id.to_owned()))
    }

    /// A robot that is cleaning accepts `dock` and keeps cleaning. It has to be
    /// paused first, or stopped when the pause does not take.
    async fn halt(&self, robot_id: &RobotId) -> Result<(), AppError> {
        if !self.is_working(robot_id).await {
            return Ok(());
        }
        self.services
            .gateway
            .send(
                robot_id,
                CommandRequest {
                    command: RobotCommand::Pause,
                    room: None,
                },
            )
            .await?;
        let deadline = Instant::now() + HALT_TIMEOUT;
        while self.is_working(robot_id).await && Instant::now() < deadline {
            sleep(HALT_POLL).await;
        }
        if self.is_working(robot_id).await {
            self.services
                .gateway
                .send(
                    robot_id,
                    CommandRequest {
                        command: RobotCommand::Stop,
                        room: None,
                    },
                )
                .await?;
            sleep(SETTLE_TIME).await;
        }
        Ok(())
    }

    async fn is_working(&self, robot_id: &RobotId) -> bool {
        self.services
            .gateway
            .snapshot(robot_id)
            .await
            .status
            .is_some_and(|status| status.phase.is_working())
    }
}
