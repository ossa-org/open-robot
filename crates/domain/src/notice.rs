use crate::{Fault, MissionPhase};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NoticeLevel {
    Info,
    Warning,
}

/// The one thing worth telling the person about a robot right now.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Notice {
    pub level: NoticeLevel,
    pub title: String,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Copy)]
pub struct NoticeInput<'a> {
    pub phase: &'a MissionPhase,
    pub fault: Option<Fault>,
    pub not_ready: u16,
    pub bin_full: bool,
    pub lost_for_secs: Option<u64>,
}

/// A robot needs a moment to find itself after it leaves the dock. One that is drawing a new
/// map reports no place at all until the map is done, so it is never called lost.
const LOST_AFTER_SECS: u64 = 45;

impl Notice {
    /// What to try when a robot cannot be reached. One that refuses the connection has power
    /// and Wi-Fi, so it is restarting or holds its only session with another app.
    pub fn unreachable(refuses: bool) -> Self {
        let (title, detail) = if refuses {
            (
                "The robot is on Wi‑Fi, but won’t connect",
                "It takes one connection at a time, so close the iRobot app. After a restart it needs a few minutes.",
            )
        } else {
            (
                "The robot doesn’t answer",
                "Check that it has power and uses the same Wi‑Fi as this computer.",
            )
        };
        Self {
            level: NoticeLevel::Info,
            title: title.to_owned(),
            detail: Some(detail.to_owned()),
        }
    }

    /// Picks the most important notice: a fault, then a lost robot, then a refusal.
    pub fn pick(input: NoticeInput<'_>) -> Option<Self> {
        if let Some(fault) = input.fault {
            return Some(Self {
                level: NoticeLevel::Warning,
                title: fault
                    .description()
                    .map_or_else(|| format!("Error {}", fault.code()), str::to_owned),
                detail: fault.advice().map(str::to_owned),
            });
        }
        if input.phase.is_driving()
            && *input.phase != MissionPhase::Training
            && input
                .lost_for_secs
                .is_some_and(|seconds| seconds >= LOST_AFTER_SECS)
        {
            return Some(Self {
                level: NoticeLevel::Warning,
                title: "The robot can’t tell where it is".to_owned(),
                detail: Some(
                    "Turn on the lights, then wipe the camera on top and the sensors underneath."
                        .to_owned(),
                ),
            });
        }
        if let Some(text) = refusal_text(input.not_ready) {
            return Some(Self {
                level: NoticeLevel::Info,
                title: text.to_owned(),
                detail: None,
            });
        }
        if input.bin_full {
            return Some(Self {
                level: NoticeLevel::Info,
                title: "The bin is full".to_owned(),
                detail: None,
            });
        }
        None
    }
}

/// Why a robot refuses to start, from `cleanMissionStatus.notReady`.
///
/// Codes without a known meaning return `None`. Robots raise some of them for a
/// few seconds after docking, so they are not worth a warning on their own.
pub fn refusal_text(code: u16) -> Option<&'static str> {
    let text = match code {
        1 => "Too close to a drop",
        2 => "Both wheels are off the floor",
        3 => "The left wheel is off the floor",
        4 => "The right wheel is off the floor",
        6 => "Clear the brushes",
        7 => "Put the bin back",
        8 | 21 | 25..=28 => "Restart the robot",
        9 | 18 => "Updating its software",
        10 => "Too close to a virtual wall",
        15 => "The battery is too low to start",
        16 => "The bin is full",
        24 => "The map version is out of date",
        31 => "Fill the tank",
        32 => "Close the lid",
        33 => "The bumper is stuck",
        34 | 35 => "Attach a pad",
        36 => "The base can’t empty the bin",
        23 | 37 | 38 => "The battery is not detected",
        39 => "Saving the map",
        51 | 67 => "The camera has a problem",
        57 => "Move the robot a little, then resume",
        _ => return None,
    };
    Some(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn quiet(phase: &MissionPhase) -> NoticeInput<'_> {
        NoticeInput {
            phase,
            fault: None,
            not_ready: 0,
            bin_full: false,
            lost_for_secs: None,
        }
    }

    #[test]
    fn a_healthy_robot_has_nothing_to_say() {
        assert_eq!(Notice::pick(quiet(&MissionPhase::Cleaning)), None);
    }

    #[test]
    fn an_unreachable_robot_gets_advice_that_fits_the_cause() {
        assert_ne!(Notice::unreachable(true), Notice::unreachable(false));
        assert!(Notice::unreachable(true).detail.is_some());
    }

    #[test]
    fn a_fault_wins_over_everything_else() {
        let notice = Notice::pick(NoticeInput {
            fault: Fault::from_code(1010),
            not_ready: 39,
            bin_full: true,
            lost_for_secs: Some(600),
            ..quiet(&MissionPhase::Stuck)
        })
        .expect("notice");
        assert_eq!(notice.title, "Could not find the way back");
        assert!(notice.detail.is_some());
    }

    #[test]
    fn a_robot_gets_time_to_find_itself_before_it_counts_as_lost() {
        let leaving = NoticeInput {
            lost_for_secs: Some(10),
            ..quiet(&MissionPhase::Cleaning)
        };
        assert_eq!(Notice::pick(leaving), None);
        let lost = NoticeInput {
            lost_for_secs: Some(45),
            ..quiet(&MissionPhase::Cleaning)
        };
        assert_eq!(
            Notice::pick(lost).expect("notice").level,
            NoticeLevel::Warning
        );
    }

    #[test]
    fn a_robot_that_draws_a_new_map_is_not_lost() {
        let mapping = NoticeInput {
            lost_for_secs: Some(600),
            ..quiet(&MissionPhase::Training)
        };
        assert_eq!(Notice::pick(mapping), None);
    }

    #[test]
    fn a_docked_robot_is_never_lost() {
        let docked = NoticeInput {
            lost_for_secs: Some(600),
            ..quiet(&MissionPhase::Docked)
        };
        assert_eq!(Notice::pick(docked), None);
    }

    #[test]
    fn lifted_wheels_are_named_and_unknown_codes_stay_quiet() {
        assert_eq!(refusal_text(2), Some("Both wheels are off the floor"));
        assert_eq!(refusal_text(68), None);
        assert_eq!(refusal_text(0), None);
    }

    #[test]
    fn a_robot_that_will_not_start_says_why() {
        for code in 1..=100 {
            let notice = Notice::pick(NoticeInput {
                not_ready: code,
                ..quiet(&MissionPhase::Docked)
            });
            assert_eq!(notice.map(|one| one.title).as_deref(), refusal_text(code));
        }
        assert_eq!(refusal_text(7), Some("Put the bin back"));
        assert_eq!(refusal_text(28), Some("Restart the robot"));
        assert_eq!(refusal_text(99), None);
    }

    #[test]
    fn a_fault_without_a_name_shows_its_number() {
        let notice = Notice::pick(NoticeInput {
            fault: Fault::from_code(999),
            ..quiet(&MissionPhase::Stuck)
        });
        assert_eq!(notice.map(|one| one.title).as_deref(), Some("Error 999"));
    }
}
