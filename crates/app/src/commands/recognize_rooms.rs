use std::collections::BTreeSet;
use std::time::Duration;

use open_robot_domain::{
    FloorPoint, MissionPhase, Position, RobotId, RoomCells, RoomNumber, Run, Stay, nearest_room,
};
use tokio::time::{Instant, sleep};

use crate::commands::{ControlRobot, ControlRobotCommand, TryOutcome, TryRoom, TryRoomCommand};
use crate::dto::parse_robot_id;
use crate::error::AppError;
use crate::ports::{LinkState, RobotSnapshot, RoomTarget};
use crate::queries::known_rooms;
use crate::services::AppServices;
use crate::surveys::Survey;

const LARGEST_NUMBER: u16 = 40;
const MISSES_IN_A_ROW: usize = 6;
const NAMED_MISSES: usize = 2;
const VERSIONS_TRIED: usize = 3;
const POLL: Duration = Duration::from_millis(500);
const RESTS_FOR: Duration = Duration::from_secs(10);
const LONGEST_VISIT: Duration = Duration::from_secs(15 * 60);
const LONGEST_CLEAN: Duration = Duration::from_secs(6 * 60 * 60);
const LONGEST_WAY_HOME: Duration = Duration::from_secs(10 * 60);
const ASKS_AGAIN_AFTER: Duration = Duration::from_secs(30);
const LONGEST_CHARGE: Duration = Duration::from_secs(4 * 60 * 60);
const LONGEST_SILENCE: Duration = Duration::from_secs(60);
const LOW_BATTERY: u8 = 20;
const ENOUGH_BATTERY: u8 = 50;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecognizeRoomsCommand {
    pub robot_id: String,
    pub rooms: Vec<RoomCells>,
    pub thorough: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SurveyEnd {
    Finished,
    Stopped,
    Refused,
    NeedsHelp,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SurveyReport {
    pub end: SurveyEnd,
    pub found: usize,
    pub rooms: usize,
}

/// Finds out which number the robot gave to each room of its map.
///
/// A robot does not list its rooms, so it is sent to the ones its schedule names, or else to one
/// number after another. Where it works
/// tells which room has the number. It is called home at once and the number is kept with the
/// place. Numbers already known for a room are kept, so a survey that was stopped goes on where it
/// ended. One that starts with every room known begins anew. A `thorough` search lets the robot
/// clean every known room to the end, which tells where the room ends.
#[derive(Debug, Clone)]
pub struct RecognizeRooms {
    services: AppServices,
}

struct Walk {
    robot_id: RobotId,
    map_id: String,
    rooms: Vec<RoomCells>,
    numbers: Vec<RoomNumber>,
    told: BTreeSet<u16>,
    thorough: bool,
    done: BTreeSet<u16>,
}

enum Visit {
    Room(FloorPoint, usize, Option<String>),
    Nowhere(Option<String>),
    Refused,
    Over(SurveyEnd),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Step {
    Looking,
    Resting,
    Refused,
}

impl RecognizeRooms {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(&self, command: RecognizeRoomsCommand) -> Result<SurveyReport, AppError> {
        let robot_id = parse_robot_id(&command.robot_id)?;
        let snapshot = self.services.gateway.snapshot(&robot_id).await;
        if snapshot.link != LinkState::Online {
            return Err(AppError::RobotNotConnected(robot_id.as_str().to_owned()));
        }
        let Some(map_id) = snapshot.map_id.clone() else {
            return Err(AppError::NoMap);
        };
        let layout = self
            .services
            .floors
            .layout(&robot_id, Some(&map_id))
            .await?;
        let mut known = self.named_rooms(&robot_id, &snapshot, &map_id).await;
        known.sort_by_key(|(number, _)| *number);
        if command.thorough {
            self.add_found(&mut known, &layout.numbers, &map_id);
            self.put_least_driven_first(&mut known, &robot_id, &map_id)
                .await?;
            if known.is_empty() {
                return Err(AppError::NoRooms);
            }
        }
        let mut walk = Walk {
            robot_id: robot_id.clone(),
            map_id,
            rooms: command.rooms,
            numbers: layout.numbers,
            told: known.iter().map(|(number, _)| *number).collect(),
            thorough: command.thorough,
            done: BTreeSet::new(),
        };
        if !walk.thorough && walk.found() == walk.all() {
            walk.numbers.clear();
        }
        let begun = self.services.surveys.begin(
            &robot_id,
            Survey {
                number: 1,
                found: walk.found(),
                rooms: walk.all(),
                resting: false,
                refused: false,
                thorough: walk.thorough,
            },
        );
        if !begun {
            return Err(AppError::AlreadyRecognizing);
        }
        let end = self.survey(&mut walk, known).await;
        self.services.surveys.stop(robot_id.as_str());
        Ok(SurveyReport {
            end: end?,
            found: walk.found(),
            rooms: walk.all(),
        })
    }

    /// The rooms the robot names on this map. Its schedule was made by a person, so it is trusted
    /// before the rooms of earlier starts, which can be guesses the robot took and gave up.
    async fn named_rooms(
        &self,
        robot_id: &RobotId,
        snapshot: &RobotSnapshot,
        map_id: &str,
    ) -> Vec<(u16, RoomTarget)> {
        let scheduled = snapshot.scheduled_rooms.iter().cloned();
        let on_this_map: Vec<RoomTarget> = scheduled.filter(|room| room.map_id == map_id).collect();
        let rooms = if on_this_map.is_empty() {
            known_rooms(&self.services, robot_id, snapshot)
                .await
                .unwrap_or_default()
        } else {
            on_this_map
        };
        rooms
            .into_iter()
            .filter(|room| room.kind == "rid")
            .filter_map(|room| Some((room.id.parse().ok()?, room)))
            .collect()
    }

    /// Rooms that were found by guessing are as good as the ones the robot names.
    fn add_found(&self, known: &mut Vec<(u16, RoomTarget)>, found: &[RoomNumber], map_id: &str) {
        for room in found {
            if known.iter().all(|(number, _)| *number != room.number) {
                known.push((room.number, guess(room.number, map_id)));
            }
        }
    }

    /// A search that was stopped goes on with the rooms it did not get to.
    async fn put_least_driven_first(
        &self,
        known: &mut [(u16, RoomTarget)],
        robot_id: &RobotId,
        map_id: &str,
    ) -> Result<(), AppError> {
        let runs = self.services.floors.runs(robot_id).await?;
        known.sort_by_key(|(number, _)| {
            runs.iter()
                .filter(|run| run.room == Some(*number) && run.map_id.as_deref() == Some(map_id))
                .map(Run::point_count)
                .sum::<usize>()
        });
        Ok(())
    }

    /// A robot that names rooms is sent to those only. Otherwise the numbers follow from 1 until
    /// every room has one, or until several in a row lead nowhere.
    ///
    /// The robot complains out loud about each refusal. So other versions of the map are only
    /// tried until it takes one, and a robot that refuses rooms it named itself is left alone.
    async fn survey(
        &self,
        walk: &mut Walk,
        known: Vec<(u16, RoomTarget)>,
    ) -> Result<SurveyEnd, AppError> {
        let is_told = !known.is_empty();
        let candidates = if is_told {
            known
        } else {
            (1..=LARGEST_NUMBER)
                .map(|number| (number, guess(number, &walk.map_id)))
                .collect()
        };
        let most_misses = if is_told {
            NAMED_MISSES
        } else {
            MISSES_IN_A_ROW
        };
        let mut misses = 0;
        let mut accepted = None;
        for (tried, (number, room)) in candidates
            .into_iter()
            .filter(|(number, _)| walk.thorough || !walk.has(*number))
            .collect::<Vec<_>>()
            .into_iter()
            .enumerate()
        {
            let gives_up = misses >= most_misses && !(is_told && accepted.is_some());
            if walk.found() == walk.all() || gives_up {
                break;
            }
            if let Err(end) = self.get_ready(&walk.robot_id).await {
                return Ok(end);
            }
            if !self.note(walk, number, Step::Looking) {
                return Ok(SurveyEnd::Stopped);
            }
            let versions = match &accepted {
                Some(version) => vec![Option::clone(version)],
                None => {
                    let most = if is_told || tried == 0 {
                        VERSIONS_TRIED
                    } else {
                        1
                    };
                    self.versions_for(&walk.robot_id, &room, most).await
                }
            };
            let step = match self.visit(walk, room, versions).await? {
                Visit::Room(place, room, version) => {
                    accepted = Some(version);
                    let is_new = walk.add(number, place, room);
                    misses = if is_new { 0 } else { misses + 1 };
                    self.keep(walk).await?;
                    Step::Resting
                }
                Visit::Nowhere(version) => {
                    accepted = Some(version);
                    misses += 1;
                    Step::Resting
                }
                Visit::Refused => {
                    misses += 1;
                    Step::Refused
                }
                Visit::Over(end) => return Ok(end),
            };
            if step == Step::Resting {
                walk.done.insert(number);
            }
            if !self.note(walk, number, step) {
                return Ok(SurveyEnd::Stopped);
            }
            if let Err(end) = self.call_home(&walk.robot_id).await? {
                return Ok(end);
            }
        }
        Ok(if accepted.is_none() && misses > 0 {
            SurveyEnd::Refused
        } else {
            SurveyEnd::Finished
        })
    }

    /// The versions of the map to ask with, beginning with the one the room was named with.
    async fn versions_for(
        &self,
        robot_id: &RobotId,
        room: &RoomTarget,
        most: usize,
    ) -> Vec<Option<String>> {
        let snapshot = self.services.gateway.snapshot(robot_id).await;
        let mut versions: Vec<Option<String>> = Vec::new();
        for version in room.map_version.iter().chain(&snapshot.map_versions) {
            let version = Some(version.clone());
            if !versions.contains(&version) {
                versions.push(version);
            }
        }
        if versions.is_empty() {
            versions.push(None);
        }
        versions.truncate(most);
        versions
    }

    fn note(&self, walk: &Walk, number: u16, step: Step) -> bool {
        self.services.surveys.update(&walk.robot_id, |survey| {
            survey.number = number;
            survey.found = walk.found();
            survey.resting = step == Step::Resting;
            survey.refused = step == Step::Refused;
        })
    }

    async fn keep(&self, walk: &Walk) -> Result<(), AppError> {
        let floors = &self.services.floors;
        let mut layout = floors.layout(&walk.robot_id, Some(&walk.map_id)).await?;
        layout.numbers.clone_from(&walk.numbers);
        floors
            .save_layout(&walk.robot_id, Some(&walk.map_id), &layout)
            .await
    }

    /// Sends the robot to a number and watches where it works.
    async fn visit(
        &self,
        walk: &Walk,
        room: RoomTarget,
        versions: Vec<Option<String>>,
    ) -> Result<Visit, AppError> {
        let outcome = TryRoom::new(self.services.clone())
            .execute(TryRoomCommand {
                robot_id: walk.robot_id.clone(),
                room,
                versions,
            })
            .await?;
        if self.is_stopped(&walk.robot_id) {
            return Ok(Visit::Over(SurveyEnd::Stopped));
        }
        let TryOutcome::SetOff(version) = outcome else {
            return Ok(Visit::Refused);
        };
        let mut stay = Stay::new(&walk.rooms);
        let began = Instant::now();
        let mut idle_since = None;
        let mut found = None;
        let longest = if walk.thorough {
            LONGEST_CLEAN
        } else {
            LONGEST_VISIT
        };
        while (walk.thorough || found.is_none()) && began.elapsed() < longest {
            sleep(POLL).await;
            if self.is_stopped(&walk.robot_id) {
                return Ok(Visit::Over(SurveyEnd::Stopped));
            }
            let snapshot = self.services.gateway.snapshot(&walk.robot_id).await;
            let phase = snapshot.status.map(|status| status.phase);
            if phase == Some(MissionPhase::Cleaning) {
                idle_since = None;
                if let Position::Known(pose) = snapshot.position {
                    found = stay.visit(pose.point()).or(found);
                }
                continue;
            }
            let since = *idle_since.get_or_insert_with(Instant::now);
            if phase == Some(MissionPhase::Stuck) && since.elapsed() >= RESTS_FOR {
                return Ok(Visit::Over(SurveyEnd::NeedsHelp));
            }
            let is_on_its_way = matches!(
                phase,
                Some(MissionPhase::Returning | MissionPhase::Recharging | MissionPhase::Emptying)
            );
            if walk.thorough && is_on_its_way {
                idle_since = None;
                continue;
            }
            let is_offline = snapshot.link != LinkState::Online;
            if since.elapsed()
                >= if is_offline {
                    LONGEST_SILENCE
                } else {
                    RESTS_FOR
                }
            {
                break;
            }
        }
        let room = found.or_else(|| stay.best());
        Ok(room
            .and_then(|room| Some((stay.place_in(room)?, room)))
            .map_or(Visit::Nowhere(version.clone()), |(place, room)| {
                Visit::Room(place, room, version)
            }))
    }

    /// Calls the robot back and waits until it stands on its base. It is asked again when it does
    /// not set off.
    async fn call_home(&self, robot_id: &RobotId) -> Result<Result<(), SurveyEnd>, AppError> {
        let began = Instant::now();
        let mut asked: Option<Instant> = None;
        let mut docked_since = None;
        while began.elapsed() < LONGEST_WAY_HOME {
            if self.is_stopped(robot_id) {
                return Ok(Err(SurveyEnd::Stopped));
            }
            let snapshot = self.services.gateway.snapshot(robot_id).await;
            let is_online = snapshot.link == LinkState::Online;
            let phase = snapshot.status.map(|status| status.phase);
            match phase {
                Some(MissionPhase::Docked) => {
                    let since = *docked_since.get_or_insert_with(Instant::now);
                    if since.elapsed() >= RESTS_FOR {
                        return Ok(Ok(()));
                    }
                }
                Some(MissionPhase::Returning | MissionPhase::Emptying) => {
                    docked_since = None;
                    asked = Some(Instant::now());
                }
                Some(MissionPhase::Stuck)
                    if asked.is_some_and(|at| at.elapsed() >= ASKS_AGAIN_AFTER) =>
                {
                    return Ok(Err(SurveyEnd::NeedsHelp));
                }
                _ if is_online && asked.is_none_or(|at| at.elapsed() >= ASKS_AGAIN_AFTER) => {
                    docked_since = None;
                    ControlRobot::new(self.services.clone())
                        .execute(ControlRobotCommand {
                            robot_id: robot_id.as_str().to_owned(),
                            command: "dock".to_owned(),
                            region_id: None,
                        })
                        .await?;
                    asked = Some(Instant::now());
                }
                _ => {}
            }
            sleep(POLL).await;
        }
        Ok(Err(SurveyEnd::NeedsHelp))
    }

    /// Waits while the robot charges or is out of reach for a moment.
    async fn get_ready(&self, robot_id: &RobotId) -> Result<(), SurveyEnd> {
        let began = Instant::now();
        let mut silent_since = None;
        let mut charges = false;
        while began.elapsed() < LONGEST_CHARGE {
            if self.is_stopped(robot_id) {
                return Err(SurveyEnd::Stopped);
            }
            let snapshot = self.services.gateway.snapshot(robot_id).await;
            let status = snapshot
                .status
                .filter(|_| snapshot.link == LinkState::Online);
            let Some(status) = status else {
                let since = *silent_since.get_or_insert_with(Instant::now);
                if since.elapsed() >= LONGEST_SILENCE {
                    return Err(SurveyEnd::NeedsHelp);
                }
                sleep(POLL).await;
                continue;
            };
            silent_since = None;
            let wanted = if charges { ENOUGH_BATTERY } else { LOW_BATTERY };
            let is_charged = status
                .battery
                .is_none_or(|battery| battery.percent() >= wanted);
            if is_charged && status.phase == MissionPhase::Docked {
                return Ok(());
            }
            charges = !is_charged;
            if status.phase == MissionPhase::Stuck {
                return Err(SurveyEnd::NeedsHelp);
            }
            sleep(POLL).await;
        }
        Err(SurveyEnd::NeedsHelp)
    }

    fn is_stopped(&self, robot_id: &RobotId) -> bool {
        self.services.surveys.get(robot_id).is_none()
    }
}

impl Walk {
    fn has(&self, number: u16) -> bool {
        self.numbers.iter().any(|room| room.number == number)
    }

    /// How many rooms there are to find: the robot's own when it names them, or else the app's.
    fn all(&self) -> usize {
        if self.told.is_empty() {
            self.rooms.len()
        } else {
            self.told.len()
        }
    }

    fn found(&self) -> usize {
        if self.thorough {
            return self.done.len();
        }
        if !self.told.is_empty() {
            return self.told.iter().filter(|number| self.has(**number)).count();
        }
        let rooms: BTreeSet<usize> = self
            .numbers
            .iter()
            .filter_map(|room| nearest_room(self.rooms.iter(), room.place))
            .collect();
        rooms.len()
    }

    /// Keeps a number and tells whether its room had none. A room can have several, because the
    /// robot may divide a space the app does not.
    fn add(&mut self, number: u16, place: FloorPoint, room: usize) -> bool {
        self.numbers.retain(|known| known.number != number);
        let is_new = self
            .numbers
            .iter()
            .all(|known| nearest_room(self.rooms.iter(), known.place) != Some(room));
        self.numbers.push(RoomNumber { place, number });
        is_new
    }
}

/// A room that may not exist.
fn guess(number: u16, map_id: &str) -> RoomTarget {
    RoomTarget {
        id: number.to_string(),
        name: format!("Room {number}"),
        kind: "rid".to_owned(),
        map_id: map_id.to_owned(),
        map_version: None,
    }
}
