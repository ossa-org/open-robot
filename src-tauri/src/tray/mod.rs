//! The menu bar icon. It shows whether a robot works or needs help, and starts or stops it.

mod mark;

use std::sync::Mutex;
use std::time::Duration;

use mark::{FRAMES, Mark};
use open_robot_app::{
    AppServices, CommandOutcome, ControlRobot, ControlRobotCommand, DashboardView, GetDashboard,
    GetDashboardQuery, LinkState, ListPairedRobots, ListPairedRobotsQuery,
};
use open_robot_domain::{NoticeLevel, RobotCommand};
use tauri::menu::{Menu, MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, Window, Wry};
use tauri_plugin_dialog::DialogExt;

use crate::state::AppState;

const TRAY_ID: &str = "robots";
const PREFIX: &str = "tray:";
const FRAME_EVERY: Duration = Duration::from_millis(110);

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Condition {
    Offline,
    Rest,
    Working,
    Alert,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct TrayRobot {
    id: String,
    name: String,
    status: String,
    condition: Condition,
    commands: Vec<RobotCommand>,
}

/// What the menu bar shows now, kept to leave an open menu alone until something changes.
#[derive(Default)]
pub struct TrayState(Mutex<Option<Vec<TrayRobot>>>);

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    app.manage(TrayState::default());
    TrayIconBuilder::with_id(TRAY_ID)
        .icon_templated(mark::image(Mark::Offline))
        .tooltip("Open Robot")
        .menu(&menu(app, &[])?)
        .build(app)?;
    tauri::async_runtime::spawn(animate(app.clone()));
    Ok(())
}

/// Reads every paired robot and redraws the menu when one of them changed.
pub async fn refresh(app: &AppHandle, services: &AppServices) {
    let robots = read_robots(services).await;
    let state = app.state::<TrayState>();
    {
        let Ok(mut shown) = state.0.lock() else {
            return;
        };
        if shown.as_ref() == Some(&robots) {
            return;
        }
        *shown = Some(robots.clone());
    }
    if let Err(error) = show(app, &robots) {
        tracing::warn!(%error, "the menu bar icon was not updated");
    }
}

/// Runs a menu bar item. Returns `false` for an item that belongs elsewhere.
pub fn handle(app: &AppHandle, id: &str) -> bool {
    let Some(action) = id.strip_prefix(PREFIX) else {
        return false;
    };
    match action.split_once(':') {
        Some((command, robot_id)) => {
            tauri::async_runtime::spawn(control(
                app.clone(),
                command.to_owned(),
                robot_id.to_owned(),
            ));
        }
        None if action == "quit" => app.exit(0),
        None => open_window(app),
    }
    true
}

async fn control(app: AppHandle, command: String, robot_id: String) {
    let services = app.state::<AppState>().services.clone();
    services.surveys.stop(&robot_id);
    let outcome = ControlRobot::new(services)
        .execute(ControlRobotCommand {
            robot_id,
            command,
            region_id: None,
        })
        .await;
    let problem = match outcome {
        Ok(CommandOutcome::Accepted) => return,
        Ok(_) => "The robot didn’t respond".to_owned(),
        Err(error) => {
            tracing::warn!(%error, "a menu bar command failed");
            error.to_string()
        }
    };
    app.dialog()
        .message(problem)
        .title("Open Robot")
        .show(|_| {});
}

pub fn open_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Puts the window away. The robots stay connected, runs are still recorded, and the menu bar icon,
/// the Dock or another start of the app brings the window back.
pub fn hide_window(window: &Window) {
    if window.is_fullscreen().unwrap_or(false) {
        let _ = window.set_fullscreen(false);
    }
    if let Err(error) = window.hide() {
        tracing::warn!(%error, "the window was not hidden");
    }
}

fn show(app: &AppHandle, robots: &[TrayRobot]) -> tauri::Result<()> {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return Ok(());
    };
    tray.set_menu(Some(menu(app, robots)?))?;
    tray.set_tooltip(Some(tooltip(robots)))?;
    let mark = match condition(robots) {
        Condition::Offline => Mark::Offline,
        Condition::Rest => Mark::Rest,
        Condition::Working => Mark::Working(0),
        Condition::Alert => Mark::Alert,
    };
    tray.set_icon_templated(Some(mark::image(mark)))
}

/// Turns the ring for as long as a robot works.
async fn animate(app: AppHandle) {
    let mut frame = 0;
    loop {
        tokio::time::sleep(FRAME_EVERY).await;
        let working = app.state::<TrayState>().0.lock().is_ok_and(|shown| {
            condition(shown.as_deref().unwrap_or_default()) == Condition::Working
        });
        if !working {
            frame = 0;
            continue;
        }
        frame = (frame + 1) % FRAMES;
        if let Some(tray) = app.tray_by_id(TRAY_ID) {
            let _ = tray.set_icon_templated(Some(mark::image(Mark::Working(frame))));
        }
    }
}

fn menu(app: &AppHandle, robots: &[TrayRobot]) -> tauri::Result<Menu<Wry>> {
    let mut builder = MenuBuilder::new(app);
    for robot in robots {
        let title = format!("{}: {}", robot.name, robot.status);
        if robot.commands.is_empty() {
            let item = MenuItemBuilder::new(title).enabled(false).build(app)?;
            builder = builder.item(&item);
            continue;
        }
        let mut submenu = SubmenuBuilder::new(app, title);
        for command in &robot.commands {
            submenu = submenu.text(
                format!("{PREFIX}{}:{}", command.name(), robot.id),
                command_label(*command),
            );
        }
        builder = builder.item(&submenu.build()?);
    }
    if !robots.is_empty() {
        builder = builder.separator();
    }
    builder
        .text(format!("{PREFIX}open"), "Show Window")
        .text(format!("{PREFIX}quit"), "Quit Open Robot")
        .build()
}

async fn read_robots(services: &AppServices) -> Vec<TrayRobot> {
    let paired = ListPairedRobots::new(services.clone())
        .execute(ListPairedRobotsQuery)
        .await
        .unwrap_or_default();
    let mut robots = Vec::new();
    for robot in paired {
        let dashboard = GetDashboard::new(services.clone())
            .execute(GetDashboardQuery { robot_id: robot.id })
            .await;
        if let Ok(dashboard) = dashboard {
            robots.push(tray_robot(&dashboard));
        }
    }
    robots
}

fn tray_robot(dashboard: &DashboardView) -> TrayRobot {
    let robot = &dashboard.robot;
    let warning = dashboard
        .notice
        .as_ref()
        .is_some_and(|notice| notice.level == NoticeLevel::Warning);
    let condition = match dashboard.phase.as_str() {
        _ if dashboard.snapshot.link != LinkState::Online => Condition::Offline,
        "unknown" => Condition::Offline,
        "stuck" => Condition::Alert,
        _ if warning => Condition::Alert,
        "cleaning" | "returning" | "training" | "emptying" => Condition::Working,
        _ => Condition::Rest,
    };
    TrayRobot {
        id: robot.id.clone(),
        name: robot
            .name
            .clone()
            .or_else(|| robot.model.clone())
            .unwrap_or_else(|| "Roomba".to_owned()),
        status: status(dashboard).to_owned(),
        condition,
        commands: dashboard
            .available_commands
            .iter()
            .copied()
            .filter(|command| *command != RobotCommand::Train)
            .collect(),
    }
}

fn status(dashboard: &DashboardView) -> &'static str {
    match dashboard.snapshot.link {
        LinkState::Online => {}
        LinkState::Closed => return "Not connected",
        LinkState::Connecting => return "Connecting…",
        LinkState::Retrying => return "Not reachable",
        LinkState::Rejected => return "Needs pairing",
    }
    match dashboard.phase.as_str() {
        "unknown" => "Connecting…",
        "docked" => "On its base",
        "idle" | "stopped" => "Standing by",
        "completed" => "Done",
        "cleaning" => "Cleaning",
        "returning" => "Going to base",
        "paused" => "Paused",
        "stuck" => "Stuck",
        "emptying" => "Emptying the bin",
        "training" => "Mapping",
        "recharging" => "Charging to continue",
        _ => "Busy",
    }
}

fn command_label(command: RobotCommand) -> &'static str {
    match command {
        RobotCommand::Start => "Clean",
        RobotCommand::Pause => "Pause",
        RobotCommand::Resume => "Continue",
        RobotCommand::Stop => "Stop",
        RobotCommand::Dock => "Send to Base",
        RobotCommand::Train => "Build New Map",
    }
}

/// The most pressing condition wins, so one stuck robot is seen among several.
fn condition(robots: &[TrayRobot]) -> Condition {
    robots
        .iter()
        .map(|robot| robot.condition)
        .max()
        .unwrap_or(Condition::Offline)
}

fn tooltip(robots: &[TrayRobot]) -> String {
    if robots.is_empty() {
        return "Open Robot".to_owned();
    }
    robots
        .iter()
        .map(|robot| format!("{}: {}", robot.name, robot.status))
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use open_robot_app::{PairedRobotView, RobotSnapshot};
    use open_robot_domain::Notice;

    fn dashboard(link: LinkState, phase: &str) -> DashboardView {
        DashboardView {
            survey: None,
            robot: PairedRobotView {
                id: "A1".to_owned(),
                name: Some("Dusty".to_owned()),
                model: None,
                address: "192.168.1.2".to_owned(),
            },
            phase: phase.to_owned(),
            available_commands: vec![RobotCommand::Start, RobotCommand::Train],
            notice: None,
            snapshot: RobotSnapshot {
                link,
                ..RobotSnapshot::default()
            },
        }
    }

    #[test]
    fn a_robot_is_summed_up_for_the_menu_bar() {
        let working = tray_robot(&dashboard(LinkState::Online, "cleaning"));
        assert_eq!(working.condition, Condition::Working);
        assert_eq!(tooltip(&[working]), "Dusty: Cleaning");
        let away = tray_robot(&dashboard(LinkState::Retrying, "unknown"));
        assert_eq!(away.condition, Condition::Offline);
        assert_eq!(away.status, "Not reachable");
    }

    #[test]
    fn building_a_map_is_left_to_the_window() {
        let robot = tray_robot(&dashboard(LinkState::Online, "docked"));
        assert_eq!(robot.commands, [RobotCommand::Start]);
    }

    #[test]
    fn one_robot_in_trouble_outweighs_the_others() {
        let mut lost = dashboard(LinkState::Online, "cleaning");
        lost.notice = Some(Notice {
            level: NoticeLevel::Warning,
            title: "Lost".to_owned(),
            detail: None,
        });
        let robots = [
            tray_robot(&dashboard(LinkState::Online, "cleaning")),
            tray_robot(&lost),
            tray_robot(&dashboard(LinkState::Closed, "unknown")),
        ];
        assert_eq!(condition(&robots), Condition::Alert);
        assert_eq!(condition(&[]), Condition::Offline);
    }
}
