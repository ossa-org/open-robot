use open_robot_domain::{RobotId, Run};

use crate::dto::parse_robot_id;
use crate::error::AppError;
use crate::ports::{RobotSnapshot, RoomTarget};
use crate::services::AppServices;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GetFloorQuery {
    pub robot_id: String,
}

/// Runs recorded on this computer, newest first.
#[derive(Debug, Clone)]
pub struct GetFloor {
    services: AppServices,
}

impl GetFloor {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(&self, query: GetFloorQuery) -> Result<Vec<Run>, AppError> {
        let robot_id = parse_robot_id(&query.robot_id)?;
        self.services.floors.runs(&robot_id).await
    }
}

/// Rooms on the robot's current map, seen now, remembered from an earlier clean, or named by the
/// robot's schedule.
///
/// The robot only lists the rooms of its last command, so the next command erases them.
pub(crate) async fn known_rooms(
    services: &AppServices,
    robot_id: &RobotId,
    snapshot: &RobotSnapshot,
) -> Result<Vec<RoomTarget>, AppError> {
    let Some(map_id) = snapshot.map_id.as_deref() else {
        return Ok(Vec::new());
    };
    let mut rooms = snapshot.rooms.clone();
    let remembered = services.floors.rooms(robot_id).await?;
    for room in remembered
        .into_iter()
        .chain(snapshot.scheduled_rooms.clone())
    {
        if !rooms
            .iter()
            .any(|known| known.id == room.id && known.map_id == room.map_id)
        {
            rooms.push(room);
        }
    }
    rooms.retain(|room| room.map_id == map_id);
    rooms.sort_by(|left, right| left.name.cmp(&right.name));
    Ok(rooms)
}
