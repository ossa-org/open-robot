use std::path::PathBuf;

use open_robot_api::{ApiError, Request, answer};
use open_robot_infrastructure::write_private;
use serde_json::Value;
use tauri::{AppHandle, State};

use crate::state::AppState;

/// Answers a request of the interface. The interface asks for the list again after every change
/// to it, so the menu bar follows it from here.
#[tauri::command]
pub async fn ask(
    app: AppHandle,
    state: State<'_, AppState>,
    request: Request,
) -> Result<Value, ApiError> {
    if matches!(request, Request::ListRobots) {
        crate::tray::refresh(&app, &state.services).await;
    }
    answer(&state.services, request).await
}

/// Writes what the person chose to export to a file only they can read.
#[tauri::command]
pub async fn export_text(path: PathBuf, contents: String) -> Result<(), ApiError> {
    write_private(&path, &contents).map_err(file_error)
}

/// Writes the backup straight to disk, so the passwords never pass through the interface.
#[tauri::command]
pub async fn export_robots(state: State<'_, AppState>, path: PathBuf) -> Result<(), ApiError> {
    let backup = state.services.backups.make().await?;
    write_private(&path, &backup).map_err(file_error)
}

/// Reads a backup of the app or of its plugin in Open Home.
#[tauri::command]
pub async fn import_robots(state: State<'_, AppState>, path: PathBuf) -> Result<(), ApiError> {
    let backup = std::fs::read(&path).map_err(file_error)?;
    Ok(state.services.backups.bring_in(&backup).await?)
}

fn file_error(error: std::io::Error) -> ApiError {
    tracing::warn!(%error, "a chosen file failed");
    ApiError {
        code: "file",
        message: error.to_string(),
    }
}
