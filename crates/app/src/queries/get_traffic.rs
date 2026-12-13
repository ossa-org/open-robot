use crate::dto::parse_robot_id;
use crate::error::AppError;
use crate::ports::TrafficEntry;
use crate::services::AppServices;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GetTrafficQuery {
    pub robot_id: String,
    pub after: u64,
}

/// What the app and the robot have said to each other lately.
#[derive(Debug, Clone)]
pub struct GetTraffic {
    services: AppServices,
}

impl GetTraffic {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(&self, query: GetTrafficQuery) -> Result<Vec<TrafficEntry>, AppError> {
        let robot_id = parse_robot_id(&query.robot_id)?;
        Ok(self.services.gateway.traffic(&robot_id, query.after).await)
    }
}
