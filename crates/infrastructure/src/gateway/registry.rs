use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use open_robot_app::{
    AppError, CommandOutcome, CommandRequest, LinkState, ReportedField, RobotGatewayPort,
    RobotSnapshot, SettingChange, TrafficEntry,
};
use open_robot_domain::{Robot, RobotId, RobotPassword};
use tokio::sync::{Mutex, broadcast, mpsc, oneshot, watch};
use tokio::task::JoinHandle;
use tokio::time::{Instant, timeout};

use super::log::SessionLog;
use super::session::{Attempt, Order, Request, Session, SharedTwin};
use super::traffic::Traffic;
use super::transport::{Dialer, TlsDialer};

const READY_TIMEOUT: Duration = Duration::from_secs(20);
const CLOSE_TIMEOUT: Duration = Duration::from_secs(2);

struct SessionHandle {
    orders: mpsc::Sender<Order>,
    twin: SharedTwin,
    attempt: watch::Receiver<Attempt>,
    task: JoinHandle<()>,
}

/// One session per robot over the local MQTT protocol.
#[derive(Clone)]
pub struct MqttRobotGateway {
    sessions: Arc<Mutex<HashMap<String, SessionHandle>>>,
    changes: broadcast::Sender<RobotId>,
    dialer: Arc<dyn Dialer>,
    log: Arc<SessionLog>,
    traffic: Arc<Mutex<HashMap<String, Traffic>>>,
}

impl std::fmt::Debug for MqttRobotGateway {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("MqttRobotGateway")
            .finish_non_exhaustive()
    }
}

impl MqttRobotGateway {
    pub fn with_log(log: Arc<SessionLog>) -> Self {
        Self::assemble(Arc::new(TlsDialer), log)
    }

    pub(super) fn assemble(dialer: Arc<dyn Dialer>, log: Arc<SessionLog>) -> Self {
        let (changes, _) = broadcast::channel(256);
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            changes,
            dialer,
            log,
            traffic: Arc::default(),
        }
    }

    async fn order(
        &self,
        robot_id: &RobotId,
        request: Request,
    ) -> Result<CommandOutcome, AppError> {
        let not_connected = || AppError::RobotNotConnected(robot_id.as_str().to_owned());
        let orders = self
            .sessions
            .lock()
            .await
            .get(robot_id.as_str())
            .map(|session| session.orders.clone())
            .ok_or_else(not_connected)?;
        let (reply, answer) = oneshot::channel();
        orders
            .send(Order { request, reply })
            .await
            .map_err(|_| not_connected())?;
        answer.await.map_err(|_| not_connected())?
    }

    async fn twin(&self, robot_id: &RobotId) -> Option<SharedTwin> {
        self.sessions
            .lock()
            .await
            .get(robot_id.as_str())
            .map(|session| session.twin.clone())
    }

    fn open(&self, robot: &Robot, password: &RobotPassword, traffic: Traffic) -> SessionHandle {
        let (orders, orders_rx) = mpsc::channel(8);
        let (attempt_tx, attempt) = watch::channel(Attempt::Running);
        let twin = SharedTwin::new();
        {
            let mut twin = twin.lock();
            twin.link = LinkState::Connecting;
            twin.remember_maps(self.log.listed_maps(robot.id.as_str()));
        }
        let session = Session {
            robot_id: robot.id.clone(),
            address: robot.address,
            password: password.clone(),
            dialer: self.dialer.clone(),
            twin: twin.clone(),
            orders: orders_rx,
            attempt: attempt_tx,
            changes: self.changes.clone(),
            log: self.log.clone(),
            traffic,
        };
        SessionHandle {
            orders,
            twin,
            attempt,
            task: tokio::spawn(session.run()),
        }
    }
}

impl SessionHandle {
    /// Closing the order channel asks the session to say goodbye to the robot.
    async fn close(self) {
        drop(self.orders);
        let abort = self.task.abort_handle();
        if timeout(CLOSE_TIMEOUT, self.task).await.is_err() {
            abort.abort();
        }
    }
}

#[async_trait]
impl RobotGatewayPort for MqttRobotGateway {
    async fn connect(&self, robot: &Robot, password: &RobotPassword) -> Result<(), AppError> {
        let traffic = self
            .traffic
            .lock()
            .await
            .entry(robot.id.as_str().to_owned())
            .or_default()
            .clone();
        let mut attempt = {
            let mut sessions = self.sessions.lock().await;
            let key = robot.id.as_str();
            let reusable = sessions.get(key).is_some_and(|session| {
                !session.task.is_finished()
                    && !matches!(*session.attempt.borrow(), Attempt::Failed(_))
            });
            if !reusable {
                if let Some(old) = sessions.remove(key) {
                    old.close().await;
                }
                sessions.insert(key.to_owned(), self.open(robot, password, traffic));
            }
            match sessions.get(key) {
                Some(session) => session.attempt.clone(),
                None => return Err(AppError::Unreachable("no session".to_owned())),
            }
        };
        let _ = self.changes.send(robot.id.clone());

        let settled = timeout(
            READY_TIMEOUT,
            attempt.wait_for(|attempt| *attempt != Attempt::Running),
        )
        .await;
        match settled {
            Ok(Ok(attempt)) => match &*attempt {
                Attempt::Failed(error) => Err(error.clone()),
                Attempt::Ready | Attempt::Running => Ok(()),
            },
            Ok(Err(_)) => Err(AppError::Gateway("the session was closed".to_owned())),
            Err(_) => Err(AppError::Gateway("the robot sent no state".to_owned())),
        }
    }

    async fn disconnect(&self, robot_id: &RobotId) -> Result<(), AppError> {
        let session = self.sessions.lock().await.remove(robot_id.as_str());
        if let Some(session) = session {
            session.close().await;
            let _ = self.changes.send(robot_id.clone());
        }
        Ok(())
    }

    async fn snapshot(&self, robot_id: &RobotId) -> RobotSnapshot {
        match self.twin(robot_id).await {
            Some(twin) => twin.lock().snapshot(Instant::now()),
            None => RobotSnapshot::default(),
        }
    }

    async fn reported(&self, robot_id: &RobotId) -> Vec<ReportedField> {
        match self.twin(robot_id).await {
            Some(twin) => twin.lock().shadow().fields(),
            None => Vec::new(),
        }
    }

    async fn traffic(&self, robot_id: &RobotId, after: u64) -> Vec<TrafficEntry> {
        self.traffic
            .lock()
            .await
            .get(robot_id.as_str())
            .map(|traffic| traffic.after(after))
            .unwrap_or_default()
    }

    async fn send(
        &self,
        robot_id: &RobotId,
        request: CommandRequest,
    ) -> Result<CommandOutcome, AppError> {
        self.order(robot_id, Request::Command(request)).await
    }

    async fn change_setting(
        &self,
        robot_id: &RobotId,
        change: SettingChange,
    ) -> Result<CommandOutcome, AppError> {
        self.order(robot_id, Request::Setting(change)).await
    }

    fn subscribe(&self) -> broadcast::Receiver<RobotId> {
        self.changes.subscribe()
    }
}
