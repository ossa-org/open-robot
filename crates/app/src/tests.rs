use open_roomba_domain::{FloorPoint, MissionPhase, RobotCommand, RobotId, Run, RunKind};

use crate::commands::{
    ChangeSetting, ChangeSettingCommand, ControlRobot, ControlRobotCommand, ForgetRobot,
    ForgetRobotCommand, ImportRobots, ImportRobotsCommand, PairRobot, PairRobotCommand,
    RenameRobot, RenameRobotCommand,
};
use crate::dto::DashboardView;
use crate::ports::{LinkState, RoomTarget};
use crate::queries::{
    DiscoverRobots, DiscoverRobotsQuery, ExportRobots, ExportRobotsQuery, GetDashboard,
    GetDashboardQuery, ListPairedRobots, ListPairedRobotsQuery,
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
        .execute(DiscoverRobotsQuery)
        .await
        .expect("discovery query");

    assert_eq!(result.len(), 1);
    assert_eq!(result[0].id, "ABCDEF0123456789");
    assert_eq!(result[0].address, "192.168.1.50");
    assert_eq!(result[0].discovery_method, "broadcast");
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
        .execute(DiscoverRobotsQuery)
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
async fn export_and_import_preserve_multi_robot_backup() {
    let source = FakeBundle::new();
    let first = sample_discovered_robot();
    let second_id = open_roomba_domain::RobotId::parse("FEDCBA9876543210").expect("id");
    source
        .pairing
        .passwords
        .lock()
        .await
        .insert(first.address, sample_password());
    source
        .pairing
        .passwords
        .lock()
        .await
        .insert(std::net::Ipv4Addr::new(192, 168, 1, 51), sample_password());

    PairRobot::new(source.services.clone())
        .execute(PairRobotCommand {
            robot_id: first.id.as_str().to_owned(),
            address: first.address.to_string(),
            name: Some("One".to_owned()),
            model: first.model.clone(),
        })
        .await
        .expect("pair one");
    PairRobot::new(source.services.clone())
        .execute(PairRobotCommand {
            robot_id: second_id.as_str().to_owned(),
            address: "192.168.1.51".to_owned(),
            name: Some("Two".to_owned()),
            model: Some("i715820".to_owned()),
        })
        .await
        .expect("pair two");

    let backup = ExportRobots::new(source.services)
        .execute(ExportRobotsQuery)
        .await
        .expect("export");
    assert_eq!(backup.robots.len(), 2);

    let target = FakeBundle::new();
    let imported = ImportRobots::new(target.services.clone())
        .execute(ImportRobotsCommand { backup })
        .await
        .expect("import");
    assert_eq!(imported.len(), 2);
    assert_eq!(
        ListPairedRobots::new(target.services)
            .execute(ListPairedRobotsQuery)
            .await
            .expect("list")
            .len(),
        2
    );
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
