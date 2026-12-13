use async_trait::async_trait;
use open_roomba_domain::{RobotId, RobotPassword};

use crate::AppError;

#[async_trait]
pub trait CredentialStorePort: Send + Sync {
    async fn store(&self, robot_id: &RobotId, password: &RobotPassword) -> Result<(), AppError>;
    async fn load(&self, robot_id: &RobotId) -> Result<Option<RobotPassword>, AppError>;
    async fn delete(&self, robot_id: &RobotId) -> Result<(), AppError>;
}
