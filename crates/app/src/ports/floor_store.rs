use async_trait::async_trait;
use open_robot_domain::{Layout, RobotId, Run};

use crate::AppError;
use crate::ports::RoomTarget;

/// Runs and rooms the robot will not hand back later, kept on this computer.
#[async_trait]
pub trait FloorStorePort: Send + Sync {
    /// Inserts the run, or replaces the one with the same mission id.
    async fn save_run(&self, robot_id: &RobotId, run: &Run) -> Result<(), AppError>;
    /// Newest first.
    async fn runs(&self, robot_id: &RobotId) -> Result<Vec<Run>, AppError>;
    async fn save_rooms(&self, robot_id: &RobotId, rooms: &[RoomTarget]) -> Result<(), AppError>;
    async fn rooms(&self, robot_id: &RobotId) -> Result<Vec<RoomTarget>, AppError>;
    /// Replaces what was kept for this map. A robot that names no map has one without a name.
    async fn save_layout(
        &self,
        robot_id: &RobotId,
        map_id: Option<&str>,
        layout: &Layout,
    ) -> Result<(), AppError>;
    /// Empty when nothing was kept.
    async fn layout(&self, robot_id: &RobotId, map_id: Option<&str>) -> Result<Layout, AppError>;
    async fn forget(&self, robot_id: &RobotId) -> Result<(), AppError>;
}
