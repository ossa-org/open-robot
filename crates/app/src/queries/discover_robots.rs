use open_roomba_domain::DiscoveredRobot;

use crate::dto::DiscoveredRobotView;
use crate::error::AppError;
use crate::services::AppServices;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct DiscoverRobotsQuery;

#[derive(Debug, Clone)]
pub struct DiscoverRobots {
    services: AppServices,
}

impl DiscoverRobots {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    /// Routers hand out new addresses. A paired robot found elsewhere is still the same robot.
    async fn follow_address(&self, found: &DiscoveredRobot) -> Result<(), AppError> {
        let Some(mut paired) = self.services.robots.get(&found.id).await? else {
            return Ok(());
        };
        if paired.address != found.address {
            paired.address = found.address;
            self.services.robots.upsert(&paired).await?;
        }
        Ok(())
    }

    pub async fn execute(
        &self,
        _query: DiscoverRobotsQuery,
    ) -> Result<Vec<DiscoveredRobotView>, AppError> {
        let networks = self.services.networks.list_ipv4_networks().await?;
        let robots = self.services.discovery.discover(&networks).await?;
        for found in &robots {
            self.follow_address(found).await?;
        }
        Ok(robots.iter().map(DiscoveredRobotView::from).collect())
    }
}
