use std::net::Ipv4Addr;
use std::str::FromStr;

use open_roomba_domain::{Robot, RobotId, RobotPassword};

use crate::dto::PairedRobotView;
use crate::error::AppError;
use crate::queries::RobotBackup;
use crate::services::AppServices;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ImportRobotsCommand {
    pub backup: RobotBackup,
}

#[derive(Debug, Clone)]
pub struct ImportRobots {
    services: AppServices,
}

impl ImportRobots {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(
        &self,
        command: ImportRobotsCommand,
    ) -> Result<Vec<PairedRobotView>, AppError> {
        if command.backup.version != 1 {
            return Err(AppError::Storage(format!(
                "unsupported backup version {}",
                command.backup.version
            )));
        }

        let mut imported = Vec::new();
        for entry in command.backup.robots {
            let robot_id = RobotId::parse(&entry.id)?;
            let address = Ipv4Addr::from_str(&entry.address)
                .map_err(|error| AppError::Storage(format!("invalid address: {error}")))?;
            let robot = Robot {
                id: robot_id.clone(),
                name: entry.name,
                model: entry.model,
                address,
            };
            self.services.robots.upsert(&robot).await?;
            if let Some(password) = entry.password.as_deref() {
                let password = RobotPassword::parse(password)?;
                self.services
                    .credentials
                    .store(&robot_id, &password)
                    .await?;
            }
            imported.push(PairedRobotView::from(&robot));
        }
        Ok(imported)
    }
}
