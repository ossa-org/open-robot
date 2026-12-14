use std::convert::Infallible;
use std::path::Path;
use std::sync::Arc;

use futures::Stream;
use open_home_plugin::protocol::{Caller, Level};
use open_home_plugin::view::axum::extract::State;
use open_home_plugin::view::axum::http::StatusCode;
use open_home_plugin::view::axum::response::sse::{Event, KeepAlive, Sse};
use open_home_plugin::view::axum::response::{IntoResponse, Response};
use open_home_plugin::view::axum::routing::{get, post};
use open_home_plugin::view::axum::{Json, Router};
use open_home_plugin::view::{Person, Problem, files};
use open_robot_api::{ApiError, Request};
use serde_json::{Value, json};
use tokio::sync::broadcast::error::RecvError;

use crate::RobotPlugin;
use crate::rights::{check, level};

/// The interface and what it asks. `web` is the folder of the built interface.
pub fn view(plugin: Arc<RobotPlugin>, web: &Path) -> Router {
    Router::new()
        .route("/api/ask", post(ask))
        .route("/api/changes", get(changes))
        .route("/api/me", get(me))
        .with_state(plugin)
        .merge(files(web))
}

/// Answers even when the person leaves in the meantime, so nothing stops halfway.
async fn ask(
    State(plugin): State<Arc<RobotPlugin>>,
    Person(caller): Person,
    Json(request): Json<Request>,
) -> Response {
    if let Err(refused) = check(&caller, &request) {
        return Problem(refused).into_response();
    }
    let kind = Shape::of(&request);
    let answer = tokio::spawn(async move { plugin.answer(request).await }).await;
    match answer {
        Ok(Ok(value)) => Json(kind.fit(value, &caller)).into_response(),
        Ok(Err(error)) => failed(error),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

/// The interface branches on the code, so an error keeps the form it has on a desktop.
fn failed(error: ApiError) -> Response {
    (StatusCode::UNPROCESSABLE_ENTITY, Json(error)).into_response()
}

/// Answers that depend on who asks.
#[derive(Clone, Copy)]
enum Shape {
    Robots,
    Dashboard,
    Plain,
}

impl Shape {
    fn of(request: &Request) -> Self {
        match request {
            Request::ListRobots => Self::Robots,
            Request::GetDashboard { .. } => Self::Dashboard,
            _ => Self::Plain,
        }
    }

    /// Leaves out robots the person may not see and commands they may not give.
    fn fit(self, mut value: Value, caller: &Caller) -> Value {
        match (self, &mut value) {
            (Self::Robots, Value::Array(robots)) => robots.retain_mut(|robot| {
                let level = robot["id"].as_str().and_then(|id| level(caller, id));
                robot["level"] = json!(level);
                level.is_some()
            }),
            (Self::Dashboard, dashboard) => {
                let robot = dashboard["robot"]["id"].as_str().unwrap_or_default();
                if !caller.may(robot, Level::Control) {
                    dashboard["availableCommands"] = json!([]);
                    dashboard["settings"] = json!([]);
                    dashboard["rooms"] = json!([]);
                }
            }
            _ => {}
        }
        value
    }
}

async fn me(Person(caller): Person) -> Json<Value> {
    Json(json!({ "adds": caller.may_all(Level::Manage) }))
}

/// The ids of robots that changed. After a gap all of them are named again by the next reports.
async fn changes(
    State(plugin): State<Arc<RobotPlugin>>,
    Person(caller): Person,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let start = (plugin.changes(), caller);
    let events = futures::stream::unfold(start, |(mut changes, caller)| async move {
        loop {
            match changes.recv().await {
                Ok(robot) if caller.may(&robot, Level::View) => {
                    return Some((Ok(Event::default().data(robot)), (changes, caller)));
                }
                Ok(_) | Err(RecvError::Lagged(_)) => {}
                Err(RecvError::Closed) => return None,
            }
        }
    });
    Sse::new(events).keep_alive(KeepAlive::default())
}
