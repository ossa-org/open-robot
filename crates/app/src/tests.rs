use open_robot_domain::{
    FloorPoint, Layout, MissionPhase, RobotCommand, RobotId, RoomCells, RoomLabel, RoomName, Run,
    RunKind,
};

use crate::commands::{
    ArrangeRooms, ArrangeRoomsCommand, ChangeSetting, ChangeSettingCommand, ControlRobot,
    ControlRobotCommand, ForgetRobot, ForgetRobotCommand, PairRobot, PairRobotCommand,
    RecognizeRooms, RecognizeRoomsCommand, RenameRobot, RenameRobotCommand, SurveyEnd,
    SurveyReport,
};
use crate::dto::DashboardView;
use crate::error::AppError;
use crate::ports::{LinkState, RoomTarget};
use crate::queries::{
    DiscoverRobots, DiscoverRobotsQuery, GetDashboard, GetDashboardQuery, GetLayout,
    GetLayoutQuery, ListPairedRobots, ListPairedRobotsQuery,
};
use crate::recorder::FloorRecorder;
use crate::testing::{FakeBundle, sample_discovered_robot, sample_password};

const ROBOT: &str = "ABCDEF0123456789";

#[tokio::test]
async fn discover_robots_query_returns_discovered_views() {
    let bundle = FakeBundle::new().with_local_network().await;
    bundle
        .discovery
        .robots
        .lock()
        .await
        .push(sample_discovered_robot());

    let result = DiscoverRobots::new(bundle.services)
        .execute(DiscoverRobotsQuery::default())
        .await
        .expect("discovery query");

    assert_eq!(result.len(), 1);
    assert_eq!(result[0].id, "ABCDEF0123456789");
    assert_eq!(result[0].address, "192.168.1.50");
    assert_eq!(result[0].discovery_method, "broadcast");
}

#[tokio::test]
async fn a_robot_is_found_by_its_address() {
    let bundle = FakeBundle::new();
    let robot = sample_discovered_robot();
    bundle.discovery.robots.lock().await.push(robot);
    let look = async |address: &str| {
        DiscoverRobots::new(bundle.services.clone())
            .execute(DiscoverRobotsQuery {
                address: Some(address.to_owned()),
            })
            .await
            .map(|found| found.len())
    };
    assert_eq!(look(" 192.168.1.50 ").await, Ok(1));
    assert_eq!(look("192.168.1.51").await, Ok(0));
    for wrong in ["robot", "8.8.8.8", "192.168.1"] {
        assert_eq!(look(wrong).await, Err(AppError::NotAnAddress), "{wrong}");
    }
}

#[tokio::test]
async fn a_scan_follows_a_paired_robot_to_its_new_address() {
    let bundle = FakeBundle::new()
        .with_local_network()
        .await
        .with_online_robot()
        .await;
    let mut moved = sample_discovered_robot();
    moved.address = std::net::Ipv4Addr::new(192, 168, 1, 77);
    bundle.discovery.robots.lock().await.push(moved);
    DiscoverRobots::new(bundle.services.clone())
        .execute(DiscoverRobotsQuery::default())
        .await
        .expect("scan");
    let robots = ListPairedRobots::new(bundle.services.clone())
        .execute(ListPairedRobotsQuery)
        .await
        .expect("list");
    assert_eq!(robots.len(), 1);
    assert_eq!(robots[0].address, "192.168.1.77");
}

#[tokio::test]
async fn pair_robot_command_stores_robot_and_credentials() {
    let bundle = FakeBundle::new();
    let robot = sample_discovered_robot();
    bundle
        .pairing
        .passwords
        .lock()
        .await
        .insert(robot.address, sample_password());

    let paired = PairRobot::new(bundle.services.clone())
        .execute(PairRobotCommand {
            robot_id: robot.id.as_str().to_owned(),
            address: robot.address.to_string(),
            name: robot.name.clone(),
            model: robot.model.clone(),
        })
        .await
        .expect("pair command");

    assert_eq!(paired.id, robot.id.as_str());
    assert!(
        bundle
            .robots
            .robots
            .lock()
            .await
            .contains_key(robot.id.as_str())
    );
    assert!(
        bundle
            .credentials
            .passwords
            .lock()
            .await
            .contains_key(robot.id.as_str())
    );
}

#[tokio::test]
async fn a_pairing_that_fails_leaves_nothing_new_and_loses_nothing_old() {
    let bundle = FakeBundle::new();
    let robot = sample_discovered_robot();
    let pairing = PairRobot::new(bundle.services.clone());
    let pair = || {
        pairing.execute(PairRobotCommand {
            robot_id: robot.id.as_str().to_owned(),
            address: robot.address.to_string(),
            name: robot.name.clone(),
            model: robot.model.clone(),
        })
    };

    *bundle.pairing.fail.lock().await = true;
    assert!(pair().await.is_err());
    assert!(bundle.robots.robots.lock().await.is_empty());
    assert!(bundle.credentials.passwords.lock().await.is_empty());

    *bundle.pairing.fail.lock().await = false;
    bundle
        .pairing
        .passwords
        .lock()
        .await
        .insert(robot.address, sample_password());
    pair().await.expect("pair after a failure");

    *bundle.pairing.fail.lock().await = true;
    assert!(pair().await.is_err());
    assert_eq!(bundle.robots.robots.lock().await.len(), 1);
    assert_eq!(
        bundle
            .credentials
            .passwords
            .lock()
            .await
            .get(robot.id.as_str())
            .map(|password| password.expose().to_owned()),
        Some(sample_password().expose().to_owned())
    );
}

fn control(command: &str, region_id: Option<&str>) -> ControlRobotCommand {
    ControlRobotCommand {
        robot_id: ROBOT.to_owned(),
        command: command.to_owned(),
        region_id: region_id.map(str::to_owned),
    }
}

async fn sent(bundle: &FakeBundle) -> Vec<RobotCommand> {
    bundle
        .gateway
        .sent
        .lock()
        .await
        .iter()
        .map(|request| request.command)
        .collect()
}

async fn dashboard(bundle: &FakeBundle) -> DashboardView {
    GetDashboard::new(bundle.services.clone())
        .execute(GetDashboardQuery {
            robot_id: ROBOT.to_owned(),
        })
        .await
        .expect("dashboard")
}

fn run(mission_id: &str, points: i32) -> Run {
    Run {
        mission_id: mission_id.to_owned(),
        kind: RunKind::Clean,
        map_id: Some("home".to_owned()),
        started_at: 1,
        room: None,
        segments: vec![
            (0..points)
                .map(|index| FloorPoint {
                    x_mm: index * 50,
                    y_mm: 0,
                })
                .collect(),
        ],
    }
}

fn room(id: &str, map_id: &str) -> RoomTarget {
    RoomTarget {
        id: id.to_owned(),
        name: format!("Room {id}"),
        kind: "rid".to_owned(),
        map_id: map_id.to_owned(),
        map_version: None,
    }
}

#[tokio::test]
async fn dock_goes_out_alone_when_the_robot_stands_still() {
    let bundle = FakeBundle::new().with_online_robot().await;
    ControlRobot::new(bundle.services.clone())
        .execute(control("dock", None))
        .await
        .expect("dock");
    assert_eq!(sent(&bundle).await, vec![RobotCommand::Dock]);
}

#[tokio::test]
async fn dock_pauses_a_cleaning_robot_first() {
    let bundle = FakeBundle::new().with_online_robot().await;
    let robot = ControlRobot::new(bundle.services.clone());
    robot.execute(control("start", None)).await.expect("start");
    robot.execute(control("dock", None)).await.expect("dock");
    assert_eq!(
        sent(&bundle).await,
        vec![RobotCommand::Start, RobotCommand::Pause, RobotCommand::Dock]
    );
    assert_eq!(dashboard(&bundle).await.phase, "returning");
}

#[tokio::test(start_paused = true)]
async fn dock_stops_a_robot_that_will_not_pause() {
    let bundle = FakeBundle::new().with_online_robot().await;
    *bundle.gateway.ignores_pause.lock().await = true;
    let robot = ControlRobot::new(bundle.services.clone());
    robot.execute(control("start", None)).await.expect("start");
    robot.execute(control("dock", None)).await.expect("dock");
    assert_eq!(
        sent(&bundle).await,
        vec![
            RobotCommand::Start,
            RobotCommand::Pause,
            RobotCommand::Stop,
            RobotCommand::Dock
        ]
    );
    assert_eq!(dashboard(&bundle).await.phase, "returning");
}

#[tokio::test]
async fn a_started_robot_shows_as_cleaning_and_can_pause() {
    let bundle = FakeBundle::new().with_online_robot().await;
    ControlRobot::new(bundle.services.clone())
        .execute(control("start", None))
        .await
        .expect("start");
    let view = dashboard(&bundle).await;
    assert_eq!(view.phase, "cleaning");
    assert!(view.available_commands.contains(&RobotCommand::Pause));
}

fn square(left: i32) -> RoomCells {
    (0..900)
        .map(|at| FloorPoint {
            x_mm: left + at % 30 * 100,
            y_mm: at / 30 * 100,
        })
        .collect()
}

/// Straight from the base through the first room, then lane after lane in the given one.
fn walk_to(left: i32) -> Vec<FloorPoint> {
    let way = (0..=left / 200).map(|step| FloorPoint {
        x_mm: step * 200,
        y_mm: 1_500,
    });
    let lanes = (0..150).map(|step| {
        let (lane, along) = (step / 13, step % 13);
        let across = if lane % 2 == 0 { along } else { 12 - along };
        FloorPoint {
            x_mm: left + 200 + across * 200,
            y_mm: 200 + lane * 200,
        }
    });
    way.chain(lanes).collect()
}

async fn recognize(bundle: &FakeBundle, walks: &[(&str, i32)]) -> SurveyReport {
    send_to_rooms(bundle, walks, false).await
}

async fn send_to_rooms(bundle: &FakeBundle, walks: &[(&str, i32)], thorough: bool) -> SurveyReport {
    if let Some(snapshot) = bundle.gateway.snapshots.lock().await.get_mut(ROBOT) {
        snapshot.map_id = Some("home".to_owned());
    }
    *bundle.gateway.walks.lock().await = walks
        .iter()
        .map(|(number, left)| ((*number).to_owned(), walk_to(*left)))
        .collect();
    RecognizeRooms::new(bundle.services.clone())
        .execute(RecognizeRoomsCommand {
            robot_id: ROBOT.to_owned(),
            rooms: vec![square(0), square(3_000), square(6_000)],
            thorough,
        })
        .await
        .expect("survey")
}

async fn numbers(bundle: &FakeBundle) -> Vec<(u16, i32)> {
    let id = RobotId::parse(ROBOT).expect("id");
    let layout = bundle.services.floors.layout(&id, Some("home")).await;
    let numbers = layout.expect("layout").numbers;
    numbers
        .iter()
        .map(|room| (room.number, room.place.x_mm / 3_000))
        .collect()
}

#[tokio::test(start_paused = true)]
async fn every_room_gets_its_number_and_the_robot_comes_home_each_time() {
    let bundle = FakeBundle::new().with_online_robot().await;
    let report = recognize(&bundle, &[("1", 6_000), ("3", 0), ("4", 3_000)]).await;
    assert_eq!((report.end, report.found), (SurveyEnd::Finished, 3));
    assert_eq!(numbers(&bundle).await, [(1, 2), (3, 0), (4, 1)]);
    let docks = sent(&bundle).await;
    let docks = docks.iter().filter(|sent| **sent == RobotCommand::Dock);
    assert_eq!(docks.count(), 3);
    assert_eq!(dashboard(&bundle).await.phase, "docked");
    assert_eq!(dashboard(&bundle).await.survey, None);
}

#[tokio::test(start_paused = true)]
async fn a_search_ends_after_several_numbers_that_lead_nowhere() {
    let bundle = FakeBundle::new().with_online_robot().await;
    let report = recognize(&bundle, &[("2", 3_000)]).await;
    assert_eq!((report.end, report.found), (SurveyEnd::Finished, 1));
    assert_eq!(numbers(&bundle).await, [(2, 1)]);
}

async fn name_rooms(bundle: &FakeBundle, numbers: &[&str]) {
    if let Some(snapshot) = bundle.gateway.snapshots.lock().await.get_mut(ROBOT) {
        snapshot.map_versions = vec!["new".to_owned(), "old".to_owned()];
        snapshot.scheduled_rooms = numbers
            .iter()
            .map(|number| RoomTarget {
                id: (*number).to_owned(),
                name: format!("Room {number}"),
                kind: "rid".to_owned(),
                map_id: "home".to_owned(),
                map_version: Some("scheduled".to_owned()),
            })
            .collect();
    }
}

async fn tried(bundle: &FakeBundle) -> Vec<(String, String)> {
    let sent = bundle.gateway.sent.lock().await;
    sent.iter()
        .filter_map(|request| request.room.clone())
        .map(|room| (room.id, room.map_version.unwrap_or_default()))
        .collect()
}

fn tries(expected: &[(&str, &str)]) -> Vec<(String, String)> {
    expected
        .iter()
        .map(|(id, version)| ((*id).to_owned(), (*version).to_owned()))
        .collect()
}

#[tokio::test(start_paused = true)]
async fn the_rooms_of_the_schedule_are_tried_and_no_other_numbers() {
    let bundle = FakeBundle::new().with_online_robot().await;
    name_rooms(&bundle, &["12", "5", "7"]).await;
    *bundle.gateway.takes_version.lock().await = Some("new".to_owned());
    let report = recognize(&bundle, &[("5", 0), ("7", 3_000), ("12", 6_000)]).await;
    assert_eq!((report.end, report.found), (SurveyEnd::Finished, 3));
    assert_eq!(
        tried(&bundle).await,
        tries(&[
            ("5", "scheduled"),
            ("5", "new"),
            ("7", "new"),
            ("12", "new")
        ]),
        "a version that was taken is kept"
    );
}

#[tokio::test(start_paused = true)]
async fn every_room_the_robot_names_gets_a_number_even_where_the_app_sees_one() {
    let bundle = FakeBundle::new().with_online_robot().await;
    name_rooms(&bundle, &["5", "7", "9", "11"]).await;
    let walks = [("5", 0), ("7", 3_000), ("9", 6_000), ("11", 6_000)];
    let report = recognize(&bundle, &walks).await;
    assert_eq!(
        (report.end, report.found, report.rooms),
        (SurveyEnd::Finished, 4, 4)
    );
    assert_eq!(numbers(&bundle).await, [(5, 0), (7, 1), (9, 2), (11, 2)]);
}

#[tokio::test(start_paused = true)]
async fn a_number_tried_before_does_not_count_when_the_schedule_names_rooms() {
    let bundle = FakeBundle::new().with_online_robot().await;
    name_rooms(&bundle, &["5"]).await;
    if let Some(snapshot) = bundle.gateway.snapshots.lock().await.get_mut(ROBOT) {
        let mut guessed = snapshot.scheduled_rooms[0].clone();
        guessed.id = "1".to_owned();
        snapshot.rooms.push(guessed);
    }
    let report = recognize(&bundle, &[("1", 0), ("5", 3_000)]).await;
    assert_eq!((report.found, report.rooms), (1, 1));
    assert_eq!(numbers(&bundle).await, [(5, 1)]);
}

#[tokio::test(start_paused = true)]
async fn a_thorough_search_lets_the_robot_finish_the_least_known_room_first() {
    let bundle = FakeBundle::new().with_online_robot().await;
    name_rooms(&bundle, &["5", "7"]).await;
    let id = RobotId::parse(ROBOT).expect("id");
    let cleaned = Run {
        room: Some(5),
        ..run("m1", 40)
    };
    bundle
        .services
        .floors
        .save_run(&id, &cleaned)
        .await
        .expect("save");
    let walks = [("5", 0), ("7", 3_000)];
    let report = send_to_rooms(&bundle, &walks, true).await;
    assert_eq!(
        (report.end, report.found, report.rooms),
        (SurveyEnd::Finished, 2, 2)
    );
    let order: Vec<_> = tried(&bundle).await.into_iter().map(|(id, _)| id).collect();
    assert_eq!(order, ["7", "5"]);
    let docks = sent(&bundle).await;
    assert!(
        !docks.contains(&RobotCommand::Dock),
        "it goes home by itself"
    );
    assert_eq!(numbers(&bundle).await, [(7, 1), (5, 0)]);
    send_to_rooms(&bundle, &walks, true).await;
    assert_eq!(numbers(&bundle).await.len(), 2, "no number is kept twice");
}

#[tokio::test(start_paused = true)]
async fn a_robot_that_refuses_its_own_rooms_is_left_alone() {
    let bundle = FakeBundle::new().with_online_robot().await;
    name_rooms(&bundle, &["5", "7", "9", "12"]).await;
    *bundle.gateway.refuses_rooms.lock().await = true;
    let report = recognize(&bundle, &[("5", 0)]).await;
    assert_eq!((report.end, report.found), (SurveyEnd::Refused, 0));
    assert_eq!(tried(&bundle).await.len(), 6);
}

#[tokio::test(start_paused = true)]
async fn a_command_by_hand_ends_the_search_and_a_later_one_goes_on() {
    let bundle = FakeBundle::new().with_online_robot().await;
    let walks = [("1", 0), ("2", 3_000), ("3", 6_000)];
    let surveys = bundle.services.surveys.clone();
    let stopping = async {
        while numbers(&bundle).await.is_empty() {
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        }
        surveys.stop(ROBOT);
    };
    let (report, ()) = tokio::join!(recognize(&bundle, &walks), stopping);
    assert_eq!((report.end, report.found), (SurveyEnd::Stopped, 1));
    if let Some(snapshot) = bundle.gateway.snapshots.lock().await.get_mut(ROBOT)
        && let Some(status) = snapshot.status.as_mut()
    {
        status.phase = MissionPhase::Docked;
    }
    bundle.gateway.sent.lock().await.clear();
    let report = recognize(&bundle, &walks).await;
    assert_eq!((report.end, report.found), (SurveyEnd::Finished, 3));
    let first = bundle.gateway.sent.lock().await[0].room.clone();
    assert_eq!(first.expect("room").id, "2");
}

#[tokio::test]
async fn a_command_without_a_session_is_refused() {
    let bundle = FakeBundle::new();
    let error = ControlRobot::new(bundle.services)
        .execute(control("start", None))
        .await
        .expect_err("not connected");
    assert_eq!(error.code(), "not-connected");
}

#[tokio::test]
async fn only_a_robot_that_keeps_maps_offers_a_mapping_run() {
    let bundle = FakeBundle::new().with_online_robot().await;
    assert!(
        !dashboard(&bundle)
            .await
            .available_commands
            .contains(&RobotCommand::Train)
    );
    if let Some(snapshot) = bundle.gateway.snapshots.lock().await.get_mut(ROBOT) {
        snapshot.capabilities.keeps_maps = true;
    }
    assert!(
        dashboard(&bundle)
            .await
            .available_commands
            .contains(&RobotCommand::Train)
    );
}

#[tokio::test]
async fn a_dropped_link_hides_stale_commands() {
    let bundle = FakeBundle::new().with_online_robot().await;
    if let Some(snapshot) = bundle.gateway.snapshots.lock().await.get_mut(ROBOT) {
        snapshot.link = LinkState::Retrying;
    }
    let view = dashboard(&bundle).await;
    assert_eq!(view.phase, "unknown");
    assert!(view.available_commands.is_empty());
}

#[tokio::test]
async fn rooms_are_remembered_for_their_own_map_only() {
    let bundle = FakeBundle::new().with_online_robot().await;
    let id = RobotId::parse(ROBOT).expect("id");
    bundle
        .services
        .floors
        .save_rooms(&id, &[room("5", "home"), room("9", "attic")])
        .await
        .expect("save");
    if let Some(snapshot) = bundle.gateway.snapshots.lock().await.get_mut(ROBOT) {
        snapshot.map_id = Some("home".to_owned());
    }

    assert_eq!(
        dashboard(&bundle).await.snapshot.rooms,
        vec![room("5", "home")]
    );
    let robot = ControlRobot::new(bundle.services.clone());
    robot
        .execute(control("start", Some("5")))
        .await
        .expect("start");
    assert_eq!(
        bundle.gateway.sent.lock().await[0].room,
        Some(room("5", "home"))
    );
    assert!(robot.execute(control("start", Some("9"))).await.is_err());
}

#[tokio::test]
async fn recorder_saves_in_batches_and_flushes_when_the_robot_stops() {
    let bundle = FakeBundle::new().with_online_robot().await;
    let id = RobotId::parse(ROBOT).expect("id");
    let mut recorder = FloorRecorder::new(bundle.services.clone());

    for (points, phase, writes) in [
        (10, MissionPhase::Cleaning, 0),
        (30, MissionPhase::Cleaning, 1),
        (31, MissionPhase::Cleaning, 1),
        (31, MissionPhase::Docked, 2),
        (31, MissionPhase::Docked, 2),
    ] {
        if let Some(snapshot) = bundle.gateway.snapshots.lock().await.get_mut(ROBOT) {
            snapshot.run = Some(run("m1", points));
            if let Some(status) = snapshot.status.as_mut() {
                status.phase = phase;
            }
        }
        recorder.observe(&id).await.expect("observe");
        assert_eq!(
            *bundle.floors.writes.lock().await,
            writes,
            "{points} points"
        );
    }
    let stored = bundle.services.floors.runs(&id).await.expect("runs");
    assert_eq!(stored[0].point_count(), 31);
}

#[tokio::test]
async fn recorder_continues_a_mission_after_the_app_restarts() {
    let bundle = FakeBundle::new().with_online_robot().await;
    let id = RobotId::parse(ROBOT).expect("id");
    bundle
        .services
        .floors
        .save_run(&id, &run("m1", 40))
        .await
        .expect("earlier session");
    if let Some(snapshot) = bundle.gateway.snapshots.lock().await.get_mut(ROBOT) {
        snapshot.run = Some(run("m1", 5));
    }
    FloorRecorder::new(bundle.services.clone())
        .observe(&id)
        .await
        .expect("observe");
    let stored = bundle.services.floors.runs(&id).await.expect("runs");
    assert_eq!(stored.len(), 1);
    assert_eq!(stored[0].point_count(), 45);
    assert_eq!(stored[0].segments.len(), 2);
}

#[tokio::test]
async fn rename_robot_command_updates_local_name() {
    let bundle = FakeBundle::new();
    let robot = sample_discovered_robot();
    bundle
        .pairing
        .passwords
        .lock()
        .await
        .insert(robot.address, sample_password());

    PairRobot::new(bundle.services.clone())
        .execute(PairRobotCommand {
            robot_id: robot.id.as_str().to_owned(),
            address: robot.address.to_string(),
            name: robot.name.clone(),
            model: robot.model.clone(),
        })
        .await
        .expect("pair");

    let renamed = RenameRobot::new(bundle.services)
        .execute(RenameRobotCommand {
            robot_id: robot.id.as_str().to_owned(),
            name: "Kitchen".to_owned(),
        })
        .await
        .expect("rename");

    assert_eq!(renamed.name.as_deref(), Some("Kitchen"));
}

#[tokio::test]
async fn a_robot_is_shown_with_the_names_a_person_gave_its_rooms() {
    let bundle = FakeBundle::new().with_online_robot().await;
    name_rooms(&bundle, &["7", "9"]).await;
    if let Some(snapshot) = bundle.gateway.snapshots.lock().await.get_mut(ROBOT) {
        snapshot.map_id = Some("home".to_owned());
    }
    let label = RoomLabel {
        number: 9,
        name: " Bathroom ".to_owned(),
    };
    ArrangeRooms::new(bundle.services.clone())
        .execute(ArrangeRoomsCommand {
            robot_id: ROBOT.to_owned(),
            map_id: Some("home".to_owned()),
            layout: Layout {
                labels: vec![label],
                ..Layout::default()
            },
        })
        .await
        .expect("arrange");
    let dashboard = GetDashboard::new(bundle.services.clone())
        .execute(GetDashboardQuery {
            robot_id: ROBOT.to_owned(),
        })
        .await
        .expect("dashboard");
    let room = |id: &str| dashboard.snapshot.rooms.iter().find(|room| room.id == id);
    assert_eq!(room("9").expect("room").name, "Bathroom");
    assert_ne!(room("7").expect("room").name, "Bathroom");
}

#[tokio::test]
async fn rooms_a_person_named_belong_to_one_map() {
    let bundle = FakeBundle::new().with_online_robot().await;
    let layout = Layout {
        names: vec![RoomName {
            place: FloorPoint { x_mm: 5, y_mm: 6 },
            name: " Kitchen ".to_owned(),
        }],
        ..Layout::default()
    };
    ArrangeRooms::new(bundle.services.clone())
        .execute(ArrangeRoomsCommand {
            robot_id: ROBOT.to_owned(),
            map_id: Some("home".to_owned()),
            layout,
        })
        .await
        .expect("arrange");
    let names = async |map_id: &str| {
        GetLayout::new(bundle.services.clone())
            .execute(GetLayoutQuery {
                robot_id: ROBOT.to_owned(),
                map_id: Some(map_id.to_owned()),
            })
            .await
            .expect("layout")
            .names
    };
    assert_eq!(names("home").await[0].name, "Kitchen");
    assert!(names("attic").await.is_empty());
}

#[tokio::test]
async fn forget_robot_command_removes_persisted_state() {
    let bundle = FakeBundle::new();
    let robot = sample_discovered_robot();
    bundle
        .pairing
        .passwords
        .lock()
        .await
        .insert(robot.address, sample_password());

    PairRobot::new(bundle.services.clone())
        .execute(PairRobotCommand {
            robot_id: robot.id.as_str().to_owned(),
            address: robot.address.to_string(),
            name: robot.name.clone(),
            model: robot.model.clone(),
        })
        .await
        .expect("pair");

    ForgetRobot::new(bundle.services.clone())
        .execute(ForgetRobotCommand {
            robot_id: robot.id.as_str().to_owned(),
        })
        .await
        .expect("forget");

    let listed = ListPairedRobots::new(bundle.services)
        .execute(ListPairedRobotsQuery)
        .await
        .expect("list");
    assert!(listed.is_empty());
}

fn voice(value: &str) -> ChangeSettingCommand {
    ChangeSettingCommand {
        robot_id: ROBOT.to_owned(),
        setting: "language".to_owned(),
        value: value.to_owned(),
    }
}

#[tokio::test]
async fn only_an_offered_value_reaches_the_robot() {
    let bundle = FakeBundle::new().with_online_robot().await;
    let settings = ChangeSetting::new(bundle.services.clone());
    assert!(settings.execute(voice("xx-XX_1")).await.is_err());
    assert!(
        settings
            .execute(ChangeSettingCommand {
                setting: "password".to_owned(),
                ..voice("pl-PL_1")
            })
            .await
            .is_err()
    );
    settings
        .execute(voice("en-US_1"))
        .await
        .expect("same value");
    assert!(bundle.gateway.changed.lock().await.is_empty());

    settings.execute(voice("pl-PL_1")).await.expect("change");
    assert_eq!(bundle.gateway.changed.lock().await[0].value, "pl-PL_1");
}

#[tokio::test]
async fn a_setting_needs_a_connected_robot() {
    let bundle = FakeBundle::new();
    let outcome = ChangeSetting::new(bundle.services.clone())
        .execute(voice("pl-PL_1"))
        .await;
    assert!(outcome.is_err());
}
