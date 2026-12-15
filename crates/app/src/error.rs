use open_robot_domain::DomainError;
use thiserror::Error;

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum AppError {
    #[error(transparent)]
    Domain(#[from] DomainError),
    #[error("network interfaces could not be enumerated: {0}")]
    Network(String),
    #[error("robot discovery failed: {0}")]
    Discovery(String),
    #[error("that is no address in a home network")]
    NotAnAddress,
    #[error("pairing failed: {0}")]
    Pairing(String),
    #[error("the robot refused to give its password")]
    PasswordRefused,
    #[error("robot connection failed: {0}")]
    Gateway(String),
    #[error("the robot is not reachable on this network")]
    Unreachable(String),
    #[error("the robot is on the network but accepts no connection")]
    Refusing(String),
    #[error("the robot refused the saved password")]
    PasswordRejected,
    #[error("storage error: {0}")]
    Storage(String),
    #[error("robot `{0}` is not paired")]
    RobotNotPaired(String),
    #[error("robot `{0}` is not connected")]
    RobotNotConnected(String),
    #[error("command `{0}` is not supported")]
    UnknownCommand(String),
    #[error("setting `{0}` cannot be changed to that on this robot")]
    UnknownSetting(String),
    #[error("room `{0}` is not on the robot's current map")]
    UnknownRoom(String),
    #[error("the robot has no map yet")]
    NoMap,
    #[error("no room of this map has a number yet")]
    NoRooms,
    #[error("the robot already looks for its rooms")]
    AlreadyRecognizing,
    #[error("credentials for robot `{0}` are missing")]
    MissingCredentials(String),
    #[error("saved credentials for robot `{0}` are unusable; pair the robot again")]
    StaleCredentials(String),
    #[error("robot name must be 1 to 64 characters")]
    InvalidRobotName,
}

impl AppError {
    /// What the log should say. Adds the technical cause a person is not shown.
    pub fn cause(&self) -> String {
        match self {
            Self::Unreachable(cause) | Self::Refusing(cause) => format!("{self}: {cause}"),
            _ => self.to_string(),
        }
    }

    /// A stable name the interface can branch on. The message is for people.
    pub fn code(&self) -> &'static str {
        match self {
            Self::Unreachable(_) | Self::Refusing(_) => "unreachable",
            Self::PasswordRejected | Self::MissingCredentials(_) | Self::StaleCredentials(_) => {
                "needs-pairing"
            }
            Self::RobotNotConnected(_) => "not-connected",
            Self::Pairing(_) => "pairing",
            Self::PasswordRefused => "password-refused",
            _ => "other",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_interface_can_tell_failures_apart() {
        let id = || "A1".to_owned();
        for (error, code) in [
            (AppError::Unreachable(id()), "unreachable"),
            (AppError::Refusing(id()), "unreachable"),
            (AppError::PasswordRejected, "needs-pairing"),
            (AppError::MissingCredentials(id()), "needs-pairing"),
            (AppError::StaleCredentials(id()), "needs-pairing"),
            (AppError::RobotNotConnected(id()), "not-connected"),
            (AppError::Pairing(id()), "pairing"),
            (AppError::PasswordRefused, "password-refused"),
            (AppError::NoMap, "other"),
        ] {
            assert_eq!(error.code(), code, "{error}");
        }
    }

    #[test]
    fn the_technical_cause_is_only_for_the_log() {
        let error = AppError::Unreachable("os error 64".to_owned());
        assert!(error.cause().ends_with("os error 64"));
        assert!(!error.to_string().contains("os error"));
        assert_eq!(AppError::NoMap.cause(), AppError::NoMap.to_string());
    }
}
