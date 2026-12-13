use crate::dto::PairedRobotView;
use crate::error::AppError;
use crate::services::AppServices;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ListPairedRobotsQuery;

#[derive(Debug, Clone)]
pub struct ListPairedRobots {
    services: AppServices,
}

impl ListPairedRobots {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(
        &self,
        _query: ListPairedRobotsQuery,
    ) -> Result<Vec<PairedRobotView>, AppError> {
        let robots = self.services.robots.list().await?;
        Ok(robots.iter().map(PairedRobotView::from).collect())
    }
}
