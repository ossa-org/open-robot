use async_trait::async_trait;
use open_robot_domain::{
    Capabilities, Position, Robot, RobotCommand, RobotId, RobotPassword, RobotStatus, Run,
};
use tokio::sync::broadcast;

use crate::AppError;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReportedField {
    pub path: String,
    pub value: String,
}

/// A room the robot can be sent to. It only means something on its own map.
///
/// `map_version` is the one the robot last took a room command with. The version it
/// lists among its maps can be newer than what it accepts.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RoomTarget {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub map_id: String,
    pub map_version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SupplyNote {
    pub id: String,
    pub label: String,
}

/// One thing about the robot a person can change, with the values it can take.
///
/// A switch has the choices `on` and `off`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Setting {
    pub id: &'static str,
    pub value: String,
    pub choices: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SettingChange {
    pub id: String,
    pub value: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrafficSource {
    Sent,
    Received,
    Session,
}

/// One message between the app and a robot, or one step of the session around them.
///
/// `seq` grows by one with each entry, so a reader can ask for what it has not seen.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TrafficEntry {
    pub seq: u64,
    pub at_ms: u64,
    pub source: TrafficSource,
    pub topic: String,
    pub payload: String,
}

/// Why the last attempt to reach a robot failed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinkTrouble {
    Absent,
    Refusing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum LinkState {
    /// No session was asked for.
    #[default]
    Closed,
    Connecting,
    Online,
    Retrying,
    Rejected,
}

/// Everything known about one robot at one moment.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct RobotSnapshot {
    pub link: LinkState,
    pub trouble: Option<LinkTrouble>,
    pub status: Option<RobotStatus>,
    pub capabilities: Capabilities,
    pub position: Position,
    pub lost_for_secs: Option<u64>,
    pub run: Option<Run>,
    pub map_id: Option<String>,
    pub rooms: Vec<RoomTarget>,
    pub scheduled_rooms: Vec<RoomTarget>,
    pub map_versions: Vec<String>,
    pub mission_id: Option<String>,
    pub not_ready: u16,
    pub supplies: Vec<SupplyNote>,
    pub settings: Vec<Setting>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CommandRequest {
    pub command: RobotCommand,
    pub room: Option<RoomTarget>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CommandOutcome {
    Accepted,
    Ignored,
}

/// The only door to a robot. Nothing above it knows about MQTT, topics, or sockets.
#[async_trait]
pub trait RobotGatewayPort: Send + Sync {
    /// Opens a session and waits for the first state. A failed attempt returns the
    /// reason and keeps retrying, unless the robot refused the password.
    async fn connect(&self, robot: &Robot, password: &RobotPassword) -> Result<(), AppError>;
    async fn disconnect(&self, robot_id: &RobotId) -> Result<(), AppError>;
    async fn snapshot(&self, robot_id: &RobotId) -> RobotSnapshot;
    /// The raw state the robot reported, flattened. Large, so it is asked for separately.
    async fn reported(&self, robot_id: &RobotId) -> Vec<ReportedField>;
    async fn send(
        &self,
        robot_id: &RobotId,
        request: CommandRequest,
    ) -> Result<CommandOutcome, AppError>;
    /// Changes a setting and waits until the robot reports the new value.
    async fn change_setting(
        &self,
        robot_id: &RobotId,
        change: SettingChange,
    ) -> Result<CommandOutcome, AppError>;
    /// The recent messages after `after`, oldest first. They live in memory only.
    async fn traffic(&self, robot_id: &RobotId, after: u64) -> Vec<TrafficEntry>;
    /// Names a robot each time its snapshot changes, including when the link drops.
    fn subscribe(&self) -> broadcast::Receiver<RobotId>;
}
