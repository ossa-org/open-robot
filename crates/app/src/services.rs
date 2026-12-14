use std::sync::Arc;

use crate::ports::{
    BackupPort, CredentialStorePort, FloorStorePort, LocalNetworkPort, PairingPort,
    RobotDiscoveryPort, RobotGatewayPort, RobotRepositoryPort,
};
use crate::surveys::Surveys;

#[derive(Clone)]
pub struct AppServices {
    pub networks: Arc<dyn LocalNetworkPort>,
    pub discovery: Arc<dyn RobotDiscoveryPort>,
    pub pairing: Arc<dyn PairingPort>,
    pub robots: Arc<dyn RobotRepositoryPort>,
    pub credentials: Arc<dyn CredentialStorePort>,
    pub floors: Arc<dyn FloorStorePort>,
    pub backups: Arc<dyn BackupPort>,
    pub gateway: Arc<dyn RobotGatewayPort>,
    pub surveys: Arc<Surveys>,
}

impl std::fmt::Debug for AppServices {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("AppServices")
            .finish_non_exhaustive()
    }
}
