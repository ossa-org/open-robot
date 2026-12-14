use crate::FloorPoint;

const LONGEST_NAME: usize = 64;

/// A name a person gave to the room around a place.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RoomName {
    pub place: FloorPoint,
    pub name: String,
}

/// The number a robot gave to the room around a place. It only holds on one map.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RoomNumber {
    pub place: FloorPoint,
    pub number: u16,
}

/// The name a person gave to a room that the robot knows by a number. The interface finds out which
/// room is which, because only it knows where the walls are.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RoomLabel {
    pub number: u16,
    pub name: String,
}

/// What a person told about the rooms on one map. The rooms themselves are estimated anew from
/// the drives, so everything here refers to places and not to rooms. `walls` are drawn by the
/// person, and an estimated wall that lies on a line in `gone` is not there. `numbers` come from
/// the robot.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Layout {
    pub names: Vec<RoomName>,
    pub dividers: Vec<[FloorPoint; 2]>,
    pub joins: Vec<[FloorPoint; 2]>,
    pub walls: Vec<[FloorPoint; 2]>,
    pub gone: Vec<[FloorPoint; 2]>,
    pub numbers: Vec<RoomNumber>,
    pub labels: Vec<RoomLabel>,
}

impl Layout {
    /// Trims names, shortens the ones that are too long and drops the empty ones.
    #[must_use]
    pub fn tidy(mut self) -> Self {
        for room in &mut self.names {
            room.name = room.name.trim().chars().take(LONGEST_NAME).collect();
        }
        self.names.retain(|room| !room.name.is_empty());
        for label in &mut self.labels {
            label.name = label.name.trim().chars().take(LONGEST_NAME).collect();
        }
        self.labels.retain(|label| !label.name.is_empty());
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_trimmed_and_empty_ones_dropped() {
        let place = FloorPoint { x_mm: 1, y_mm: 2 };
        let named = |name: &str| RoomName {
            place,
            name: name.to_owned(),
        };
        let layout = Layout {
            names: vec![named("  Kuchnia "), named("  "), named(&"ż".repeat(80))],
            ..Layout::default()
        }
        .tidy();
        assert_eq!(layout.names.len(), 2);
        assert_eq!(layout.names[0].name, "Kuchnia");
        assert_eq!(layout.names[1].name.chars().count(), 64);
    }
}
