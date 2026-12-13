mod commands;
mod dto;
mod error;
mod ports;
mod queries;
mod recorder;
mod services;

#[cfg(test)]
mod testing;

#[cfg(test)]
mod tests;

pub use commands::{
    ChangeSetting, ChangeSettingCommand, ConnectRobot, ConnectRobotCommand, ControlRobot,
    ControlRobotCommand, ForgetRobot, ForgetRobotCommand, ImportRobots, ImportRobotsCommand,
    PairRobot, PairRobotCommand, RenameRobot, RenameRobotCommand,
};
pub use dto::{DashboardView, DiscoveredRobotView, PairedRobotView};
pub use error::AppError;
pub use ports::{
    CommandOutcome, CommandRequest, CredentialStorePort, FloorStorePort, LinkState, LinkTrouble,
    LocalNetworkPort, PairingPort, ReportedField, RobotDiscoveryPort, RobotGatewayPort,
    RobotRepositoryPort, RobotSnapshot, RoomTarget, Setting, SettingChange, SupplyNote,
    TrafficEntry, TrafficSource,
};
pub use queries::{
    DiscoverRobots, DiscoverRobotsQuery, ExportRobots, ExportRobotsQuery, ExportedRobot,
    GetDashboard, GetDashboardQuery, GetDiagnostics, GetDiagnosticsQuery, GetFloor, GetFloorQuery,
    GetTraffic, GetTrafficQuery, ListPairedRobots, ListPairedRobotsQuery, RobotBackup,
};
pub use recorder::FloorRecorder;
pub use services::AppServices;
