use open_robot_domain::{NoticeLevel, RobotCommand};

use crate::dto::DashboardView;
use crate::ports::LinkState;

/// How urgent the state of a robot is, from the least to the most.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Tone {
    Off,
    Waiting,
    Ready,
    Working,
    Warning,
}

/// A robot in one line, for places that are not its own window.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Summary {
    pub name: String,
    pub status: &'static str,
    pub tone: Tone,
}

impl From<&DashboardView> for Summary {
    fn from(dashboard: &DashboardView) -> Self {
        let robot = &dashboard.robot;
        let name = robot.name.clone().or_else(|| robot.model.clone());
        Self {
            name: name.unwrap_or_else(|| "Roomba".to_owned()),
            status: status(dashboard),
            tone: tone(dashboard),
        }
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
    let battery = dashboard.battery_percent();
    match dashboard.phase.as_str() {
        "unknown" => "Connecting…",
        "docked" if battery == Some(100) => "Ready",
        "docked" => "Charging",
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

fn tone(dashboard: &DashboardView) -> Tone {
    match dashboard.snapshot.link {
        LinkState::Online => {}
        LinkState::Closed => return Tone::Off,
        LinkState::Connecting | LinkState::Retrying => return Tone::Waiting,
        LinkState::Rejected => return Tone::Warning,
    }
    let warns = dashboard
        .notice
        .as_ref()
        .is_some_and(|notice| notice.level == NoticeLevel::Warning);
    match dashboard.phase.as_str() {
        "unknown" => Tone::Waiting,
        "stuck" => Tone::Warning,
        _ if warns => Tone::Warning,
        "cleaning" | "returning" | "training" | "emptying" => Tone::Working,
        _ => Tone::Ready,
    }
}

/// What a button for a command says.
pub fn command_label(command: RobotCommand) -> &'static str {
    match command {
        RobotCommand::Start => "Clean",
        RobotCommand::Pause => "Pause",
        RobotCommand::Resume => "Continue",
        RobotCommand::Stop => "Stop",
        RobotCommand::Dock => "Send to Base",
        RobotCommand::Train => "Build New Map",
    }
}

#[cfg(test)]
mod tests {
    use open_robot_domain::Notice;

    use super::*;
    use crate::dto::PairedRobotView;
    use crate::ports::RobotSnapshot;

    fn dashboard(link: LinkState, phase: &str) -> DashboardView {
        DashboardView {
            robot: PairedRobotView {
                id: "A1".to_owned(),
                name: None,
                model: Some("i755840".to_owned()),
                address: "192.168.1.2".to_owned(),
            },
            phase: phase.to_owned(),
            available_commands: Vec::new(),
            notice: None,
            snapshot: RobotSnapshot {
                link,
                ..RobotSnapshot::default()
            },
            survey: None,
        }
    }

    fn summary(link: LinkState, phase: &str) -> (&'static str, Tone) {
        let summary = Summary::from(&dashboard(link, phase));
        assert_eq!(summary.name, "i755840");
        (summary.status, summary.tone)
    }

    #[test]
    fn a_robot_is_summed_up_in_words_and_a_tone() {
        use LinkState::{Closed, Online, Rejected, Retrying};
        assert_eq!(summary(Online, "cleaning"), ("Cleaning", Tone::Working));
        assert_eq!(summary(Online, "docked"), ("Charging", Tone::Ready));
        assert_eq!(summary(Online, "stuck"), ("Stuck", Tone::Warning));
        assert_eq!(summary(Online, "unknown"), ("Connecting…", Tone::Waiting));
        assert_eq!(summary(Closed, "unknown"), ("Not connected", Tone::Off));
        assert_eq!(
            summary(Retrying, "unknown"),
            ("Not reachable", Tone::Waiting)
        );
        assert_eq!(
            summary(Rejected, "unknown"),
            ("Needs pairing", Tone::Warning)
        );
    }

    #[test]
    fn a_warning_outweighs_the_work() {
        let mut lost = dashboard(LinkState::Online, "cleaning");
        lost.notice = Some(Notice {
            level: NoticeLevel::Warning,
            title: "Lost".to_owned(),
            detail: None,
        });
        assert_eq!(Summary::from(&lost).tone, Tone::Warning);
    }
}
