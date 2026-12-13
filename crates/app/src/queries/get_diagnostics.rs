use crate::dto::parse_robot_id;
use crate::error::AppError;
use crate::ports::ReportedField;
use crate::services::AppServices;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GetDiagnosticsQuery {
    pub robot_id: String,
}

/// Every field the robot reported, including the ones the app does not understand.
#[derive(Debug, Clone)]
pub struct GetDiagnostics {
    services: AppServices,
}

impl GetDiagnostics {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(
        &self,
        query: GetDiagnosticsQuery,
    ) -> Result<Vec<ReportedField>, AppError> {
        let robot_id = parse_robot_id(&query.robot_id)?;
        Ok(self.services.gateway.reported(&robot_id).await)
    }
}
