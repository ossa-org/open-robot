use crate::dto::{DashboardView, parse_robot_id};
use crate::error::AppError;
use crate::queries::known_rooms;
use crate::services::AppServices;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GetDashboardQuery {
    pub robot_id: String,
}

#[derive(Debug, Clone)]
pub struct GetDashboard {
    services: AppServices,
}

impl GetDashboard {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(&self, query: GetDashboardQuery) -> Result<DashboardView, AppError> {
        let robot_id = parse_robot_id(&query.robot_id)?;
        let robot = self
            .services
            .robots
            .get(&robot_id)
            .await?
            .ok_or_else(|| AppError::RobotNotPaired(robot_id.as_str().to_owned()))?;
        let mut snapshot = self.services.gateway.snapshot(&robot_id).await;
        snapshot.rooms = known_rooms(&self.services, &robot_id, &snapshot).await?;
        if let Some(map_id) = snapshot.map_id.as_deref() {
            let floors = &self.services.floors;
            let layout = floors.layout(&robot_id, Some(map_id)).await?;
            for label in layout.labels {
                let number = label.number.to_string();
                for room in snapshot.rooms.iter_mut().filter(|room| room.id == number) {
                    room.name.clone_from(&label.name);
                }
            }
            snapshot
                .rooms
                .sort_by(|left, right| left.name.cmp(&right.name));
        }
        Ok(DashboardView {
            survey: self.services.surveys.get(&robot_id),
            ..DashboardView::from_snapshot(&robot, snapshot)
        })
    }
}
