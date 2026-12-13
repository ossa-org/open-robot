use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};

use open_robot_domain::RobotId;

/// How far a robot is with looking for its rooms.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Survey {
    pub number: u16,
    pub found: usize,
    pub rooms: usize,
    pub resting: bool,
    pub refused: bool,
    pub thorough: bool,
}

/// The robots that look for their rooms now. They are forgotten when the app quits.
#[derive(Debug, Default)]
pub struct Surveys {
    running: Mutex<HashMap<String, Survey>>,
}

impl Surveys {
    pub fn get(&self, robot_id: &RobotId) -> Option<Survey> {
        self.lock().get(robot_id.as_str()).copied()
    }

    /// Ends the survey of a robot. Whoever steers the robot by hand does this first.
    pub fn stop(&self, robot_id: &str) {
        self.lock().remove(robot_id);
    }

    /// Returns false when this robot already looks for its rooms.
    pub(crate) fn begin(&self, robot_id: &RobotId, survey: Survey) -> bool {
        let mut running = self.lock();
        let is_new = !running.contains_key(robot_id.as_str());
        if is_new {
            running.insert(robot_id.as_str().to_owned(), survey);
        }
        is_new
    }

    /// Returns false when the survey was stopped in the meantime.
    pub(crate) fn update(&self, robot_id: &RobotId, change: impl FnOnce(&mut Survey)) -> bool {
        self.lock().get_mut(robot_id.as_str()).map(change).is_some()
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, Survey>> {
        self.running.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
