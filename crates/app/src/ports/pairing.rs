use std::net::Ipv4Addr;

use async_trait::async_trait;
use open_roomba_domain::RobotPassword;

use crate::AppError;

#[async_trait]
pub trait PairingPort: Send + Sync {
    async fn retrieve_password(&self, address: Ipv4Addr) -> Result<RobotPassword, AppError>;
}
