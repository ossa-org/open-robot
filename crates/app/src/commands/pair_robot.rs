use std::net::Ipv4Addr;
use std::str::FromStr;

use open_roomba_domain::{Robot, RobotId};

use crate::dto::PairedRobotView;
use crate::error::AppError;
use crate::services::AppServices;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PairRobotCommand {
    pub robot_id: String,
    pub address: String,
    pub name: Option<String>,
    pub model: Option<String>,
}

#[derive(Debug, Clone)]
pub struct PairRobot {
    services: AppServices,
}

impl PairRobot {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(&self, command: PairRobotCommand) -> Result<PairedRobotView, AppError> {
        let robot_id = RobotId::parse(&command.robot_id)?;
        let address = Ipv4Addr::from_str(&command.address)
            .map_err(|error| AppError::Pairing(format!("invalid robot address: {error}")))?;
        self.services.gateway.disconnect(&robot_id).await?;
        let password = self.services.pairing.retrieve_password(address).await?;
        let existing = self.services.robots.get(&robot_id).await?;
        let robot = Robot {
            id: robot_id.clone(),
            name: command
                .name
                .or_else(|| existing.as_ref().and_then(|robot| robot.name.clone())),
            model: command
                .model
                .or_else(|| existing.as_ref().and_then(|robot| robot.model.clone())),
            address,
        };

        self.services
            .credentials
            .store(&robot_id, &password)
            .await?;
        self.services.robots.upsert(&robot).await?;

        Ok(PairedRobotView::from(&robot))
    }
}
