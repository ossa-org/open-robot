use async_trait::async_trait;
use open_roomba_domain::LocalNetwork;

use crate::AppError;

#[async_trait]
pub trait LocalNetworkPort: Send + Sync {
    async fn list_ipv4_networks(&self) -> Result<Vec<LocalNetwork>, AppError>;
}
