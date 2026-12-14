use std::collections::BTreeMap;
use std::sync::Arc;

use async_trait::async_trait;
use open_home_plugin::protocol::{Act, Action, Failure, FailureCode, Thing};
use open_home_plugin::{App, Home};
use open_robot_api::{ApiError, Follower, Request, answer, release_robots};
use open_robot_app::{
    AppServices, ConnectRobot, ConnectRobotCommand, GetDashboard, GetDashboardQuery,
};
use open_robot_domain::{RobotCommand, RobotId};
use serde_json::Value;
use tokio::sync::{Mutex, broadcast};

use crate::Pictures;
use crate::thing::{CLEAN_ROOM, ROOM, describe};

const CHANGES_KEPT: usize = 256;

/// The robots, and what the home was told about them last.
pub struct RobotPlugin {
    home: Home,
    services: AppServices,
    pictures: Pictures,
    shown: Mutex<BTreeMap<String, Thing>>,
    changes: broadcast::Sender<String>,
}

impl std::fmt::Debug for RobotPlugin {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("RobotPlugin")
            .finish_non_exhaustive()
    }
}

impl RobotPlugin {
    /// Shows every robot, connects to it, and keeps both up to date from here on.
    pub async fn start(home: Home, services: AppServices, pictures: Pictures) -> Arc<Self> {
        let mut follower = Follower::new(services.clone());
        let plugin = Arc::new(Self {
            home,
            services,
            pictures,
            shown: Mutex::default(),
            changes: broadcast::channel(CHANGES_KEPT).0,
        });
        let following = plugin.clone();
        tokio::spawn(async move {
            while let Some(robots) = follower.next().await {
                for robot_id in robots {
                    following.show(&robot_id).await;
                    let _ = following.changes.send(robot_id.to_string());
                }
                following.count().await;
            }
        });
        plugin.refresh().await;
        plugin
    }

    /// Ids of robots, each time one of them changes.
    pub fn changes(&self) -> broadcast::Receiver<String> {
        self.changes.subscribe()
    }

    /// Answers a request of the view. Rights were checked before.
    pub async fn answer(&self, request: Request) -> Result<Value, ApiError> {
        let changes_the_list = matches!(
            request,
            Request::PairRobot { .. } | Request::RenameRobot { .. } | Request::ForgetRobot { .. }
        );
        let arranged = match &request {
            Request::SaveLayout { robot_id, .. } => RobotId::parse(robot_id).ok(),
            _ => None,
        };
        let answer = answer(&self.services, request).await;
        if let Some(robot_id) = arranged {
            self.show(&robot_id).await;
        }
        if changes_the_list && answer.is_ok() {
            self.refresh().await;
        }
        answer
    }

    /// Makes the home show exactly the robots that are paired, and connects to them.
    async fn refresh(&self) {
        let robots = match self.services.robots.list().await {
            Ok(robots) => robots,
            Err(error) => {
                tracing::warn!(%error, "the robots could not be read");
                return;
            }
        };
        let gone: Vec<_> = {
            let mut shown = self.shown.lock().await;
            let is_gone = |id: &String| !robots.iter().any(|robot| robot.id.as_str() == id);
            let gone: Vec<_> = shown.keys().filter(|id| is_gone(id)).cloned().collect();
            for id in &gone {
                shown.remove(id);
            }
            gone
        };
        for id in gone {
            report(self.home.remove(&id).await);
        }
        for robot in robots {
            self.show(&robot.id).await;
            let connect = ConnectRobot::new(self.services.clone());
            tokio::spawn(async move {
                let robot_id = robot.id.to_string();
                let connected = connect.execute(ConnectRobotCommand { robot_id }).await;
                if let Err(error) = connected {
                    tracing::warn!(error = %error.cause(), "a robot is not connected");
                }
            });
        }
        self.count().await;
    }

    /// Tells the home about a robot when something about it is new.
    async fn show(&self, robot_id: &RobotId) {
        let query = GetDashboardQuery {
            robot_id: robot_id.to_string(),
        };
        let Ok(dashboard) = GetDashboard::new(self.services.clone())
            .execute(query)
            .await
        else {
            return;
        };
        let thing = describe(&dashboard, &self.pictures);
        let mut shown = self.shown.lock().await;
        if shown.get(robot_id.as_str()) != Some(&thing) {
            report(self.home.put(&thing).await);
            shown.insert(robot_id.to_string(), thing);
        }
    }

    async fn count(&self) {
        let (all, available) = {
            let shown = self.shown.lock().await;
            let available = shown.values().filter(|thing| thing.available).count();
            (shown.len(), available)
        };
        for (name, count) in [("robots", all), ("robots_connected", available)] {
            let count = u32::try_from(count).unwrap_or(u32::MAX);
            report(self.home.measure(name, count.into()).await);
        }
    }
}

fn report(told: Result<(), Failure>) {
    if let Err(error) = told {
        tracing::warn!(%error, "the home was not told");
    }
}

#[async_trait]
impl App for RobotPlugin {
    async fn act(&self, act: Act) -> Result<Value, Failure> {
        let Action::Call { action, input } = act.action else {
            return Err(Failure::new(
                FailureCode::NotFound,
                "a robot has nothing to write",
            ));
        };
        let (command, region_id) = if action == CLEAN_ROOM {
            let room = input.get(ROOM).and_then(Value::as_str).map(str::to_owned);
            (RobotCommand::Start.name().to_owned(), room)
        } else {
            (action, None)
        };
        let request = Request::ControlRobot {
            robot_id: act.thing,
            command,
            region_id,
        };
        match self.answer(request).await {
            Ok(Value::Bool(false)) => Err(Failure::new(
                FailureCode::TimedOut,
                "the robot didn’t respond",
            )),
            Ok(_) => Ok(Value::Null),
            Err(error) => Err(failure(&error)),
        }
    }

    async fn reload(&self) {
        release_robots(&self.services).await;
        self.refresh().await;
    }

    async fn stop(&self) {
        release_robots(&self.services).await;
    }
}

/// The failure of a request in the words of the home.
pub fn failure(error: &ApiError) -> Failure {
    let code = match error.code {
        "unreachable" | "not-connected" | "needs-pairing" => FailureCode::Unavailable,
        _ => FailureCode::Failed,
    };
    Failure::new(code, error.message.clone())
}
