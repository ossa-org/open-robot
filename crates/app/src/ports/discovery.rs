use async_trait::async_trait;
use open_roomba_domain::{DiscoveredRobot, LocalNetwork};

use crate::AppError;

#[async_trait]
pub trait RobotDiscoveryPort: Send + Sync {
    async fn discover(&self, networks: &[LocalNetwork]) -> Result<Vec<DiscoveredRobot>, AppError>;
}
