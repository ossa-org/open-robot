use crate::dto::parse_robot_id;
use crate::error::AppError;
use crate::services::AppServices;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConnectRobotCommand {
    pub robot_id: String,
}

#[derive(Debug, Clone)]
pub struct ConnectRobot {
    services: AppServices,
}

impl ConnectRobot {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(&self, command: ConnectRobotCommand) -> Result<(), AppError> {
        let robot_id = parse_robot_id(&command.robot_id)?;
        let robot = self
            .services
            .robots
            .get(&robot_id)
            .await?
            .ok_or_else(|| AppError::RobotNotPaired(robot_id.as_str().to_owned()))?;
        let password = self
            .services
            .credentials
            .load(&robot_id)
            .await?
            .ok_or_else(|| AppError::MissingCredentials(robot_id.as_str().to_owned()))?;
        self.services.gateway.connect(&robot, &password).await
    }
}
