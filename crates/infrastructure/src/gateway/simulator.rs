//! A scripted robot that speaks MQTT over an in-memory stream.

use std::collections::VecDeque;
use std::net::Ipv4Addr;
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use bytes::BytesMut;
use mqttbytes::QoS;
use mqttbytes::v4::{self, ConnAck, ConnectReturnCode, Packet, PingResp, Publish};
use open_roomba_app::{
    AppError, CommandOutcome, CommandRequest, LinkState, LinkTrouble, RobotGatewayPort,
    RobotSnapshot, SettingChange, TrafficSource,
};
use open_roomba_domain::{MissionPhase, Robot, RobotCommand, RobotId, RobotPassword};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt, DuplexStream, duplex};
use tokio::sync::Mutex;
use tokio::time::sleep;

use super::log::SessionLog;
use super::registry::MqttRobotGateway;
use super::transport::{ByteStream, Dialer};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Behaviour {
    Obeys,
    IgnoresCommands,
    RefusesPassword,
    Unreachable,
    GoesSilent,
    AnswersPositionsLate,
    HangsUpAfterState,
    Restarting,
}

/// Dials scripted robots in order. The last behaviour repeats.
struct Simulator {
    script: Mutex<VecDeque<Behaviour>>,
    heard: Arc<Mutex<Vec<(String, Value)>>>,
    dials: Mutex<usize>,
    goodbyes: Arc<Mutex<usize>>,
}

#[async_trait]
impl Dialer for Simulator {
    async fn dial(&self, _address: Ipv4Addr) -> Result<Box<dyn ByteStream>, AppError> {
        *self.dials.lock().await += 1;
        let behaviour = {
            let mut script = self.script.lock().await;
            if script.len() > 1 {
                script.pop_front()
            } else {
                script.front().copied()
            }
        }
        .unwrap_or(Behaviour::Obeys);
        if behaviour == Behaviour::Unreachable {
            return Err(AppError::Unreachable("script".to_owned()));
        }
        if behaviour == Behaviour::Restarting {
            return Err(AppError::Refusing("script".to_owned()));
        }
        let (near, far) = duplex(64 * 1024);
        tokio::spawn(play(
            far,
            behaviour,
            self.heard.clone(),
            self.goodbyes.clone(),
        ));
        Ok(Box::new(near))
    }
}

async fn play(
    mut stream: DuplexStream,
    behaviour: Behaviour,
    heard: Arc<Mutex<Vec<(String, Value)>>>,
    goodbyes: Arc<Mutex<usize>>,
) {
    let mut buffer = BytesMut::new();
    let mut late = Vec::new();
    let mut late_count = 0.0;
    loop {
        match v4::read(&mut buffer, 1024 * 1024) {
            Ok(Packet::Connect(_)) => {
                let code = if behaviour == Behaviour::RefusesPassword {
                    ConnectReturnCode::BadUserNamePassword
                } else {
                    ConnectReturnCode::Success
                };
                let mut out = BytesMut::new();
                ConnAck::new(code, false).write(&mut out).expect("connack");
                stream.write_all(&out).await.expect("write");
                if behaviour == Behaviour::RefusesPassword {
                    return;
                }
                say(&mut stream, "wifistat", b"not json").await;
                report(
                    &mut stream,
                    json!({
                        "batPct": 90,
                        "noAutoPasses": false,
                        "twoPass": false,
                        "pmaps": [{ "home": "v1" }],
                        "cleanMissionStatus": { "phase": "charge", "cycle": "none", "missionId": "m0" },
                    }),
                )
                .await;
                if behaviour == Behaviour::HangsUpAfterState {
                    return;
                }
            }
            Ok(Packet::Publish(message)) => {
                let body: Value = serde_json::from_slice(&message.payload).expect("json");
                heard
                    .lock()
                    .await
                    .push((message.topic.clone(), body.clone()));
                match message.topic.as_str() {
                    "req" if behaviour == Behaviour::AnswersPositionsLate => {
                        late.push(body["reqId"].clone());
                        if late.len() >= 8 {
                            for id in late.drain(..) {
                                let reply = json!({ "reqId": id, "data": [{ "pmap_id": "home", "pmapv_id": "v1",
                                    "coords": [{ "type": "current", "xyt": [late_count, 0.0, 0.0] }] }] });
                                late_count += 1.0;
                                say(&mut stream, "data", reply.to_string().as_bytes()).await;
                            }
                        }
                    }
                    "cmd"
                        if matches!(
                            behaviour,
                            Behaviour::Obeys | Behaviour::AnswersPositionsLate
                        ) =>
                    {
                        let (phase, cycle) = match body["command"].as_str() {
                            Some("start" | "resume") => ("run", "clean"),
                            Some("pause") => ("stop", "clean"),
                            Some("train") => ("run", "train"),
                            Some("dock") => ("hmUsrDock", "dock"),
                            _ => ("stop", "none"),
                        };
                        report(
                            &mut stream,
                            json!({
                                "lastCommand": body,
                                "cleanMissionStatus": { "phase": phase, "cycle": cycle, "missionId": "m1" },
                            }),
                        )
                        .await;
                    }
                    "delta" if behaviour == Behaviour::Obeys => {
                        report(&mut stream, body["state"].clone()).await;
                    }
                    "req" if behaviour == Behaviour::Obeys => {
                        let count = heard.lock().await.len() as f64;
                        let reply = json!({ "reqId": body["reqId"], "data": [{ "pmap_id": "home", "pmapv_id": "v1",
                            "coords": [{ "type": "current", "xyt": [count * 0.1, 0.0, 0.0] }] }] });
                        say(&mut stream, "data", reply.to_string().as_bytes()).await;
                    }
                    _ => {}
                }
            }
            Ok(Packet::PingReq) if behaviour != Behaviour::GoesSilent => {
                let mut out = BytesMut::new();
                PingResp.write(&mut out).expect("pingresp");
                if stream.write_all(&out).await.is_err() {
                    return;
                }
            }
            Ok(Packet::Disconnect) => {
                *goodbyes.lock().await += 1;
                return;
            }
            Ok(_) => {}
            Err(_) => {
                if stream.read_buf(&mut buffer).await.unwrap_or(0) == 0 {
                    return;
                }
            }
        }
    }
}

async fn report(stream: &mut DuplexStream, reported: Value) {
    let body = json!({ "state": { "reported": reported } }).to_string();
    say(stream, "$aws/things/ROBOT/shadow/update", body.as_bytes()).await;
}

async fn say(stream: &mut DuplexStream, topic: &str, payload: &[u8]) {
    let mut out = BytesMut::new();
    Publish::new(topic, QoS::AtMostOnce, payload)
        .write(&mut out)
        .expect("publish");
    let _ = stream.write_all(&out).await;
}

struct Stage {
    gateway: MqttRobotGateway,
    simulator: Arc<Simulator>,
    robot: Robot,
}

impl Stage {
    fn new(script: &[Behaviour]) -> Self {
        Self::logging_to(script, SessionLog::discard())
    }

    fn logging_to(script: &[Behaviour], log: SessionLog) -> Self {
        let simulator = Arc::new(Simulator {
            script: Mutex::new(script.iter().copied().collect()),
            heard: Arc::default(),
            dials: Mutex::new(0),
            goodbyes: Arc::default(),
        });
        Self {
            gateway: MqttRobotGateway::assemble(simulator.clone(), Arc::new(log)),
            simulator,
            robot: Robot {
                id: RobotId::parse("ROBOT").expect("id"),
                name: None,
                model: None,
                address: Ipv4Addr::LOCALHOST,
            },
        }
    }

    async fn connect(&self) -> Result<(), AppError> {
        let password = RobotPassword::parse(":1:1486937829:secretToken").expect("password");
        self.gateway.connect(&self.robot, &password).await
    }

    async fn send(&self, command: RobotCommand) -> Result<CommandOutcome, AppError> {
        self.gateway
            .send(
                &self.robot.id,
                CommandRequest {
                    command,
                    room: None,
                },
            )
            .await
    }

    async fn snapshot(&self) -> RobotSnapshot {
        self.gateway.snapshot(&self.robot.id).await
    }

    async fn phase(&self) -> Option<MissionPhase> {
        self.snapshot().await.status.map(|status| status.phase)
    }

    async fn heard(&self, topic: &str) -> Vec<Value> {
        let heard = self.simulator.heard.lock().await;
        heard
            .iter()
            .filter(|(name, _)| name == topic)
            .map(|(_, body)| body.clone())
            .collect()
    }
}

#[tokio::test(start_paused = true)]
async fn connect_returns_once_the_state_is_known() {
    let stage = Stage::new(&[Behaviour::Obeys]);
    stage.connect().await.expect("connect");
    assert_eq!(stage.snapshot().await.link, LinkState::Online);
    assert_eq!(stage.phase().await, Some(MissionPhase::Docked));
}

#[tokio::test(start_paused = true)]
async fn a_command_is_accepted_when_the_robot_repeats_it() {
    let stage = Stage::new(&[Behaviour::Obeys]);
    stage.connect().await.expect("connect");
    assert_eq!(
        stage.send(RobotCommand::Start).await,
        Ok(CommandOutcome::Accepted)
    );
    assert_eq!(stage.phase().await, Some(MissionPhase::Cleaning));
    assert!(
        stage.heard("cmd").await[0].get("pmap_id").is_none(),
        "a whole-home start leaves the map to the robot"
    );

    stage.send(RobotCommand::Pause).await.expect("pause");
    assert_eq!(stage.phase().await, Some(MissionPhase::Paused));
}

#[tokio::test(start_paused = true)]
async fn a_command_the_robot_does_not_repeat_is_reported_as_ignored() {
    let stage = Stage::new(&[Behaviour::IgnoresCommands]);
    stage.connect().await.expect("connect");
    assert_eq!(
        stage.send(RobotCommand::Start).await,
        Ok(CommandOutcome::Ignored)
    );
    assert_eq!(
        stage.send(RobotCommand::Stop).await,
        Ok(CommandOutcome::Ignored)
    );
}

#[tokio::test(start_paused = true)]
async fn commands_in_the_same_second_carry_different_times() {
    let stage = Stage::new(&[Behaviour::Obeys]);
    stage.connect().await.expect("connect");
    stage.send(RobotCommand::Start).await.expect("start");
    stage.send(RobotCommand::Stop).await.expect("stop");
    let sent = stage.heard("cmd").await;
    assert!(sent[0]["time"].as_u64() < sent[1]["time"].as_u64());
}

#[tokio::test(start_paused = true)]
async fn a_refused_password_is_not_retried() {
    let stage = Stage::new(&[Behaviour::RefusesPassword]);
    assert_eq!(stage.connect().await, Err(AppError::PasswordRejected));
    sleep(Duration::from_secs(300)).await;
    assert_eq!(*stage.simulator.dials.lock().await, 1);
    assert_eq!(stage.snapshot().await.link, LinkState::Rejected);
}

#[tokio::test(start_paused = true)]
async fn an_unreachable_robot_is_retried_until_it_comes_back() {
    let stage = Stage::new(&[
        Behaviour::Unreachable,
        Behaviour::Unreachable,
        Behaviour::Obeys,
    ]);
    assert!(matches!(
        stage.connect().await,
        Err(AppError::Unreachable(_))
    ));
    assert_eq!(stage.snapshot().await.link, LinkState::Retrying);
    assert!(stage.send(RobotCommand::Start).await.is_err());
    sleep(Duration::from_secs(10)).await;
    assert_eq!(stage.snapshot().await.link, LinkState::Online);
}

#[tokio::test(start_paused = true)]
async fn a_dropped_session_is_announced_and_reopened() {
    let stage = Stage::new(&[Behaviour::HangsUpAfterState, Behaviour::Obeys]);
    let mut changes = stage.gateway.subscribe();
    let _ = stage.connect().await;
    while stage.snapshot().await.link != LinkState::Retrying {
        changes.recv().await.expect("change");
    }
    sleep(Duration::from_secs(5)).await;
    assert_eq!(stage.snapshot().await.link, LinkState::Online);
}

#[tokio::test(start_paused = true)]
async fn a_robot_that_goes_silent_is_dropped() {
    let stage = Stage::new(&[Behaviour::GoesSilent, Behaviour::Unreachable]);
    stage.connect().await.expect("connect");
    sleep(Duration::from_secs(70)).await;
    assert_eq!(stage.snapshot().await.link, LinkState::Retrying);
}

#[tokio::test(start_paused = true)]
async fn the_position_is_asked_for_often_only_while_driving() {
    let stage = Stage::new(&[Behaviour::Obeys]);
    stage.connect().await.expect("connect");
    sleep(Duration::from_secs(60)).await;
    let docked = stage.heard("req").await.len();
    assert!(docked <= 5, "asked {docked} times while docked");

    stage.send(RobotCommand::Start).await.expect("start");
    sleep(Duration::from_secs(60)).await;
    let driving = stage.heard("req").await.len() - docked;
    assert!(driving >= 55, "asked {driving} times while driving");
    let run = stage.snapshot().await.run.expect("run");
    assert_eq!(run.mission_id, "m1");
    assert!(run.point_count() > 50);
}

#[tokio::test(start_paused = true)]
async fn disconnect_frees_the_robots_only_local_slot() {
    let stage = Stage::new(&[Behaviour::Obeys]);
    stage.connect().await.expect("connect");
    stage
        .gateway
        .disconnect(&stage.robot.id)
        .await
        .expect("disconnect");
    sleep(Duration::from_millis(10)).await;
    assert_eq!(*stage.simulator.goodbyes.lock().await, 1);
    assert_eq!(stage.snapshot().await.link, LinkState::Closed);
}

#[tokio::test(start_paused = true)]
async fn connecting_twice_at_once_opens_one_session() {
    let stage = Stage::new(&[Behaviour::Obeys]);
    let (first, second) = tokio::join!(stage.connect(), stage.connect());
    first.expect("first");
    second.expect("second");
    assert_eq!(*stage.simulator.dials.lock().await, 1);
}

#[tokio::test(start_paused = true)]
async fn the_log_tells_the_story_of_a_session_without_the_password() {
    let directory = tempfile::tempdir().expect("directory");
    let path = directory.path().join("session.jsonl");
    let stage = Stage::logging_to(
        &[
            Behaviour::Unreachable,
            Behaviour::Unreachable,
            Behaviour::Obeys,
        ],
        SessionLog::open(&path).expect("log"),
    );
    let _ = stage.connect().await;
    assert!(stage.send(RobotCommand::Start).await.is_err());
    sleep(Duration::from_secs(10)).await;
    stage.send(RobotCommand::Start).await.expect("start");
    sleep(Duration::from_secs(2)).await;
    stage
        .gateway
        .disconnect(&stage.robot.id)
        .await
        .expect("disconnect");

    let text = std::fs::read_to_string(&path).expect("read");
    assert!(!text.contains("secretToken"));
    let lines: Vec<Value> = text
        .lines()
        .map(|line| serde_json::from_str(line).expect("json"))
        .collect();
    let count = |event: &str| lines.iter().filter(|line| line["event"] == event).count();
    assert_eq!(count("error"), 1, "the same failure is written once");
    for event in [
        "refused",
        "connected",
        "unreadable",
        "state",
        "battery",
        "position_requests",
        "position",
        "cmd",
        "accepted",
        "closed",
    ] {
        assert!(count(event) > 0, "{event} is missing");
    }
    let state = lines
        .iter()
        .find(|line| line["event"] == "state")
        .expect("state");
    assert_eq!(state["detail"]["surroundings"]["batPct"], 90);
}

#[tokio::test(start_paused = true)]
async fn answers_held_back_by_the_robot_are_not_drawn() {
    let stage = Stage::new(&[Behaviour::AnswersPositionsLate]);
    stage.connect().await.expect("connect");
    stage.send(RobotCommand::Start).await.expect("start");
    sleep(Duration::from_secs(8)).await;
    let points: Vec<i32> = stage
        .snapshot()
        .await
        .run
        .map(|run| {
            run.segments
                .concat()
                .iter()
                .map(|point| point.x_mm)
                .collect()
        })
        .unwrap_or_default();
    assert!(!points.is_empty(), "fresh answers are drawn");
    assert!(!points.contains(&0), "the oldest answer is dropped");
}

fn two_passes() -> SettingChange {
    SettingChange {
        id: "passes".to_owned(),
        value: "two".to_owned(),
    }
}

#[tokio::test(start_paused = true)]
async fn a_setting_is_changed_once_the_robot_reports_it() {
    let stage = Stage::new(&[Behaviour::Obeys]);
    stage.connect().await.expect("connect");
    let outcome = stage
        .gateway
        .change_setting(&stage.robot.id, two_passes())
        .await;
    assert_eq!(outcome, Ok(CommandOutcome::Accepted));
    assert_eq!(
        stage.heard("delta").await,
        [json!({ "state": { "noAutoPasses": true, "twoPass": true } })]
    );
    assert_eq!(stage.snapshot().await.settings[0].value, "two");
}

#[tokio::test(start_paused = true)]
async fn a_setting_the_robot_does_not_report_back_is_ignored() {
    let stage = Stage::new(&[Behaviour::IgnoresCommands]);
    stage.connect().await.expect("connect");
    let outcome = stage
        .gateway
        .change_setting(&stage.robot.id, two_passes())
        .await;
    assert_eq!(outcome, Ok(CommandOutcome::Ignored));
    assert_eq!(stage.snapshot().await.settings[0].value, "auto");
}

#[tokio::test(start_paused = true)]
async fn the_reason_a_robot_is_out_of_reach_is_known_until_it_is_back() {
    let stage = Stage::new(&[
        Behaviour::Restarting,
        Behaviour::Unreachable,
        Behaviour::Obeys,
    ]);
    assert!(stage.connect().await.is_err());
    assert_eq!(stage.snapshot().await.trouble, Some(LinkTrouble::Refusing));
    sleep(Duration::from_millis(1500)).await;
    assert_eq!(stage.snapshot().await.trouble, Some(LinkTrouble::Absent));
    sleep(Duration::from_secs(10)).await;
    assert_eq!(stage.snapshot().await.trouble, None);
}

#[tokio::test(start_paused = true)]
async fn the_live_view_holds_both_directions_and_survives_a_reconnect() {
    let stage = Stage::new(&[Behaviour::Obeys]);
    stage.connect().await.expect("connect");
    stage.send(RobotCommand::Start).await.expect("start");
    let id = &stage.robot.id;
    let seen = stage.gateway.traffic(id, 0).await;
    let has = |source, topic: &str| {
        seen.iter()
            .any(|entry| entry.source == source && entry.topic.ends_with(topic))
    };
    assert!(has(TrafficSource::Session, "connected"));
    assert!(has(TrafficSource::Received, "shadow/update"));
    assert!(has(TrafficSource::Sent, "cmd"));
    assert!(has(TrafficSource::Session, "accepted"));
    assert!(
        seen.iter()
            .all(|entry| !entry.payload.contains("secretToken"))
    );

    let last = seen.last().expect("entry").seq;
    stage.gateway.disconnect(id).await.expect("disconnect");
    stage.connect().await.expect("connect");
    let later = stage.gateway.traffic(id, last).await;
    assert!(later.iter().any(|entry| entry.topic == "closed"));
    assert!(later.iter().all(|entry| entry.seq > last));
}
