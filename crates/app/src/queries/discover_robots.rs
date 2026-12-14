use std::net::Ipv4Addr;

use open_robot_domain::DiscoveredRobot;

use crate::dto::DiscoveredRobotView;
use crate::error::AppError;
use crate::services::AppServices;

/// Without an address the whole network is searched.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct DiscoverRobotsQuery {
    pub address: Option<String>,
}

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

    async fn look(&self, address: Option<&str>) -> Result<Vec<DiscoveredRobot>, AppError> {
        let Some(address) = address else {
            let networks = self.services.networks.list_ipv4_networks().await?;
            return self.services.discovery.discover(&networks).await;
        };
        let address = address
            .trim()
            .parse()
            .ok()
            .filter(Ipv4Addr::is_private)
            .ok_or(AppError::NotAnAddress)?;
        let found = self.services.discovery.probe(address).await?;
        Ok(found.into_iter().collect())
    }

    pub async fn execute(
        &self,
        query: DiscoverRobotsQuery,
    ) -> Result<Vec<DiscoveredRobotView>, AppError> {
        let robots = self.look(query.address.as_deref()).await?;
        for found in &robots {
            self.follow_address(found).await?;
        }
        Ok(robots.iter().map(DiscoveredRobotView::from).collect())
    }
}
