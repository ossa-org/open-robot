use crate::{DomainError, Fault};

const MAX_BATTERY_PERCENT: u8 = 100;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MissionPhase {
    Docked,
    Idle,
    Cleaning,
    Returning,
    Paused,
    Stopped,
    Stuck,
    Emptying,
    Recharging,
    Training,
    Completed,
    Unrecognized(String),
}

impl MissionPhase {
    /// The robot is driving, so its position is expected to change.
    pub fn is_driving(&self) -> bool {
        matches!(self, Self::Cleaning | Self::Training | Self::Returning)
    }

    /// The robot is working through a floor, as opposed to driving home.
    pub fn is_working(&self) -> bool {
        matches!(self, Self::Cleaning | Self::Training)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct BatteryLevel(u8);

impl BatteryLevel {
    pub fn from_percent(value: u8) -> Result<Self, DomainError> {
        if value <= MAX_BATTERY_PERCENT {
            Ok(Self(value))
        } else {
            Err(DomainError::BatteryOutOfRange(value))
        }
    }

    pub fn percent(self) -> u8 {
        self.0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BinStatus {
    pub present: bool,
    pub full: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Diagnostics {
    pub software_version: Option<String>,
    pub model_sku: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RobotStatus {
    pub phase: MissionPhase,
    pub battery: Option<BatteryLevel>,
    pub bin: Option<BinStatus>,
    pub fault: Option<Fault>,
    pub diagnostics: Diagnostics,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn battery_accepts_full_percentage_range() {
        assert_eq!(
            BatteryLevel::from_percent(0).map(BatteryLevel::percent),
            Ok(0)
        );
        assert_eq!(
            BatteryLevel::from_percent(100).map(BatteryLevel::percent),
            Ok(100)
        );
    }

    #[test]
    fn battery_rejects_values_above_one_hundred() {
        assert_eq!(
            BatteryLevel::from_percent(101),
            Err(DomainError::BatteryOutOfRange(101))
        );
    }
}
