use crate::MissionPhase;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RobotCommand {
    Start,
    Pause,
    Resume,
    Stop,
    Dock,
    Train,
}

impl RobotCommand {
    pub const ALL: [Self; 6] = [
        Self::Start,
        Self::Pause,
        Self::Resume,
        Self::Stop,
        Self::Dock,
        Self::Train,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Self::Start => "start",
            Self::Pause => "pause",
            Self::Resume => "resume",
            Self::Stop => "stop",
            Self::Dock => "dock",
            Self::Train => "train",
        }
    }

    pub fn from_name(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|command| command.name() == name)
    }

    pub fn is_available_in(self, phase: &MissionPhase) -> bool {
        match self {
            Self::Start => matches!(
                phase,
                MissionPhase::Docked
                    | MissionPhase::Idle
                    | MissionPhase::Stopped
                    | MissionPhase::Completed
            ),
            Self::Pause => matches!(
                phase,
                MissionPhase::Cleaning | MissionPhase::Returning | MissionPhase::Training
            ),
            Self::Resume => matches!(phase, MissionPhase::Paused | MissionPhase::Stuck),
            Self::Stop => matches!(
                phase,
                MissionPhase::Cleaning
                    | MissionPhase::Returning
                    | MissionPhase::Paused
                    | MissionPhase::Stuck
                    | MissionPhase::Training
                    | MissionPhase::Recharging
            ),
            Self::Dock => matches!(
                phase,
                MissionPhase::Cleaning
                    | MissionPhase::Paused
                    | MissionPhase::Stopped
                    | MissionPhase::Stuck
                    | MissionPhase::Idle
                    | MissionPhase::Completed
                    | MissionPhase::Training
            ),
            Self::Train => matches!(phase, MissionPhase::Docked),
        }
    }

    pub fn available_in(phase: &MissionPhase) -> Vec<Self> {
        Self::ALL
            .into_iter()
            .filter(|command| command.is_available_in(phase))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn docked_robot_can_start_but_not_dock_again() {
        let available = RobotCommand::available_in(&MissionPhase::Docked);
        assert_eq!(available, vec![RobotCommand::Start, RobotCommand::Train]);
    }

    #[test]
    fn cleaning_robot_can_pause_stop_or_dock() {
        let available = RobotCommand::available_in(&MissionPhase::Cleaning);
        assert_eq!(
            available,
            vec![RobotCommand::Pause, RobotCommand::Stop, RobotCommand::Dock]
        );
    }

    #[test]
    fn paused_robot_can_resume_stop_or_dock() {
        let available = RobotCommand::available_in(&MissionPhase::Paused);
        assert_eq!(
            available,
            vec![RobotCommand::Resume, RobotCommand::Stop, RobotCommand::Dock]
        );
    }

    #[test]
    fn unrecognized_phase_allows_no_commands() {
        let phase = MissionPhase::Unrecognized("mystery".to_owned());
        assert!(RobotCommand::available_in(&phase).is_empty());
    }

    #[test]
    fn every_command_round_trips_through_its_name() {
        for command in RobotCommand::ALL {
            assert_eq!(RobotCommand::from_name(command.name()), Some(command));
        }
        assert_eq!(RobotCommand::from_name("reboot"), None);
    }

    #[test]
    fn a_freed_robot_can_pick_up_where_it_got_stuck() {
        assert_eq!(
            RobotCommand::available_in(&MissionPhase::Stuck),
            vec![RobotCommand::Resume, RobotCommand::Stop, RobotCommand::Dock]
        );
    }

    #[test]
    fn recharging_robot_can_only_end_the_mission() {
        assert_eq!(
            RobotCommand::available_in(&MissionPhase::Recharging),
            vec![RobotCommand::Stop]
        );
    }

    #[test]
    fn returning_robot_can_only_pause_or_stop() {
        let available = RobotCommand::available_in(&MissionPhase::Returning);
        assert_eq!(available, vec![RobotCommand::Pause, RobotCommand::Stop]);
    }
}
