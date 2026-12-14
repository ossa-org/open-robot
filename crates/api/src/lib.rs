//! What an interface can ask of the app. The desktop window and the view inside Open Home send the
//! same requests and get the same answers, so one interface fits both.

mod dto;
mod follow;
mod request;

use std::sync::Arc;

use open_home_documents::Documents;
use open_robot_app::{AppError, AppServices};
use open_robot_infrastructure::{
    MqttRobotGateway, RobotStore, SessionLog, SystemNetworkInterfaces, TlsPasswordClient,
    UdpRobotDiscovery,
};
use serde::Serialize;

pub use dto::*;
pub use follow::{Follower, release_robots};
pub use open_robot_infrastructure::MODEL;
pub use request::{Request, answer};

/// A failure with a stable name for the interface and words for a person.
#[derive(Debug, Clone, Serialize)]
pub struct ApiError {
    pub code: &'static str,
    pub message: String,
}

impl From<AppError> for ApiError {
    fn from(value: AppError) -> Self {
        tracing::warn!(code = value.code(), error = %value.cause(), "request failed");
        Self {
            code: value.code(),
            message: value.to_string(),
        }
    }
}

/// The app with real robots, on top of a store.
pub fn services(store: RobotStore, log: Arc<SessionLog>) -> AppServices {
    let store = Arc::new(store);
    AppServices {
        networks: Arc::new(SystemNetworkInterfaces),
        discovery: Arc::new(UdpRobotDiscovery::default()),
        pairing: Arc::new(TlsPasswordClient),
        robots: store.clone(),
        credentials: store.clone(),
        floors: store.clone(),
        backups: store,
        gateway: Arc::new(MqttRobotGateway::with_log(log)),
        surveys: Arc::default(),
    }
}

/// The app with real robots, on documents that somebody else keeps.
pub fn services_on(documents: Arc<dyn Documents>, log: Arc<SessionLog>) -> AppServices {
    services(RobotStore::new(documents), log)
}
