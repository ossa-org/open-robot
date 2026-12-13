use open_robot_domain::Layout;

use crate::dto::parse_robot_id;
use crate::error::AppError;
use crate::services::AppServices;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArrangeRoomsCommand {
    pub robot_id: String,
    pub map_id: Option<String>,
    pub layout: Layout,
}

/// Keeps what a person told about the rooms on one map. The robot is not told. The numbers of the
/// rooms are not the person's to change, so the ones that were kept stay.
#[derive(Debug, Clone)]
pub struct ArrangeRooms {
    services: AppServices,
}

impl ArrangeRooms {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(&self, command: ArrangeRoomsCommand) -> Result<(), AppError> {
        let robot_id = parse_robot_id(&command.robot_id)?;
        self.services
            .robots
            .get(&robot_id)
            .await?
            .ok_or_else(|| AppError::RobotNotPaired(robot_id.as_str().to_owned()))?;
        let map_id = command.map_id.as_deref();
        let floors = &self.services.floors;
        let mut layout = command.layout.tidy();
        layout.numbers = floors.layout(&robot_id, map_id).await?.numbers;
        floors.save_layout(&robot_id, map_id, &layout).await
    }
}
