use std::path::PathBuf;

use open_roomba_app::{
    ChangeSetting, ChangeSettingCommand, CommandOutcome, ConnectRobot, ConnectRobotCommand,
    ControlRobot, ControlRobotCommand, DashboardView, DiscoverRobots, DiscoverRobotsQuery,
    DiscoveredRobotView, ExportRobots, ExportRobotsQuery, ForgetRobot, ForgetRobotCommand,
    GetDashboard, GetDashboardQuery, GetDiagnostics, GetDiagnosticsQuery, GetFloor, GetFloorQuery,
    GetTraffic, GetTrafficQuery, ImportRobots, ImportRobotsCommand, LinkState, LinkTrouble,
    ListPairedRobots, ListPairedRobotsQuery, PairRobot, PairRobotCommand, PairedRobotView,
    RenameRobot, RenameRobotCommand, TrafficSource,
};
use open_roomba_domain::{NoticeLevel, Position, Run, RunKind};
use open_roomba_infrastructure::{decode_backup_toml, encode_backup_toml, write_private};
use serde::Serialize;
use tauri::{AppHandle, State};

use crate::state::AppState;

const PROBLEM_CHARS: usize = 4000;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiError {
    pub code: &'static str,
    pub message: String,
}

impl From<open_roomba_app::AppError> for ApiError {
    fn from(value: open_roomba_app::AppError) -> Self {
        tracing::warn!(code = value.code(), error = %value.cause(), "request failed");
        Self {
            code: value.code(),
            message: value.to_string(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredRobotDto {
    pub id: String,
    pub name: Option<String>,
    pub model: Option<String>,
    pub software_version: Option<String>,
    pub address: String,
    pub discovery_method: String,
}

impl From<DiscoveredRobotView> for DiscoveredRobotDto {
    fn from(value: DiscoveredRobotView) -> Self {
        Self {
            id: value.id,
            name: value.name,
            model: value.model,
            software_version: value.software_version,
            address: value.address,
            discovery_method: value.discovery_method,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PairedRobotDto {
    pub id: String,
    pub name: Option<String>,
    pub model: Option<String>,
    pub address: String,
}

impl From<PairedRobotView> for PairedRobotDto {
    fn from(value: PairedRobotView) -> Self {
        Self {
            id: value.id,
            name: value.name,
            model: value.model,
            address: value.address,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportedFieldDto {
    pub path: String,
    pub value: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PoseDto {
    pub x: i32,
    pub y: i32,
    pub heading: f64,
}

/// A recorded run. Each segment is a flat list of x, y pairs in millimetres.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunDto {
    pub id: String,
    pub kind: &'static str,
    pub map_id: Option<String>,
    pub started_at: u64,
    pub segments: Vec<Vec<i32>>,
}

impl From<Run> for RunDto {
    fn from(run: Run) -> Self {
        Self {
            id: run.mission_id,
            kind: match run.kind {
                RunKind::Clean => "clean",
                RunKind::Mapping => "mapping",
            },
            map_id: run.map_id,
            started_at: run.started_at,
            segments: run
                .segments
                .into_iter()
                .map(|segment| {
                    segment
                        .into_iter()
                        .flat_map(|point| [point.x_mm, point.y_mm])
                        .collect()
                })
                .collect(),
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomDto {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoticeDto {
    pub level: &'static str,
    pub title: String,
    pub detail: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SupplyDto {
    pub id: String,
    pub label: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingDto {
    pub id: &'static str,
    pub value: String,
    pub choices: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardDto {
    pub robot: PairedRobotDto,
    pub link: &'static str,
    pub trouble: Option<&'static str>,
    pub phase: String,
    pub battery_percent: Option<u8>,
    pub software_version: Option<String>,
    pub model_sku: Option<String>,
    pub available_commands: Vec<&'static str>,
    pub notice: Option<NoticeDto>,
    pub keeps_maps: bool,
    pub position: &'static str,
    pub pose: Option<PoseDto>,
    pub run: Option<RunDto>,
    pub map_id: Option<String>,
    pub rooms: Vec<RoomDto>,
    pub supplies: Vec<SupplyDto>,
    pub settings: Vec<SettingDto>,
}

impl From<DashboardView> for DashboardDto {
    fn from(view: DashboardView) -> Self {
        let snapshot = view.snapshot;
        let (position, pose) = match snapshot.position {
            Position::Unavailable => ("unavailable", None),
            Position::Lost => ("lost", None),
            Position::Known(pose) => (
                "known",
                Some(PoseDto {
                    x: pose.x_mm,
                    y: pose.y_mm,
                    heading: f64::from(pose.heading_mrad) / 1000.0,
                }),
            ),
        };
        let status = snapshot.status;
        Self {
            robot: PairedRobotDto::from(view.robot),
            link: link_name(snapshot.link),
            trouble: snapshot.trouble.map(|trouble| match trouble {
                LinkTrouble::Absent => "absent",
                LinkTrouble::Refusing => "refusing",
            }),
            phase: view.phase,
            battery_percent: status
                .as_ref()
                .and_then(|status| status.battery)
                .map(|level| level.percent()),
            software_version: status
                .as_ref()
                .and_then(|status| status.diagnostics.software_version.clone()),
            model_sku: status.and_then(|status| status.diagnostics.model_sku),
            available_commands: view
                .available_commands
                .into_iter()
                .map(|command| command.name())
                .collect(),
            notice: view.notice.map(|notice| NoticeDto {
                level: match notice.level {
                    NoticeLevel::Info => "info",
                    NoticeLevel::Warning => "warning",
                },
                title: notice.title,
                detail: notice.detail,
            }),
            keeps_maps: snapshot.capabilities.keeps_maps,
            position,
            pose,
            run: snapshot.run.map(RunDto::from),
            map_id: snapshot.map_id,
            rooms: snapshot
                .rooms
                .into_iter()
                .map(|room| RoomDto {
                    id: room.id,
                    name: room.name,
                })
                .collect(),
            settings: snapshot
                .settings
                .into_iter()
                .map(|setting| SettingDto {
                    id: setting.id,
                    value: setting.value,
                    choices: setting.choices,
                })
                .collect(),
            supplies: snapshot
                .supplies
                .into_iter()
                .map(|note| SupplyDto {
                    id: note.id,
                    label: note.label,
                })
                .collect(),
        }
    }
}

fn link_name(link: LinkState) -> &'static str {
    match link {
        LinkState::Closed => "closed",
        LinkState::Connecting => "connecting",
        LinkState::Online => "online",
        LinkState::Retrying => "retrying",
        LinkState::Rejected => "rejected",
    }
}

/// Lists the robots. The interface asks again after every change to the list, so the
/// menu bar follows it from here.
#[tauri::command]
pub async fn list_robots(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<PairedRobotDto>, ApiError> {
    crate::tray::refresh(&app, &state.services).await;
    let robots = ListPairedRobots::new(state.services.clone())
        .execute(ListPairedRobotsQuery)
        .await?;
    Ok(robots.into_iter().map(PairedRobotDto::from).collect())
}

#[tauri::command]
pub async fn discover_robots(
    state: State<'_, AppState>,
) -> Result<Vec<DiscoveredRobotDto>, ApiError> {
    let robots = DiscoverRobots::new(state.services.clone())
        .execute(DiscoverRobotsQuery)
        .await?;
    Ok(robots.into_iter().map(DiscoveredRobotDto::from).collect())
}

#[tauri::command]
pub async fn pair_robot(
    state: State<'_, AppState>,
    robot_id: String,
    address: String,
    name: Option<String>,
    model: Option<String>,
) -> Result<PairedRobotDto, ApiError> {
    let robot = PairRobot::new(state.services.clone())
        .execute(PairRobotCommand {
            robot_id,
            address,
            name,
            model,
        })
        .await?;
    Ok(PairedRobotDto::from(robot))
}

#[tauri::command]
pub async fn rename_robot(
    state: State<'_, AppState>,
    robot_id: String,
    name: String,
) -> Result<PairedRobotDto, ApiError> {
    let robot = RenameRobot::new(state.services.clone())
        .execute(RenameRobotCommand { robot_id, name })
        .await?;
    Ok(PairedRobotDto::from(robot))
}

#[tauri::command]
pub async fn forget_robot(state: State<'_, AppState>, robot_id: String) -> Result<(), ApiError> {
    ForgetRobot::new(state.services.clone())
        .execute(ForgetRobotCommand { robot_id })
        .await?;
    Ok(())
}

#[tauri::command]
pub async fn connect_robot(state: State<'_, AppState>, robot_id: String) -> Result<(), ApiError> {
    ConnectRobot::new(state.services.clone())
        .execute(ConnectRobotCommand { robot_id })
        .await?;
    Ok(())
}

/// Sends a command and tells whether the robot took it.
#[tauri::command]
pub async fn control_robot(
    state: State<'_, AppState>,
    robot_id: String,
    command: String,
    region_id: Option<String>,
) -> Result<bool, ApiError> {
    let outcome = ControlRobot::new(state.services.clone())
        .execute(ControlRobotCommand {
            robot_id,
            command,
            region_id,
        })
        .await?;
    Ok(outcome == CommandOutcome::Accepted)
}

/// Changes a setting and tells whether the robot reported the new value.
#[tauri::command]
pub async fn change_setting(
    state: State<'_, AppState>,
    robot_id: String,
    setting: String,
    value: String,
) -> Result<bool, ApiError> {
    let outcome = ChangeSetting::new(state.services.clone())
        .execute(ChangeSettingCommand {
            robot_id,
            setting,
            value,
        })
        .await?;
    Ok(outcome == CommandOutcome::Accepted)
}

#[tauri::command]
pub async fn get_dashboard(
    state: State<'_, AppState>,
    robot_id: String,
) -> Result<DashboardDto, ApiError> {
    let dashboard = GetDashboard::new(state.services.clone())
        .execute(GetDashboardQuery { robot_id })
        .await?;
    Ok(DashboardDto::from(dashboard))
}

#[tauri::command]
pub async fn get_runs(
    state: State<'_, AppState>,
    robot_id: String,
) -> Result<Vec<RunDto>, ApiError> {
    let runs = GetFloor::new(state.services.clone())
        .execute(GetFloorQuery { robot_id })
        .await?;
    Ok(runs.into_iter().map(RunDto::from).collect())
}

#[tauri::command]
pub async fn get_diagnostics(
    state: State<'_, AppState>,
    robot_id: String,
) -> Result<Vec<ReportedFieldDto>, ApiError> {
    let fields = GetDiagnostics::new(state.services.clone())
        .execute(GetDiagnosticsQuery { robot_id })
        .await?;
    Ok(fields
        .into_iter()
        .map(|field| ReportedFieldDto {
            path: field.path,
            value: field.value,
        })
        .collect())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrafficDto {
    pub seq: u64,
    pub at: u64,
    pub source: &'static str,
    pub topic: String,
    pub payload: String,
}

#[tauri::command]
pub async fn get_traffic(
    state: State<'_, AppState>,
    robot_id: String,
    after: u64,
) -> Result<Vec<TrafficDto>, ApiError> {
    let entries = GetTraffic::new(state.services.clone())
        .execute(GetTrafficQuery { robot_id, after })
        .await?;
    Ok(entries
        .into_iter()
        .map(|entry| TrafficDto {
            seq: entry.seq,
            at: entry.at_ms,
            source: match entry.source {
                TrafficSource::Sent => "sent",
                TrafficSource::Received => "received",
                TrafficSource::Session => "session",
            },
            topic: entry.topic,
            payload: entry.payload,
        })
        .collect())
}

/// Writes the messages the person chose to a file only they can read.
#[tauri::command]
pub async fn export_traffic(path: PathBuf, contents: String) -> Result<(), ApiError> {
    write_private(&path, &contents).map_err(file_error)
}

/// Writes the backup straight to disk, so the passwords never pass through the interface.
#[tauri::command]
pub async fn export_robots(state: State<'_, AppState>, path: PathBuf) -> Result<(), ApiError> {
    let backup = ExportRobots::new(state.services.clone())
        .execute(ExportRobotsQuery)
        .await?;
    write_private(&path, &encode_backup_toml(&backup)?).map_err(file_error)
}

#[tauri::command]
pub async fn import_robots(state: State<'_, AppState>, path: PathBuf) -> Result<(), ApiError> {
    let contents = std::fs::read_to_string(&path).map_err(file_error)?;
    ImportRobots::new(state.services.clone())
        .execute(ImportRobotsCommand {
            backup: decode_backup_toml(&contents)?,
        })
        .await?;
    Ok(())
}

/// Writes a fault of the interface to the session log.
#[tauri::command]
pub fn report_problem(message: String) {
    let message: String = message.chars().take(PROBLEM_CHARS).collect();
    tracing::error!(problem = %message, "the interface failed");
}

fn file_error(error: std::io::Error) -> ApiError {
    tracing::warn!(%error, "a chosen file failed");
    ApiError {
        code: "file",
        message: error.to_string(),
    }
}
