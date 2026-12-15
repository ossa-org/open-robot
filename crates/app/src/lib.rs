mod commands;
mod dto;
mod error;
mod ports;
mod queries;
mod recorder;
mod services;
mod summary;
mod surveys;

/// A made-up robot and stores in memory, for the tests of this crate and of those above it.
#[cfg(any(test, feature = "testing"))]
pub mod testing;

#[cfg(test)]
mod tests;

pub use commands::{
    ArrangeRooms, ArrangeRoomsCommand, ChangeSetting, ChangeSettingCommand, ConnectRobot,
    ConnectRobotCommand, ControlRobot, ControlRobotCommand, ForgetRobot, ForgetRobotCommand,
    PairRobot, PairRobotCommand, RecognizeRooms, RecognizeRoomsCommand, RenameRobot,
    RenameRobotCommand, SurveyEnd, SurveyReport,
};
pub use dto::{DashboardView, DiscoveredRobotView, PairedRobotView};
pub use error::AppError;
pub use ports::{
    BackupPort, CommandOutcome, CommandRequest, CredentialStorePort, FloorStorePort, LinkState,
    LinkTrouble, LocalNetworkPort, PairingPort, ReportedField, RobotDiscoveryPort,
    RobotGatewayPort, RobotRepositoryPort, RobotSnapshot, RoomTarget, Setting, SettingChange,
    SupplyNote, TrafficEntry, TrafficSource,
};
pub use queries::{
    DiscoverRobots, DiscoverRobotsQuery, GetDashboard, GetDashboardQuery, GetDiagnostics,
    GetDiagnosticsQuery, GetFloor, GetFloorQuery, GetLayout, GetLayoutQuery, GetTraffic,
    GetTrafficQuery, ListPairedRobots, ListPairedRobotsQuery,
};
pub use recorder::FloorRecorder;
pub use services::AppServices;
pub use summary::{Summary, Tone, command_label};
pub use surveys::{Survey, Surveys};
