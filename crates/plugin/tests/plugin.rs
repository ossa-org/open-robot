//! The plugin next to a portal that only exists in this test. Nothing listens at the address of
//! the robots, so they stay out of reach.
#![cfg(unix)]

use std::sync::Arc;

use http_body_util::BodyExt;
use open_home_plugin::documents::{Archive, Change, Document, Documents, MemoryDocuments};
use open_home_plugin::protocol::{Caller, Manifest};
use open_home_plugin::testing::FakeHome;
use open_home_plugin::view::axum::Router;
use open_home_plugin::view::axum::body::Body;
use open_home_plugin::view::axum::http::{Request, StatusCode};
use open_robot_api::{MODEL, services_on};
use open_robot_infrastructure::SessionLog;
use open_robot_plugin::{Pictures, RobotPlugin, view};
use serde_json::{Value, json};
use tower::ServiceExt;

const ALA: &str = r#"{"person":"Ala","all":"manage"}"#;
const JAN: &str = r#"{"person":"Jan","things":{"A1":"view"}}"#;

async fn archive(robots: &[(&str, &str)]) -> Archive {
    let documents = MemoryDocuments::default();
    let put = |collection: &str, key: &str, value: Value| {
        Change::Put(Document {
            collection: collection.to_owned(),
            key: key.to_owned(),
            value,
        })
    };
    let changes = robots.iter().flat_map(|(id, name)| {
        let robot = json!({ "id": id, "name": name, "model": "i755840", "address": "127.0.0.1" });
        let password = json!({ "password": ":1:1486937829:secret" });
        [put("robots", id, robot), put("credentials", id, password)]
    });
    documents.apply(changes.collect()).await.expect("documents");
    Archive::make(&documents, MODEL.app, MODEL.version)
        .await
        .expect("archive")
}

async fn start() -> (FakeHome, Router) {
    let (portal, home) = FakeHome::start("open-robot").await.expect("portal");
    let documents = home.documents(MODEL).await.expect("documents");
    let file = tempfile::NamedTempFile::new().expect("file");
    let log = SessionLog::open(file.path()).expect("log");
    let services = services_on(documents, Arc::new(log));
    let plugin = RobotPlugin::start(home.clone(), services, Pictures::default()).await;
    home.attach(plugin.clone());
    (portal, view(plugin, "web".as_ref()))
}

async fn ask(router: &Router, caller: &str, request: Value) -> (StatusCode, Value) {
    let request = Request::post("/api/ask")
        .header(Caller::HEADER, caller)
        .header("content-type", "application/json")
        .body(Body::from(request.to_string()))
        .expect("request");
    let answer = router.clone().oneshot(request).await.expect("answer");
    let status = answer.status();
    let body = answer.into_body().collect().await.expect("body").to_bytes();
    (status, serde_json::from_slice(&body).unwrap_or_default())
}

#[test]
fn the_manifest_names_this_version() {
    let manifest = Manifest::parse(include_str!("../open-home.json")).expect("manifest");
    assert_eq!(manifest.id.to_string(), MODEL.app);
    assert_eq!(manifest.version, MODEL.version);
}

#[tokio::test]
async fn robots_of_the_standalone_app_become_things() {
    let (portal, _) = start().await;
    assert!(portal.things().is_empty());
    let brought = archive(&[("A1", "Dusty"), ("B2", "Upstairs")]).await;
    portal.import(&brought).await.expect("import");
    portal.settle().await.expect("settle");
    let things = portal.things();
    let titles: Vec<_> = things.iter().map(|thing| thing.title.as_str()).collect();
    assert_eq!(titles, ["Dusty", "Upstairs"]);
    assert_eq!(things[0].view.as_deref(), Some("/?robot=A1"));

    let back = Archive::make(portal.documents(), MODEL.app, MODEL.version)
        .await
        .expect("archive");
    assert_eq!(back.documents, brought.documents);
}

#[tokio::test]
async fn the_view_shows_and_allows_what_a_person_may() {
    let (portal, router) = start().await;
    let brought = archive(&[("A1", "Dusty"), ("B2", "Upstairs")]).await;
    portal.import(&brought).await.expect("import");

    let (_, all) = ask(&router, ALA, json!({ "command": "list_robots" })).await;
    assert_eq!(all.as_array().map(Vec::len), Some(2));
    let (_, some) = ask(&router, JAN, json!({ "command": "list_robots" })).await;
    assert_eq!(some.as_array().map(Vec::len), Some(1));
    assert_eq!(some[0]["level"], "view");

    let rename =
        |id: &str| json!({ "command": "rename_robot", "input": { "robotId": id, "name": "Kurz" } });
    let (refused, words) = ask(&router, JAN, rename("A1")).await;
    assert_eq!(
        (refused, &words["code"]),
        (StatusCode::FORBIDDEN, &json!("refused"))
    );
    let (allowed, _) = ask(&router, ALA, rename("A1")).await;
    assert_eq!(allowed, StatusCode::OK);
    portal.settle().await.expect("settle");
    assert_eq!(portal.things()[0].title, "Kurz");

    let forget = json!({ "command": "forget_robot", "input": { "robotId": "A1" } });
    assert_eq!(ask(&router, ALA, forget).await.0, StatusCode::OK);
    portal.settle().await.expect("settle");
    assert_eq!(portal.things().len(), 1);
    let left = portal.documents().all().await.expect("documents");
    assert!(!left.iter().any(|document| document.key.starts_with("A1")));
}

#[tokio::test]
async fn a_robot_out_of_reach_says_so() {
    let (portal, router) = start().await;
    let brought = archive(&[("A1", "Dusty")]).await;
    portal.import(&brought).await.expect("import");
    let clean =
        json!({ "command": "control_robot", "input": { "robotId": "A1", "command": "start" } });
    let (status, words) = ask(&router, ALA, clean).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(words["message"].is_string());
}

#[tokio::test]
async fn somebody_who_may_only_look_gets_nothing_to_press() {
    let (portal, router) = start().await;
    portal
        .import(&archive(&[("A1", "Dusty")]).await)
        .await
        .expect("import");
    let look = json!({ "command": "get_dashboard", "input": { "robotId": "A1" } });
    let (status, board) = ask(&router, JAN, look).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(board["availableCommands"], json!([]));
    assert_eq!(board["settings"], json!([]));
    for (command, input) in [
        ("get_traffic", json!({ "robotId": "A1", "after": 0 })),
        ("get_diagnostics", json!({ "robotId": "A1" })),
        ("get_dashboard", json!({ "robotId": "B2" })),
        ("discover_robots", json!({})),
    ] {
        let request = json!({ "command": command, "input": input });
        let (status, _) = ask(&router, JAN, request).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{command}");
    }
}

#[tokio::test]
async fn the_interface_is_told_who_may_add_and_what_changed() {
    let (portal, router) = start().await;
    portal
        .import(&archive(&[("A1", "Dusty"), ("B2", "Upstairs")]).await)
        .await
        .expect("import");
    let get = async |path: &str, caller: &str| {
        let request = Request::get(path)
            .header(Caller::HEADER, caller)
            .body(Body::empty())
            .expect("request");
        router.clone().oneshot(request).await.expect("answer")
    };
    for (caller, adds) in [(ALA, true), (JAN, false)] {
        let body = get("/api/me", caller).await.into_body();
        let body = body.collect().await.expect("body").to_bytes();
        let me: Value = serde_json::from_slice(&body).expect("me");
        assert_eq!(me, json!({ "adds": adds }));
    }

    let mut events = get("/api/changes", JAN).await.into_body();
    for id in ["B2", "A1"] {
        let rename =
            json!({ "command": "rename_robot", "input": { "robotId": id, "name": "Kurz" } });
        assert_eq!(ask(&router, ALA, rename).await.0, StatusCode::OK);
    }
    let heard = tokio::time::timeout(std::time::Duration::from_secs(5), events.frame()).await;
    let heard = heard.expect("in time").expect("a frame").expect("an event");
    let words = String::from_utf8(heard.into_data().expect("data").to_vec()).expect("text");
    assert_eq!(words.trim(), "data: A1");
}
