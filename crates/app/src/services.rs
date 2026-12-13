use std::sync::Arc;

use crate::ports::{
    CredentialStorePort, FloorStorePort, LocalNetworkPort, PairingPort, RobotDiscoveryPort,
    RobotGatewayPort, RobotRepositoryPort,
};

#[derive(Clone)]
pub struct AppServices {
    pub networks: Arc<dyn LocalNetworkPort>,
    pub discovery: Arc<dyn RobotDiscoveryPort>,
    pub pairing: Arc<dyn PairingPort>,
    pub robots: Arc<dyn RobotRepositoryPort>,
    pub credentials: Arc<dyn CredentialStorePort>,
    pub floors: Arc<dyn FloorStorePort>,
    pub gateway: Arc<dyn RobotGatewayPort>,
}

impl std::fmt::Debug for AppServices {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("AppServices")
            .finish_non_exhaustive()
    }
}
