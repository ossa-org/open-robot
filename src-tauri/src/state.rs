use std::sync::Arc;

use open_robot_app::AppServices;
use open_robot_infrastructure::{
    LocalDataStore, MqttRobotGateway, SessionLog, SystemNetworkInterfaces, TlsPasswordClient,
    UdpRobotDiscovery,
};
use tauri::Manager;

pub const LOG_FILE: &str = "session.jsonl";

pub struct AppState {
    pub services: AppServices,
}

impl AppState {
    pub async fn bootstrap(app: &tauri::AppHandle) -> Result<Self, String> {
        let data_dir = app
            .path()
            .app_data_dir()
            .map_err(|error| error.to_string())?;
        std::fs::create_dir_all(&data_dir).map_err(|error| error.to_string())?;
        let log =
            Arc::new(SessionLog::open(data_dir.join(LOG_FILE)).map_err(|error| error.to_string())?);
        crate::log::start(log.clone());
        let db_path = LocalDataStore::path_in_directory(&data_dir);
        let store = LocalDataStore::open(db_path)
            .await
            .map_err(|error| error.to_string())?;

        let services = AppServices {
            networks: Arc::new(SystemNetworkInterfaces),
            discovery: Arc::new(UdpRobotDiscovery),
            pairing: Arc::new(TlsPasswordClient),
            robots: Arc::new(store.robots),
            credentials: Arc::new(store.credentials),
            floors: Arc::new(store.floors),
            gateway: Arc::new(MqttRobotGateway::with_log(log)),
            surveys: Arc::default(),
        };

        Ok(Self { services })
    }
}
