use open_robot_app::{
    DashboardView, DiscoveredRobotView, LinkState, LinkTrouble, PairedRobotView, ReportedField,
    SurveyEnd, SurveyReport, TrafficEntry, TrafficSource,
};
use open_robot_domain::{
    FloorPoint, Layout, NoticeLevel, Position, RoomLabel, RoomName, RoomNumber, Run, RunKind,
};
use serde::{Deserialize, Serialize};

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
    pub room: Option<u16>,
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
            room: run.room,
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

pub type PointDto = [i32; 2];

/// What a person told about the rooms on a map. Every point is x and y in millimetres.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutDto {
    pub names: Vec<RoomNameDto>,
    pub dividers: Vec<[PointDto; 2]>,
    pub joins: Vec<[PointDto; 2]>,
    pub walls: Vec<[PointDto; 2]>,
    pub gone: Vec<[PointDto; 2]>,
    pub numbers: Vec<RoomNumberDto>,
    #[serde(default)]
    pub labels: Vec<RoomLabelDto>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomLabelDto {
    pub number: u16,
    pub name: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomNumberDto {
    pub place: PointDto,
    pub number: u16,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomNameDto {
    pub place: PointDto,
    pub name: String,
}

pub(crate) fn point([x_mm, y_mm]: PointDto) -> FloorPoint {
    FloorPoint { x_mm, y_mm }
}

fn point_dto(point: FloorPoint) -> PointDto {
    [point.x_mm, point.y_mm]
}

impl From<Layout> for LayoutDto {
    fn from(layout: Layout) -> Self {
        let lines = |lines: Vec<[FloorPoint; 2]>| {
            lines.into_iter().map(|line| line.map(point_dto)).collect()
        };
        Self {
            names: layout
                .names
                .into_iter()
                .map(|room| RoomNameDto {
                    place: point_dto(room.place),
                    name: room.name,
                })
                .collect(),
            dividers: lines(layout.dividers),
            joins: lines(layout.joins),
            walls: lines(layout.walls),
            gone: lines(layout.gone),
            numbers: layout
                .numbers
                .into_iter()
                .map(|room| RoomNumberDto {
                    place: point_dto(room.place),
                    number: room.number,
                })
                .collect(),
            labels: layout
                .labels
                .into_iter()
                .map(|label| RoomLabelDto {
                    number: label.number,
                    name: label.name,
                })
                .collect(),
        }
    }
}

impl From<LayoutDto> for Layout {
    fn from(layout: LayoutDto) -> Self {
        let lines =
            |lines: Vec<[PointDto; 2]>| lines.into_iter().map(|line| line.map(point)).collect();
        Self {
            names: layout
                .names
                .into_iter()
                .map(|room| RoomName {
                    place: point(room.place),
                    name: room.name,
                })
                .collect(),
            dividers: lines(layout.dividers),
            joins: lines(layout.joins),
            walls: lines(layout.walls),
            gone: lines(layout.gone),
            numbers: layout
                .numbers
                .into_iter()
                .map(|room| RoomNumber {
                    place: point(room.place),
                    number: room.number,
                })
                .collect(),
            labels: layout
                .labels
                .into_iter()
                .map(|label| RoomLabel {
                    number: label.number,
                    name: label.name,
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
    pub survey: Option<SurveyDto>,
}

/// How far the search for the rooms is.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SurveyDto {
    pub number: u16,
    pub found: usize,
    pub rooms: usize,
    pub resting: bool,
    pub refused: bool,
    pub thorough: bool,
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
            survey: view.survey.map(|survey| SurveyDto {
                number: survey.number,
                found: survey.found,
                rooms: survey.rooms,
                resting: survey.resting,
                refused: survey.refused,
                thorough: survey.thorough,
            }),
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

/// How a search for the rooms ended.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SurveyReportDto {
    pub end: &'static str,
    pub found: usize,
    pub rooms: usize,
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

impl From<ReportedField> for ReportedFieldDto {
    fn from(field: ReportedField) -> Self {
        Self {
            path: field.path,
            value: field.value,
        }
    }
}

impl From<TrafficEntry> for TrafficDto {
    fn from(entry: TrafficEntry) -> Self {
        Self {
            seq: entry.seq,
            at: entry.at_ms,
            source: match entry.source {
                TrafficSource::Sent => "sent",
                TrafficSource::Received => "received",
                TrafficSource::Session => "session",
            },
            topic: entry.topic,
            payload: entry.payload,
        }
    }
}

impl From<SurveyReport> for SurveyReportDto {
    fn from(report: SurveyReport) -> Self {
        Self {
            end: match report.end {
                SurveyEnd::Finished => "finished",
                SurveyEnd::Stopped => "stopped",
                SurveyEnd::Refused => "refused",
                SurveyEnd::NeedsHelp => "needsHelp",
            },
            found: report.found,
            rooms: report.rooms,
        }
    }
}
