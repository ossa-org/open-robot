use serde::{Deserialize, Serialize};

use crate::error::AppError;
use crate::services::AppServices;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExportedRobot {
    pub id: String,
    pub name: Option<String>,
    pub model: Option<String>,
    pub address: String,
    pub password: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RobotBackup {
    pub version: u32,
    pub robots: Vec<ExportedRobot>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ExportRobotsQuery;

#[derive(Debug, Clone)]
pub struct ExportRobots {
    services: AppServices,
}

impl ExportRobots {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(&self, _query: ExportRobotsQuery) -> Result<RobotBackup, AppError> {
        let robots = self.services.robots.list().await?;
        let mut exported = Vec::with_capacity(robots.len());
        for robot in robots {
            let password = self
                .services
                .credentials
                .load(&robot.id)
                .await?
                .map(|value| value.expose().to_owned());
            exported.push(ExportedRobot {
                id: robot.id.as_str().to_owned(),
                name: robot.name,
                model: robot.model,
                address: robot.address.to_string(),
                password,
            });
        }
        Ok(RobotBackup {
            version: 1,
            robots: exported,
        })
    }
}
