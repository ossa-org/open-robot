use tauri::menu::{
    AboutMetadata, Menu, MenuBuilder, MenuItem, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder,
};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::state::LOG_FILE;

const SIDEBAR_SHORTCUT: &str = if cfg!(target_os = "macos") {
    "Ctrl+Cmd+S"
} else {
    "Ctrl+Shift+S"
};

/// Builds the menu bar. Items of our own are forwarded to the interface as `menu` events.
pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let application = SubmenuBuilder::new(app, "Open Robot")
        .item(&PredefinedMenuItem::about(
            app,
            None,
            Some(AboutMetadata {
                license: Some("MIT OR Apache-2.0".to_owned()),
                copyright: Some(
                    "© 2026 OSSA (Open Source Software Anything) and the Open Robot contributors"
                        .to_owned(),
                ),
                ..AboutMetadata::default()
            }),
        )?)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;
    let file = SubmenuBuilder::new(app, "File")
        .item(&item(app, "add", "Add Robot…", Some("CmdOrCtrl+N"))?)
        .separator()
        .item(&item(app, "import", "Import…", None)?)
        .item(&item(app, "export", "Export…", None)?)
        .separator()
        .close_window()
        .build()?;
    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let robot = SubmenuBuilder::new(app, "Robot")
        .item(&item(app, "rename", "Rename…", None)?)
        .item(&item(app, "map", "Build New Map…", None)?)
        .item(&item(app, "rooms", "Recognize Rooms…", None)?)
        .item(&item(app, "every-room", "Map Every Room…", None)?)
        .item(&item(app, "exportMap", "Export Map…", None)?)
        .separator()
        .item(&item(app, "forget", "Forget…", None)?)
        .build()?;
    let view = SubmenuBuilder::new(app, "View")
        .item(&item(
            app,
            "sidebar",
            "Toggle Sidebar",
            Some(SIDEBAR_SHORTCUT),
        )?)
        .item(&item(app, "details", "Robot Details", Some("CmdOrCtrl+I"))?)
        .separator()
        .item(&item(app, "log", "Show Log", None)?)
        .separator()
        .fullscreen()
        .build()?;
    let window = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .build()?;
    MenuBuilder::new(app)
        .items(&[&application, &file, &edit, &robot, &view, &window])
        .build()
}

pub fn forward(app: &AppHandle, id: &str) {
    if id == "log" {
        show_log(app);
    } else {
        let _ = app.emit("menu", id);
    }
}

fn show_log(app: &AppHandle) {
    let shown = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())
        .and_then(|directory| {
            tauri_plugin_opener::reveal_item_in_dir(directory.join(LOG_FILE))
                .map_err(|error| error.to_string())
        });
    if let Err(error) = shown {
        tracing::warn!(%error, "the log could not be shown");
    }
}

fn item(
    app: &AppHandle,
    id: &str,
    label: &str,
    shortcut: Option<&str>,
) -> tauri::Result<MenuItem<Wry>> {
    let builder = MenuItemBuilder::with_id(id, label);
    match shortcut {
        Some(shortcut) => builder.accelerator(shortcut).build(app),
        None => builder.build(app),
    }
}
