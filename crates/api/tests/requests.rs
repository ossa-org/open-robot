//! What the interface asks and what it is told, with a made-up robot behind the app.

use open_robot_api::{ApiError, Request, answer};
use open_robot_app::testing::{FakeBundle, sample_discovered_robot};
use open_robot_app::{
    LinkState, LinkTrouble, RoomTarget, SettingChange, SupplyNote, TrafficEntry, TrafficSource,
};
use open_robot_domain::{Capabilities, Fault, FloorPoint, FloorPose, Position, Run, RunKind};
use serde_json::{Value, json};

const ROBOT: &str = "ABCDEF0123456789";

async fn ask(bundle: &FakeBundle, command: &str, input: Value) -> Result<Value, ApiError> {
    let request: Request =
        serde_json::from_value(json!({ "command": command, "input": input })).expect("request");
    answer(&bundle.services, request).await
}

async fn told(bundle: &FakeBundle, command: &str, mut input: Value) -> Value {
    input["robotId"] = json!(ROBOT);
    ask(bundle, command, input).await.expect("answer")
}

fn walked() -> Run {
    Run {
        mission_id: "12".to_owned(),
        kind: RunKind::Mapping,
        map_id: Some("m".to_owned()),
        started_at: 1_790_000_000,
        room: Some(7),
        segments: vec![vec![
            FloorPoint { x_mm: 1, y_mm: 2 },
            FloorPoint { x_mm: 3, y_mm: -4 },
        ]],
    }
}

#[tokio::test]
async fn a_robot_is_found_paired_named_and_forgotten() {
    let bundle = FakeBundle::new();
    let robot = sample_discovered_robot();
    bundle.discovery.robots.lock().await.push(robot);
    let found = ask(
        &bundle,
        "discover_robots",
        json!({ "address": "192.168.1.50" }),
    )
    .await
    .expect("scan");
    assert_eq!(found[0]["softwareVersion"], "v3.12.8");
    assert_eq!(found[0]["discoveryMethod"], "broadcast");

    let bundle = bundle.with_online_robot().await;
    let pair = json!({ "address": "192.168.1.50", "name": null, "model": null });
    let paired = told(&bundle, "pair_robot", pair).await;
    assert_eq!(
        paired,
        json!({ "id": ROBOT, "name": "Roomba", "model": "i7158", "address": "192.168.1.50" })
    );
    let renamed = told(&bundle, "rename_robot", json!({ "name": "Dusty" })).await;
    assert_eq!(renamed["name"], "Dusty");
    assert_eq!(told(&bundle, "connect_robot", json!({})).await, Value::Null);

    assert_eq!(told(&bundle, "forget_robot", json!({})).await, Value::Null);
    let left = ask(&bundle, "list_robots", json!(null))
        .await
        .expect("list");
    assert_eq!(left, json!([]));
}

#[tokio::test]
async fn no_answer_holds_the_password() {
    let bundle = FakeBundle::new().with_online_robot().await;
    for (command, input) in [
        ("list_robots", json!(null)),
        ("get_dashboard", json!({ "robotId": ROBOT })),
        ("get_diagnostics", json!({ "robotId": ROBOT })),
        ("get_traffic", json!({ "robotId": ROBOT, "after": 0 })),
    ] {
        let words = ask(&bundle, command, input).await.expect("answer");
        assert!(!words.to_string().contains("secretToken"), "{command}");
    }
}

#[tokio::test]
async fn the_dashboard_says_everything_about_a_robot() {
    let bundle = FakeBundle::new().with_online_robot().await;
    if let Some(snapshot) = bundle.gateway.snapshots.lock().await.get_mut(ROBOT) {
        snapshot.capabilities = Capabilities {
            keeps_maps: true,
            ..Capabilities::default()
        };
        snapshot.position = Position::Known(FloorPose {
            x_mm: 10,
            y_mm: -20,
            heading_mrad: 1_500,
        });
        snapshot.run = Some(walked());
        snapshot.map_id = Some("m".to_owned());
        snapshot.rooms = vec![RoomTarget {
            id: "7".to_owned(),
            name: "Kitchen".to_owned(),
            kind: "rid".to_owned(),
            map_id: "m".to_owned(),
            map_version: None,
        }];
        snapshot.supplies = vec![SupplyNote {
            id: "bag".to_owned(),
            label: "Full".to_owned(),
        }];
        if let Some(status) = &mut snapshot.status {
            status.fault = Fault::from_code(36);
            status.diagnostics.model_sku = Some("i755840".to_owned());
        }
    }
    let board = told(&bundle, "get_dashboard", json!({})).await;
    assert_eq!(board["link"], "online");
    assert_eq!(board["phase"], "docked");
    assert_eq!(board["batteryPercent"], 88);
    assert_eq!(board["modelSku"], "i755840");
    assert_eq!(board["pose"], json!({ "x": 10, "y": -20, "heading": 1.5 }));
    assert_eq!(board["run"]["segments"], json!([[1, 2, 3, -4]]));
    assert_eq!(board["run"]["kind"], "mapping");
    assert_eq!(board["rooms"], json!([{ "id": "7", "name": "Kitchen" }]));
    assert_eq!(board["supplies"], json!([{ "id": "bag", "label": "Full" }]));
    assert_eq!(board["settings"][0]["id"], "language");
    assert_eq!(board["notice"]["level"], "warning");
    assert_eq!(board["notice"]["title"], "Bin full");
    assert_eq!(board["keepsMaps"], true);
}

#[tokio::test]
async fn a_robot_that_is_away_says_how() {
    let bundle = FakeBundle::new().with_online_robot().await;
    for (link, trouble, name, words) in [
        (LinkState::Closed, None, "closed", Value::Null),
        (LinkState::Connecting, None, "connecting", Value::Null),
        (
            LinkState::Retrying,
            Some(LinkTrouble::Absent),
            "retrying",
            json!("absent"),
        ),
        (
            LinkState::Retrying,
            Some(LinkTrouble::Refusing),
            "retrying",
            json!("refusing"),
        ),
        (LinkState::Rejected, None, "rejected", Value::Null),
    ] {
        if let Some(snapshot) = bundle.gateway.snapshots.lock().await.get_mut(ROBOT) {
            (snapshot.link, snapshot.trouble) = (link, trouble);
            snapshot.position = Position::Lost;
        }
        let board = told(&bundle, "get_dashboard", json!({})).await;
        assert_eq!((&board["link"], &board["trouble"]), (&json!(name), &words));
        assert_eq!(board["position"], "lost");
        assert_eq!(board["availableCommands"], json!([]));
    }
}

#[tokio::test]
async fn a_robot_is_driven_and_set() {
    let bundle = FakeBundle::new().with_online_robot().await;
    let start = json!({ "command": "start", "regionId": null });
    assert_eq!(told(&bundle, "control_robot", start).await, true);
    assert_eq!(bundle.gateway.sent.lock().await.len(), 1);

    let change = json!({ "setting": "language", "value": "pl-PL_1" });
    assert_eq!(told(&bundle, "change_setting", change).await, true);
    let changed = SettingChange {
        id: "language".to_owned(),
        value: "pl-PL_1".to_owned(),
    };
    assert_eq!(*bundle.gateway.changed.lock().await, [changed]);

    let wrong = json!({ "robotId": ROBOT, "command": "explode" });
    let refused = ask(&bundle, "control_robot", wrong).await;
    assert_eq!(refused.map_err(|error| error.code).err(), Some("other"));
}

#[tokio::test]
async fn the_rooms_of_a_map_are_kept_and_only_a_search_numbers_them() {
    let bundle = FakeBundle::new().with_online_robot().await;
    let mut layout = json!({
        "names": [{ "place": [1, 2], "name": "Kitchen" }],
        "dividers": [[[0, 0], [0, 900]]],
        "joins": [[[1, 1], [2, 2]]],
        "walls": [[[3, 3], [4, 4]]],
        "gone": [[[5, 5], [6, 6]]],
        "numbers": [{ "place": [7, 7], "number": 7 }],
        "labels": [{ "number": 7, "name": "Kitchen" }],
    });
    let save = json!({ "mapId": "m", "layout": layout });
    assert_eq!(told(&bundle, "save_layout", save).await, Value::Null);
    let kept = told(&bundle, "get_layout", json!({ "mapId": "m" })).await;
    layout["numbers"] = json!([]);
    assert_eq!(kept, layout);
    let other = told(&bundle, "get_layout", json!({ "mapId": "other" })).await;
    assert_eq!(other["names"], json!([]));
}

#[tokio::test]
async fn the_past_of_a_robot_can_be_read() {
    let bundle = FakeBundle::new().with_online_robot().await;
    let runs = vec![walked()];
    bundle
        .floors
        .runs
        .lock()
        .await
        .insert(ROBOT.to_owned(), runs);
    *bundle.gateway.said.lock().await = [
        TrafficSource::Sent,
        TrafficSource::Received,
        TrafficSource::Session,
    ]
    .into_iter()
    .zip(1..)
    .map(|(source, seq)| TrafficEntry {
        seq,
        at_ms: 5,
        source,
        topic: "cmd".to_owned(),
        payload: "{}".to_owned(),
    })
    .collect();

    let runs = told(&bundle, "get_runs", json!({})).await;
    assert_eq!(runs[0]["id"], "12");
    let fields = told(&bundle, "get_diagnostics", json!({})).await;
    assert_eq!(fields, json!([{ "path": "batPct", "value": "88" }]));
    let said = told(&bundle, "get_traffic", json!({ "after": 1 })).await;
    let sources: Vec<_> = said.as_array().expect("list").iter().collect();
    assert_eq!(sources.len(), 2);
    assert_eq!(sources[0]["source"], "received");
    assert_eq!(sources[1]["source"], "session");
}

#[tokio::test]
async fn a_failure_has_a_stable_name() {
    let bundle = FakeBundle::new();
    let missing = ask(&bundle, "get_dashboard", json!({ "robotId": ROBOT })).await;
    let error = missing.expect_err("not paired");
    assert_eq!(error.code, "other");
    assert!(error.message.contains("not paired"));

    let survey = json!({ "robotId": ROBOT, "rooms": [[[0, 0]]], "thorough": false });
    assert!(ask(&bundle, "recognize_rooms", survey).await.is_err());
    let problem = json!({ "message": "x".repeat(10_000) });
    let reported = ask(&bundle, "report_problem", problem).await;
    assert_eq!(reported.expect("kept"), Value::Null);
}
