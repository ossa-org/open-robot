use std::net::Ipv4Addr;

use async_trait::async_trait;
use open_robot_domain::{DiscoveredRobot, LocalNetwork};

use crate::AppError;

#[async_trait]
pub trait RobotDiscoveryPort: Send + Sync {
    async fn discover(&self, networks: &[LocalNetwork]) -> Result<Vec<DiscoveredRobot>, AppError>;
    /// Asks one address whether a robot is there. This also works where a shout does not reach.
    async fn probe(&self, address: Ipv4Addr) -> Result<Option<DiscoveredRobot>, AppError>;
}
