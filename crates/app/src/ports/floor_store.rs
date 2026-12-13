use async_trait::async_trait;
use open_roomba_domain::{RobotId, Run};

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
    async fn forget(&self, robot_id: &RobotId) -> Result<(), AppError>;
}
