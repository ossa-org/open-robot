use std::collections::HashMap;

use open_roomba_domain::{FloorPoint, RobotId};

use crate::error::AppError;
use crate::ports::RoomTarget;
use crate::services::AppServices;

/// Points between two writes. At the recorded spacing this is about a metre of floor.
const SAVE_EVERY_POINTS: usize = 25;

#[derive(Debug)]
struct Recording {
    mission_id: String,
    earlier: Vec<Vec<FloorPoint>>,
    saved_points: usize,
}

/// Writes runs and rooms to the store while robots report them.
#[derive(Debug)]
pub struct FloorRecorder {
    services: AppServices,
    recordings: HashMap<String, Recording>,
    rooms: HashMap<String, Vec<RoomTarget>>,
}

impl FloorRecorder {
    pub fn new(services: AppServices) -> Self {
        Self {
            services,
            recordings: HashMap::new(),
            rooms: HashMap::new(),
        }
    }

    /// Looks at the robot's latest snapshot and stores what is new in it.
    pub async fn observe(&mut self, robot_id: &RobotId) -> Result<(), AppError> {
        let snapshot = self.services.gateway.snapshot(robot_id).await;
        let key = robot_id.as_str().to_owned();

        if !snapshot.rooms.is_empty() && self.rooms.get(&key) != Some(&snapshot.rooms) {
            self.services
                .floors
                .save_rooms(robot_id, &snapshot.rooms)
                .await?;
            self.rooms.insert(key.clone(), snapshot.rooms.clone());
        }

        let Some(run) = snapshot.run else {
            return Ok(());
        };
        let points = run.point_count();
        let restarted = self.recordings.get(&key).is_none_or(|recording| {
            recording.mission_id != run.mission_id || points < recording.saved_points
        });
        if restarted {
            let earlier = self
                .services
                .floors
                .runs(robot_id)
                .await?
                .into_iter()
                .find(|stored| stored.mission_id == run.mission_id && stored.map_id == run.map_id)
                .map(|stored| stored.segments)
                .unwrap_or_default();
            self.recordings.insert(
                key.clone(),
                Recording {
                    mission_id: run.mission_id.clone(),
                    earlier,
                    saved_points: 0,
                },
            );
        }
        let Some(recording) = self.recordings.get_mut(&key) else {
            return Ok(());
        };

        let finished = snapshot
            .status
            .is_none_or(|status| !status.phase.is_driving());
        let fresh = points.saturating_sub(recording.saved_points);
        if fresh == 0 || (fresh < SAVE_EVERY_POINTS && !finished) {
            return Ok(());
        }
        let mut stored = run;
        stored.segments = recording
            .earlier
            .iter()
            .cloned()
            .chain(stored.segments)
            .collect();
        self.services.floors.save_run(robot_id, &stored).await?;
        recording.saved_points = points;
        Ok(())
    }
}
