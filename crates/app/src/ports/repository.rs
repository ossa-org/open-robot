use async_trait::async_trait;
use open_roomba_domain::{Robot, RobotId};

use crate::AppError;

#[async_trait]
pub trait RobotRepositoryPort: Send + Sync {
    async fn upsert(&self, robot: &Robot) -> Result<(), AppError>;
    async fn remove(&self, robot_id: &RobotId) -> Result<(), AppError>;
    async fn get(&self, robot_id: &RobotId) -> Result<Option<Robot>, AppError>;
    async fn list(&self) -> Result<Vec<Robot>, AppError>;
}
