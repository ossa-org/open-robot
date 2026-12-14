use open_robot_domain::{
    DiscoveredRobot, DiscoveryMethod, MissionPhase, Notice, NoticeInput, Robot, RobotCommand,
    RobotId,
};

use crate::error::AppError;
use crate::ports::{LinkState, LinkTrouble, RobotSnapshot};
use crate::surveys::Survey;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DiscoveredRobotView {
    pub id: String,
    pub name: Option<String>,
    pub model: Option<String>,
    pub software_version: Option<String>,
    pub address: String,
    pub discovery_method: String,
}

impl From<&DiscoveredRobot> for DiscoveredRobotView {
    fn from(robot: &DiscoveredRobot) -> Self {
        Self {
            id: robot.id.as_str().to_owned(),
            name: robot.name.clone(),
            model: robot.model.clone(),
            software_version: robot.software_version.clone(),
            address: robot.address.to_string(),
            discovery_method: match robot.discovery_method {
                DiscoveryMethod::Broadcast => "broadcast".to_owned(),
                DiscoveryMethod::LanScan => "lan_scan".to_owned(),
            },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PairedRobotView {
    pub id: String,
    pub name: Option<String>,
    pub model: Option<String>,
    pub address: String,
}

impl From<&Robot> for PairedRobotView {
    fn from(robot: &Robot) -> Self {
        Self {
            id: robot.id.as_str().to_owned(),
            name: robot.name.clone(),
            model: robot.model.clone(),
            address: robot.address.to_string(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DashboardView {
    pub robot: PairedRobotView,
    pub phase: String,
    pub available_commands: Vec<RobotCommand>,
    pub notice: Option<Notice>,
    pub snapshot: RobotSnapshot,
    pub survey: Option<Survey>,
}

impl DashboardView {
    pub fn battery_percent(&self) -> Option<u8> {
        let status = self.snapshot.status.as_ref()?;
        status.battery.map(|level| level.percent())
    }

    pub fn from_snapshot(robot: &Robot, snapshot: RobotSnapshot) -> Self {
        let online = snapshot.link == LinkState::Online;
        let status = snapshot.status.as_ref().filter(|_| online);
        let available_commands = status
            .map(|status| RobotCommand::available_in(&status.phase))
            .unwrap_or_default()
            .into_iter()
            .filter(|command| *command != RobotCommand::Train || snapshot.capabilities.keeps_maps)
            .collect();
        Self {
            robot: PairedRobotView::from(robot),
            phase: status.map_or_else(|| "unknown".to_owned(), |status| phase_label(&status.phase)),
            available_commands,
            notice: status
                .and_then(|status| {
                    Notice::pick(NoticeInput {
                        phase: &status.phase,
                        fault: status.fault,
                        not_ready: snapshot.not_ready,
                        bin_full: status.bin.is_some_and(|bin| bin.full),
                        lost_for_secs: snapshot.lost_for_secs,
                    })
                })
                .or_else(|| {
                    snapshot
                        .trouble
                        .filter(|_| snapshot.link == LinkState::Retrying)
                        .map(|trouble| Notice::unreachable(trouble == LinkTrouble::Refusing))
                }),
            snapshot,
            survey: None,
        }
    }
}

pub fn parse_robot_id(value: &str) -> Result<RobotId, open_robot_domain::DomainError> {
    RobotId::parse(value)
}

pub fn parse_robot_command(value: &str) -> Result<RobotCommand, AppError> {
    RobotCommand::from_name(value).ok_or_else(|| AppError::UnknownCommand(value.to_owned()))
}

fn phase_label(phase: &MissionPhase) -> String {
    match phase {
        MissionPhase::Docked => "docked".to_owned(),
        MissionPhase::Idle => "idle".to_owned(),
        MissionPhase::Cleaning => "cleaning".to_owned(),
        MissionPhase::Returning => "returning".to_owned(),
        MissionPhase::Paused => "paused".to_owned(),
        MissionPhase::Stopped => "stopped".to_owned(),
        MissionPhase::Stuck => "stuck".to_owned(),
        MissionPhase::Emptying => "emptying".to_owned(),
        MissionPhase::Recharging => "recharging".to_owned(),
        MissionPhase::Training => "training".to_owned(),
        MissionPhase::Completed => "completed".to_owned(),
        MissionPhase::Unrecognized(value) => value.clone(),
    }
}
