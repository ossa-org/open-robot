use open_roomba_domain::RobotId;

use crate::dto::PairedRobotView;
use crate::error::AppError;
use crate::services::AppServices;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenameRobotCommand {
    pub robot_id: String,
    pub name: String,
}

#[derive(Debug, Clone)]
pub struct RenameRobot {
    services: AppServices,
}

impl RenameRobot {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(&self, command: RenameRobotCommand) -> Result<PairedRobotView, AppError> {
        let robot_id = RobotId::parse(&command.robot_id)?;
        let name = command.name.trim();
        if name.is_empty() || name.len() > 64 {
            return Err(AppError::InvalidRobotName);
        }

        let mut robot = self
            .services
            .robots
            .get(&robot_id)
            .await?
            .ok_or_else(|| AppError::RobotNotPaired(robot_id.as_str().to_owned()))?;
        robot.name = Some(name.to_owned());
        self.services.robots.upsert(&robot).await?;
        Ok(PairedRobotView::from(&robot))
    }
}
