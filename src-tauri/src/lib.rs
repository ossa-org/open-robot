mod api;
mod log;
mod menu;
mod state;
mod tray;

use open_robot_api::{Follower, release_robots};
use state::AppState;
use tauri::{Emitter, Manager, RunEvent, WindowEvent};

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
            let mut follower = Follower::new(services.clone());
            app.manage(state);
            tray::build(&handle)?;
            tauri::async_runtime::spawn(async move {
                while let Some(robots) = follower.next().await {
                    for robot_id in robots {
                        let _ = handle.emit("robot-changed", robot_id.as_str());
                    }
                    tray::refresh(&handle, &services).await;
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            api::ask,
            api::export_text,
            api::export_robots,
            api::import_robots,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Open Robot")
        .run(|app, event| match event {
            RunEvent::Exit => {
                let services = app.state::<AppState>().services.clone();
                tauri::async_runtime::block_on(release_robots(&services));
            }
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => tray::open_window(app),
            _ => {}
        });
}
