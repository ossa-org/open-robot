use crate::dto::parse_robot_id;
use crate::error::AppError;
use crate::services::AppServices;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ForgetRobotCommand {
    pub robot_id: String,
}

#[derive(Debug, Clone)]
pub struct ForgetRobot {
    services: AppServices,
}

impl ForgetRobot {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(&self, command: ForgetRobotCommand) -> Result<(), AppError> {
        let robot_id = parse_robot_id(&command.robot_id)?;
        self.services.gateway.disconnect(&robot_id).await?;
        self.services.floors.forget(&robot_id).await?;
        self.services.credentials.delete(&robot_id).await?;
        self.services.robots.remove(&robot_id).await
    }
}
