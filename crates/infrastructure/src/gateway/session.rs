use std::collections::{HashMap, HashSet};
use std::net::Ipv4Addr;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use mqttbytes::v4::Packet;
use open_roomba_app::{
    AppError, CommandOutcome, CommandRequest, LinkState, LinkTrouble, SettingChange, TrafficSource,
};
use open_roomba_domain::{RobotId, RobotPassword};
use serde_json::{Value, json};
use tokio::sync::{broadcast, mpsc, oneshot, watch};
use tokio::time::{Instant, MissedTickBehavior, interval, sleep, sleep_until, timeout};

use super::log::SessionLog;
use super::protocol::{
    COMMAND_TOPIC, POSITION_REPLY_TOPIC, POSITION_REQUEST_TOPIC, PositionReply, RobotEvent,
    SETTING_TOPIC, command_payload, position_request, read_event, setting_payload,
};
use super::settings;
use super::traffic::Traffic;
use super::transport::Dialer;
use super::twin::Twin;
use super::wire::MqttWire;

const OPEN_TIMEOUT: Duration = Duration::from_secs(12);
const KEEP_ALIVE_SECS: u16 = 30;
const PING_EVERY: Duration = Duration::from_secs(15);
const SILENCE_LIMIT: Duration = Duration::from_secs(45);
const POSITION_EVERY: Duration = Duration::from_secs(1);
const IDLE_POSITION_EVERY: Duration = Duration::from_secs(15);
const STALLED_POSITION_EVERY: Duration = Duration::from_secs(30);
const POSITION_FRESH_FOR: Duration = Duration::from_secs(5);
const ANSWER_TIMEOUT: Duration = Duration::from_secs(4);
const RETRY_FIRST: Duration = Duration::from_secs(1);
const RETRY_LAST: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Request {
    Command(CommandRequest),
    Setting(SettingChange),
}

impl Request {
    fn name(&self) -> &str {
        match self {
            Self::Command(request) => request.command.name(),
            Self::Setting(change) => &change.id,
        }
    }
}

const SESSION_STEPS: [&str; 6] = [
    "connected",
    "closed",
    "error",
    "accepted",
    "ignored",
    "refused",
];

pub struct Order {
    pub request: Request,
    pub reply: oneshot::Sender<Result<CommandOutcome, AppError>>,
}

struct PendingOrder {
    request: Request,
    time: u64,
    sent_at: Instant,
    deadline: Instant,
    reply: oneshot::Sender<Result<CommandOutcome, AppError>>,
}

/// What the rest of the app can see of a running session.
#[derive(Clone)]
pub struct SharedTwin(Arc<Mutex<Twin>>);

impl SharedTwin {
    pub fn new() -> Self {
        Self(Arc::new(Mutex::new(Twin::default())))
    }

    pub fn lock(&self) -> MutexGuard<'_, Twin> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// How the latest connection attempt went.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Attempt {
    Running,
    Ready,
    Failed(AppError),
}

/// What the log already says, so that only changes are written.
#[derive(Default)]
struct Logged {
    mission: Value,
    position: Value,
    battery: Value,
    asking: bool,
    unreadable: HashSet<String>,
}

/// Keeps one robot connected until its order channel closes or it refuses the password.
pub struct Session {
    pub robot_id: RobotId,
    pub address: Ipv4Addr,
    pub password: RobotPassword,
    pub dialer: Arc<dyn Dialer>,
    pub twin: SharedTwin,
    pub orders: mpsc::Receiver<Order>,
    pub attempt: watch::Sender<Attempt>,
    pub changes: broadcast::Sender<RobotId>,
    pub log: Arc<SessionLog>,
    pub traffic: Traffic,
}

enum Ending {
    Asked,
    Broken(AppError),
}

impl Session {
    pub async fn run(mut self) {
        let mut pause = RETRY_FIRST;
        let mut last_error = None;
        loop {
            let error = match self.open().await {
                Ok(wire) => {
                    pause = RETRY_FIRST;
                    last_error = None;
                    match self.talk(wire).await {
                        Ending::Asked => {
                            self.record("closed", json!({}));
                            return;
                        }
                        Ending::Broken(error) => error,
                    }
                }
                Err(error) => error,
            };
            if last_error.as_ref() != Some(&error) {
                self.record(
                    "error",
                    json!({ "message": error.cause(), "address": self.address.to_string() }),
                );
                last_error = Some(error.clone());
            }
            let rejected = error == AppError::PasswordRejected;
            self.twin.lock().trouble = match &error {
                _ if rejected => None,
                AppError::Unreachable(_) => Some(LinkTrouble::Absent),
                _ => Some(LinkTrouble::Refusing),
            };
            self.set_link(if rejected {
                LinkState::Rejected
            } else {
                LinkState::Retrying
            });
            self.attempt.send_replace(Attempt::Failed(error));
            if rejected || !self.rest(pause).await {
                return;
            }
            pause = (pause * 2).min(RETRY_LAST);
        }
    }

    /// Waits before the next attempt and turns away orders in the meantime.
    async fn rest(&mut self, pause: Duration) -> bool {
        let wake = sleep(pause);
        tokio::pin!(wake);
        loop {
            tokio::select! {
                () = &mut wake => return true,
                order = self.orders.recv() => match order {
                    Some(order) => {
                        self.record("refused", json!({ "command": order.request.name() }));
                        let _ = order.reply.send(Err(self.not_connected()));
                    }
                    None => return false,
                },
            }
        }
    }

    async fn open(&mut self) -> Result<MqttWire, AppError> {
        timeout(OPEN_TIMEOUT, async {
            let stream = self.dialer.dial(self.address).await?;
            let mut wire = MqttWire::login(
                stream,
                self.robot_id.as_str(),
                self.password.expose(),
                KEEP_ALIVE_SECS,
            )
            .await?;
            wire.subscribe(POSITION_REPLY_TOPIC).await?;
            Ok(wire)
        })
        .await
        .unwrap_or_else(|_| {
            Err(AppError::Unreachable(
                "no answer while connecting".to_owned(),
            ))
        })
    }

    async fn talk(&mut self, mut wire: MqttWire) -> Ending {
        {
            let mut twin = self.twin.lock();
            twin.begin_session();
            twin.trouble = None;
        }
        self.set_link(LinkState::Online);
        self.record("connected", json!({ "address": self.address.to_string() }));

        let mut ping = interval(PING_EVERY);
        ping.set_missed_tick_behavior(MissedTickBehavior::Delay);
        let mut next_position = Instant::now();
        let mut request_id: u32 = 0;
        let mut asked = HashMap::new();
        let mut last_heard = Instant::now();
        let mut last_order_time = 0;
        let mut pending: Option<PendingOrder> = None;
        let mut logged = Logged::default();

        let ending = loop {
            let (asking, driving, stalled) = {
                let twin = self.twin.lock();
                (
                    twin.wants_position_requests(),
                    twin.phase().is_driving(),
                    twin.position_stalled(),
                )
            };
            if asking != logged.asking {
                logged.asking = asking;
                self.record("position_requests", json!({ "asking": asking }));
            }
            let answer_by = pending.as_ref().map(|order| order.deadline);
            let step: Result<(), AppError> = tokio::select! {
                biased;
                order = self.orders.recv(), if pending.is_none() => match order {
                    None => break Ending::Asked,
                    Some(order) => {
                        last_order_time = epoch_secs().max(last_order_time + 1);
                        let sent = self.send_order(&mut wire, &order.request, last_order_time).await;
                        match sent {
                            Ok(()) => {
                                pending = Some(PendingOrder {
                                    request: order.request,
                                    time: last_order_time,
                                    sent_at: Instant::now(),
                                    deadline: Instant::now() + ANSWER_TIMEOUT,
                                    reply: order.reply,
                                });
                                Ok(())
                            }
                            Err(error) => {
                                let _ = order.reply.send(Err(error.clone()));
                                Err(error)
                            }
                        }
                    }
                },
                () = sleep_until(answer_by.unwrap_or_else(Instant::now)), if answer_by.is_some() => {
                    if let Some(order) = pending.take() {
                        self.record("ignored", json!({ "command": order.request.name() }));
                        let _ = order.reply.send(Ok(CommandOutcome::Ignored));
                    }
                    Ok(())
                }
                _ = ping.tick() => {
                    if last_heard.elapsed() > SILENCE_LIMIT {
                        Err(AppError::Unreachable("the robot went silent".to_owned()))
                    } else {
                        wire.ping().await
                    }
                }
                () = sleep_until(next_position), if asking => {
                    next_position = Instant::now()
                        + match (stalled, driving) {
                            (true, _) => STALLED_POSITION_EVERY,
                            (false, true) => POSITION_EVERY,
                            (false, false) => IDLE_POSITION_EVERY,
                        };
                    request_id = request_id.wrapping_add(1);
                    let id = format!("{request_id:08x}");
                    asked.retain(|_, sent_at: &mut Instant| {
                        sent_at.elapsed() < POSITION_FRESH_FOR
                    });
                    asked.insert(id.clone(), Instant::now());
                    self.twin.lock().note_position_request();
                    self.publish(&mut wire, POSITION_REQUEST_TOPIC, position_request(&id)).await
                }
                packet = wire.next() => match packet {
                    Ok(packet) => {
                        last_heard = Instant::now();
                        if let Packet::Publish(message) = packet {
                            self.traffic.add(
                                TrafficSource::Received,
                                &message.topic,
                                &String::from_utf8_lossy(&message.payload),
                                &self.password,
                            );
                            let event = read_event(&message.topic, &message.payload);
                            let was_driving = driving;
                            if let RobotEvent::Position(reply) = &event {
                                if stalled {
                                    next_position = Instant::now() + POSITION_EVERY;
                                }
                                if is_late(reply, &asked) {
                                    self.twin.lock().note_position_answer();
                                    continue;
                                }
                            }
                            if event == RobotEvent::Other
                                && logged.unreadable.insert(message.topic.clone())
                            {
                                self.record(
                                    "unreadable",
                                    json!({ "topic": message.topic, "bytes": message.payload.len() }),
                                );
                            }
                            self.hear(event, &mut pending, &mut logged);
                            if !was_driving && self.twin.lock().phase().is_driving() {
                                next_position = Instant::now();
                            }
                        }
                        Ok(())
                    }
                    Err(error) => Err(error),
                },
            };
            if let Err(error) = step {
                break Ending::Broken(error);
            }
        };

        if let Some(order) = pending {
            let _ = order.reply.send(Err(self.not_connected()));
        }
        if matches!(ending, Ending::Asked) {
            wire.close().await;
        }
        ending
    }

    async fn publish(
        &self,
        wire: &mut MqttWire,
        topic: &str,
        payload: String,
    ) -> Result<(), AppError> {
        self.traffic
            .add(TrafficSource::Sent, topic, &payload, &self.password);
        wire.publish(topic, payload).await
    }

    async fn send_order(
        &self,
        wire: &mut MqttWire,
        request: &Request,
        time: u64,
    ) -> Result<(), AppError> {
        let request = match request {
            Request::Command(request) => request,
            Request::Setting(change) => {
                let patch = settings::patch(&change.id, &change.value)
                    .ok_or_else(|| AppError::UnknownSetting(change.id.clone()))?;
                self.record("setting", patch.clone());
                return self
                    .publish(wire, SETTING_TOPIC, setting_payload(&patch))
                    .await;
            }
        };
        let map = request
            .room
            .as_ref()
            .and_then(|room| self.twin.lock().map_for(room));
        let payload = command_payload(request, map.as_ref(), time);
        self.record("cmd", payload.clone());
        self.publish(wire, COMMAND_TOPIC, payload.to_string()).await
    }

    fn hear(&self, event: RobotEvent, pending: &mut Option<PendingOrder>, logged: &mut Logged) {
        if event == RobotEvent::Other {
            return;
        }
        let position = match &event {
            RobotEvent::Position(reply) => Some(json!({
                "known": reply.pose.is_some(),
                "map": reply.map.as_ref().map(|map| &map.id),
                "version": reply.map.as_ref().map(|map| &map.version),
            })),
            _ => None,
        };
        let (view, surroundings, accepted, ready) = {
            let mut twin = self.twin.lock();
            twin.apply(event, Instant::now(), epoch_secs());
            let shadow = twin.shadow();
            let accepted = pending.as_ref().is_some_and(|order| match &order.request {
                Request::Command(request) => {
                    shadow.last_command() == Some((request.command.name(), order.time))
                }
                Request::Setting(change) => shadow
                    .settings()
                    .iter()
                    .any(|setting| setting.id == change.id && setting.value == change.value),
            });
            let mut surroundings = shadow.surroundings();
            surroundings["position"] = json!(format!("{:?}", twin.position()));
            (
                shadow.mission_view(),
                surroundings,
                accepted,
                shadow.has_mission(),
            )
        };
        if let Some(position) = position
            && position != logged.position
        {
            self.record("position", position.clone());
            logged.position = position;
        }
        let battery = surroundings["batPct"].clone();
        if !battery.is_null() && battery != logged.battery {
            self.record("battery", json!({ "percent": battery }));
            logged.battery = battery;
        }
        if view != logged.mission {
            let mut detail = view.clone();
            detail["surroundings"] = surroundings;
            self.record("state", detail);
            logged.mission = view;
        }
        if accepted && let Some(order) = pending.take() {
            self.record(
                "accepted",
                json!({ "command": order.request.name(), "ms": order.sent_at.elapsed().as_millis() as u64 }),
            );
            let _ = order.reply.send(Ok(CommandOutcome::Accepted));
        }
        if ready {
            self.attempt.send_if_modified(|attempt| {
                let changed = *attempt != Attempt::Ready;
                *attempt = Attempt::Ready;
                changed
            });
        }
        let _ = self.changes.send(self.robot_id.clone());
    }

    fn set_link(&self, link: LinkState) {
        self.twin.lock().link = link;
        let _ = self.changes.send(self.robot_id.clone());
    }

    fn not_connected(&self) -> AppError {
        AppError::RobotNotConnected(self.robot_id.as_str().to_owned())
    }

    /// Steps of the session also go to the live view. The rest repeats what a message says.
    fn record(&self, event: &str, detail: Value) {
        if SESSION_STEPS.contains(&event) {
            self.traffic.add(
                TrafficSource::Session,
                event,
                &detail.to_string(),
                &self.password,
            );
        }
        self.log.record(self.robot_id.as_str(), event, detail);
    }
}

/// A robot can hold answers back for a minute and then send them all at once. Those
/// say where it was, not where it is.
fn is_late(reply: &PositionReply, asked: &HashMap<String, Instant>) -> bool {
    reply.request.as_ref().is_some_and(|id| {
        asked
            .get(id)
            .is_none_or(|sent_at| sent_at.elapsed() > POSITION_FRESH_FOR)
    })
}

fn epoch_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0)
}
