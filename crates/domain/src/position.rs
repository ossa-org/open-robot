/// A point on the floor in the dock frame, in millimetres.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FloorPoint {
    pub x_mm: i32,
    pub y_mm: i32,
}

impl FloorPoint {
    pub fn distance_squared(self, other: Self) -> i64 {
        let dx = i64::from(self.x_mm) - i64::from(other.x_mm);
        let dy = i64::from(self.y_mm) - i64::from(other.y_mm);
        dx * dx + dy * dy
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FloorPose {
    pub x_mm: i32,
    pub y_mm: i32,
    pub heading_mrad: i32,
}

impl FloorPose {
    pub fn point(self) -> FloorPoint {
        FloorPoint {
            x_mm: self.x_mm,
            y_mm: self.y_mm,
        }
    }
}

/// How a robot reveals where it is. Firmware families differ, models do not matter.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum PositionSource {
    #[default]
    None,
    Shadow,
    Request,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Position {
    #[default]
    Unavailable,
    Lost,
    Known(FloorPose),
}

/// What this robot can do, read from what it reports.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Capabilities {
    pub position: PositionSource,
    pub keeps_maps: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RunKind {
    Clean,
    Mapping,
}

/// Where the robot drove during one mission.
///
/// A segment ends when the position is lost, so no line is drawn across ground
/// the robot was not seen to cross.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Run {
    pub mission_id: String,
    pub kind: RunKind,
    pub map_id: Option<String>,
    pub started_at: u64,
    pub room: Option<u16>,
    pub segments: Vec<Vec<FloorPoint>>,
}

impl Run {
    pub fn point_count(&self) -> usize {
        self.segments.iter().map(Vec::len).sum()
    }
}
