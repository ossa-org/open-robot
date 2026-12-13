mod api;
mod log;
mod menu;
mod state;
mod tray;

use std::collections::HashMap;

use open_robot_app::{AppServices, FloorRecorder, ListPairedRobots, ListPairedRobotsQuery};
use open_robot_domain::RobotId;
use serde::Serialize;
use state::AppState;
use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent};
use tokio::sync::broadcast::Receiver;
use tokio::sync::broadcast::error::{RecvError, TryRecvError};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RobotChanged {
    robot_id: String,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            tray::open_window(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .menu(menu::build)
        .on_menu_event(|app, event| {
            let id = event.id().as_ref();
            if !tray::handle(app, id) {
                menu::forward(app, id);
            }
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                tray::hide_window(window);
            }
        })
        .setup(|app| {
            let handle = app.handle().clone();
            let state = tauri::async_runtime::block_on(AppState::bootstrap(&handle))
                .map_err(std::io::Error::other)?;
            let services = state.services.clone();
            let changes = services.gateway.subscribe();
            app.manage(state);
            tray::build(&handle)?;
            tauri::async_runtime::spawn(follow_robots(handle, services, changes));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            api::list_robots,
            api::discover_robots,
            api::pair_robot,
            api::rename_robot,
            api::forget_robot,
            api::connect_robot,
            api::control_robot,
            api::recognize_rooms,
            api::change_setting,
            api::get_dashboard,
            api::get_runs,
            api::get_layout,
            api::save_layout,
            api::get_diagnostics,
            api::get_traffic,
            api::export_text,
            api::export_robots,
            api::import_robots,
            api::report_problem,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Open Robot")
        .run(|app, event| match event {
            RunEvent::Exit => {
                let services = app.state::<AppState>().services.clone();
                tauri::async_runtime::block_on(release_robots(services));
            }
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => tray::open_window(app),
            _ => {}
        });
}

/// Records what robots report and tells the interface which of them changed.
///
/// A burst of reports becomes one update per robot. Falling behind loses nothing but
/// duplicates, because every update reads the latest snapshot.
async fn follow_robots(app: AppHandle, services: AppServices, mut changes: Receiver<RobotId>) {
    let mut recorder = FloorRecorder::new(services.clone());
    loop {
        let mut changed = HashMap::new();
        match changes.recv().await {
            Ok(robot_id) => {
                changed.insert(robot_id.as_str().to_owned(), robot_id);
            }
            Err(RecvError::Lagged(_)) => continue,
            Err(RecvError::Closed) => return,
        }
        loop {
            match changes.try_recv() {
                Ok(robot_id) => {
                    changed.insert(robot_id.as_str().to_owned(), robot_id);
                }
                Err(TryRecvError::Lagged(_)) => {}
                Err(TryRecvError::Empty | TryRecvError::Closed) => break,
            }
        }
        for (id, robot_id) in changed {
            if let Err(error) = recorder.observe(&robot_id).await {
                tracing::warn!(error = %error, "run was not recorded");
            }
            let _ = app.emit("robot-changed", RobotChanged { robot_id: id });
        }
        tray::refresh(&app, &services).await;
    }
}

/// Says goodbye to every robot, which frees its only local connection right away.
async fn release_robots(services: AppServices) {
    let Ok(robots) = ListPairedRobots::new(services.clone())
        .execute(ListPairedRobotsQuery)
        .await
    else {
        return;
    };
    for robot in robots {
        if let Ok(robot_id) = RobotId::parse(&robot.id) {
            let _ = services.gateway.disconnect(&robot_id).await;
        }
    }
}
