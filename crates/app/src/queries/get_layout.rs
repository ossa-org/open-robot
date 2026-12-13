use open_robot_domain::Layout;

use crate::dto::parse_robot_id;
use crate::error::AppError;
use crate::services::AppServices;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GetLayoutQuery {
    pub robot_id: String,
    pub map_id: Option<String>,
}

/// What a person told about the rooms on one map. Empty when they told nothing.
#[derive(Debug, Clone)]
pub struct GetLayout {
    services: AppServices,
}

impl GetLayout {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(&self, query: GetLayoutQuery) -> Result<Layout, AppError> {
        let robot_id = parse_robot_id(&query.robot_id)?;
        self.services
            .floors
            .layout(&robot_id, query.map_id.as_deref())
            .await
    }
}
