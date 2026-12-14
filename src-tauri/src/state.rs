use std::sync::Arc;

use open_robot_app::AppServices;
use open_robot_infrastructure::{RobotStore, SessionLog};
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
        let store = RobotStore::in_directory(&data_dir)
            .await
            .map_err(|error| error.to_string())?;
        Ok(Self {
            services: open_robot_api::services(store, log),
        })
    }
}
