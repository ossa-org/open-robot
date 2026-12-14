use std::collections::BTreeSet;

use open_robot_app::{AppServices, FloorRecorder};
use open_robot_domain::RobotId;
use tokio::sync::broadcast::Receiver;
use tokio::sync::broadcast::error::{RecvError, TryRecvError};

/// Records what robots report.
#[derive(Debug)]
pub struct Follower {
    recorder: FloorRecorder,
    changes: Receiver<RobotId>,
}

impl Follower {
    pub fn new(services: AppServices) -> Self {
        Self {
            changes: services.gateway.subscribe(),
            recorder: FloorRecorder::new(services),
        }
    }

    /// Waits for reports, records them and returns the robots that changed, or nothing once there
    /// will be no more.
    ///
    /// A burst of reports becomes one update per robot. Falling behind loses nothing but
    /// duplicates, because every update reads the latest snapshot.
    pub async fn next(&mut self) -> Option<Vec<RobotId>> {
        let mut robots = BTreeSet::new();
        match self.changes.recv().await {
            Ok(robot_id) => {
                robots.insert(robot_id);
            }
            Err(RecvError::Lagged(_)) => {}
            Err(RecvError::Closed) => return None,
        }
        loop {
            match self.changes.try_recv() {
                Ok(robot_id) => {
                    robots.insert(robot_id);
                }
                Err(TryRecvError::Lagged(_)) => {}
                Err(TryRecvError::Empty | TryRecvError::Closed) => break,
            }
        }
        for robot_id in &robots {
            if let Err(error) = self.recorder.observe(robot_id).await {
                tracing::warn!(%error, "run was not recorded");
            }
        }
        Some(robots.into_iter().collect())
    }
}

/// Says goodbye to every robot, which frees its only local connection right away.
pub async fn release_robots(services: &AppServices) {
    for robot in services.robots.list().await.unwrap_or_default() {
        services.surveys.stop(robot.id.as_str());
        if let Err(error) = services.gateway.disconnect(&robot.id).await {
            tracing::warn!(%error, "a robot was not released");
        }
    }
}
