use std::collections::VecDeque;

use crate::FloorPoint;

const NEAR_MM: i64 = 250;
const LONGEST_STEP_MM: f64 = 1_500.0;
const STRETCH_MM: f64 = 6_000.0;
const LARGEST_HEADWAY: f64 = 0.5;
const SHORTEST_STAY_MM: f64 = 2_000.0;

/// A room of the home as places spread evenly over its floor.
pub type RoomCells = Vec<FloorPoint>;

/// Tells in which room a robot works, from where it is while it works.
///
/// On its way a robot gets ahead. Where it works it goes back and forth, so a few metres of its
/// path that end near where they began, all in one room, are enough. The size of the room does not
/// matter, because the app may take two rooms of the robot for one.
#[derive(Debug, Clone)]
pub struct Stay {
    rooms: Vec<RoomCells>,
    driven_mm: Vec<f64>,
    stretch: VecDeque<Step>,
    last: Option<FloorPoint>,
}

#[derive(Debug, Clone, Copy)]
struct Step {
    at: FloorPoint,
    length_mm: f64,
    room: Option<usize>,
}

impl Stay {
    pub fn new(rooms: &[RoomCells]) -> Self {
        Self {
            rooms: rooms.to_vec(),
            driven_mm: vec![0.0; rooms.len()],
            stretch: VecDeque::new(),
            last: None,
        }
    }

    /// Adds a place the robot was at and names the room it works in, once that is clear.
    pub fn visit(&mut self, at: FloorPoint) -> Option<usize> {
        let length_mm = self
            .last
            .replace(at)
            .map_or(0.0, |last| distance(last.distance_squared(at)));
        if length_mm > LONGEST_STEP_MM {
            self.stretch.clear();
            return None;
        }
        if length_mm == 0.0 {
            return None;
        }
        let room = nearest_room(self.rooms.iter(), at);
        if let Some(room) = room {
            self.driven_mm[room] += length_mm;
        }
        self.stretch.push_back(Step {
            at,
            length_mm,
            room,
        });
        while self
            .stretch
            .front()
            .is_some_and(|first| self.stretch_mm() - first.length_mm >= STRETCH_MM)
        {
            self.stretch.pop_front();
        }
        let first = self.stretch.front()?;
        let headway = distance(first.at.distance_squared(at));
        let is_in_room = room.is_some() && self.stretch.iter().all(|step| step.room == room);
        let works = self.stretch_mm() >= STRETCH_MM && headway <= STRETCH_MM * LARGEST_HEADWAY;
        room.filter(|_| is_in_room && works)
    }

    /// The most likely room once the robot has finished. It ends where it worked, and a small room
    /// takes it only a moment.
    pub fn best(&self) -> Option<usize> {
        let room = self.stretch.iter().rev().find_map(|step| step.room)?;
        (self.driven_mm[room] >= SHORTEST_STAY_MM).then_some(room)
    }

    /// A place in the middle of where the robot worked last, always inside the room.
    pub fn place_in(&self, room: usize) -> Option<FloorPoint> {
        let places = self.stretch.iter().filter(|step| step.room == Some(room));
        let (x, y, count) = places.fold((0_i64, 0_i64, 0_i64), |(x, y, count), step| {
            (
                x + i64::from(step.at.x_mm),
                y + i64::from(step.at.y_mm),
                count + 1,
            )
        });
        let middle = FloorPoint {
            x_mm: i32::try_from(x.checked_div(count)?).ok()?,
            y_mm: i32::try_from(y.checked_div(count)?).ok()?,
        };
        self.rooms
            .get(room)?
            .iter()
            .copied()
            .min_by_key(|cell| cell.distance_squared(middle))
    }

    fn stretch_mm(&self) -> f64 {
        self.stretch.iter().map(|step| step.length_mm).sum()
    }
}

/// The room a place lies in, or right beside.
pub fn nearest_room<'a>(
    rooms: impl Iterator<Item = &'a RoomCells>,
    at: FloorPoint,
) -> Option<usize> {
    rooms
        .enumerate()
        .filter_map(|(index, cells)| {
            cells
                .iter()
                .map(|cell| cell.distance_squared(at))
                .min()
                .map(|off| (index, off))
        })
        .filter(|(_, off)| *off <= NEAR_MM * NEAR_MM)
        .min_by_key(|(_, off)| *off)
        .map(|(index, _)| index)
}

#[allow(
    clippy::cast_precision_loss,
    reason = "a step on a floor is far below what a float can hold"
)]
fn distance(squared: i64) -> f64 {
    (squared as f64).sqrt()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn point(x_mm: i32, y_mm: i32) -> FloorPoint {
        FloorPoint { x_mm, y_mm }
    }

    fn room(left: i32, width: i32, height: i32) -> RoomCells {
        (0..height / 100)
            .flat_map(|row| {
                (0..width / 100).map(move |column| point(left + column * 100 + 50, row * 100 + 50))
            })
            .collect()
    }

    fn drive(stay: &mut Stay, corners: &[FloorPoint]) -> Option<usize> {
        corners.windows(2).find_map(|pair| {
            let steps = 1 + i32::try_from(pair[0].distance_squared(pair[1]).isqrt() / 200).ok()?;
            (0..steps).find_map(|step| {
                stay.visit(point(
                    pair[0].x_mm + (pair[1].x_mm - pair[0].x_mm) * step / steps,
                    pair[0].y_mm + (pair[1].y_mm - pair[0].y_mm) * step / steps,
                ))
            })
        })
    }

    fn lanes(left: i32, right: i32, count: i32) -> Vec<FloorPoint> {
        (0..count)
            .flat_map(|lane| {
                let (from, to) = if lane % 2 == 0 {
                    (left, right)
                } else {
                    (right, left)
                };
                [point(from, lane * 300 + 200), point(to, lane * 300 + 200)]
            })
            .collect()
    }

    #[test]
    fn a_room_that_is_only_crossed_is_not_the_one() {
        let mut stay = Stay::new(&[room(0, 6_000, 4_000), room(6_000, 3_000, 3_000)]);
        assert_eq!(
            drive(&mut stay, &[point(100, 2_000), point(6_100, 2_000)]),
            None
        );
        assert_eq!(drive(&mut stay, &lanes(6_200, 8_800, 9)), Some(1));
        let place = stay.place_in(1).expect("place");
        assert!(place.x_mm > 6_500 && place.x_mm < 8_500);
    }

    #[test]
    fn a_few_lanes_are_enough_in_a_part_of_a_large_room() {
        let mut stay = Stay::new(&[room(0, 12_000, 4_000)]);
        assert_eq!(
            drive(&mut stay, &[point(100, 2_000), point(10_000, 2_000)]),
            None,
            "a long way through the room is not work"
        );
        assert_eq!(drive(&mut stay, &lanes(10_000, 11_800, 5)), Some(0));
        let place = stay.place_in(0).expect("place");
        assert!(place.x_mm > 9_500, "the place is where it worked");
    }

    #[test]
    fn a_small_room_counts_once_the_robot_is_done() {
        let mut stay = Stay::new(&[room(0, 6_000, 4_000), room(6_000, 1_200, 1_500)]);
        drive(&mut stay, &[point(3_000, 1_000), point(6_200, 700)]);
        assert_eq!(drive(&mut stay, &lanes(6_200, 7_000, 3)), None);
        assert_eq!(stay.best(), Some(1));
    }

    #[test]
    fn a_robot_that_hardly_moved_was_nowhere() {
        let mut stay = Stay::new(&[room(0, 3_000, 3_000)]);
        drive(&mut stay, &[point(100, 100), point(900, 100)]);
        assert_eq!(stay.best(), None);
    }
}
