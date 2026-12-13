use std::fmt;

use crate::DomainError;

const MAX_ROBOT_ID_LENGTH: usize = 64;
const MAX_PASSWORD_LENGTH: usize = 256;

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct RobotId(String);

impl RobotId {
    pub fn parse(value: &str) -> Result<Self, DomainError> {
        let trimmed = value.trim();
        let is_valid = !trimmed.is_empty()
            && trimmed.len() <= MAX_ROBOT_ID_LENGTH
            && trimmed.bytes().all(|byte| byte.is_ascii_alphanumeric());

        if is_valid {
            Ok(Self(trimmed.to_owned()))
        } else {
            Err(DomainError::InvalidRobotId)
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for RobotId {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.0)
    }
}

#[derive(Clone, PartialEq, Eq)]
pub struct RobotPassword(String);

impl RobotPassword {
    pub fn parse(value: &str) -> Result<Self, DomainError> {
        let trimmed = value.trim();
        let is_valid = trimmed.len() >= 8
            && trimmed.len() <= MAX_PASSWORD_LENGTH
            && trimmed.starts_with(":1:")
            && trimmed.bytes().all(|byte| byte.is_ascii_graphic());

        if is_valid {
            Ok(Self(trimmed.to_owned()))
        } else {
            Err(DomainError::InvalidPassword)
        }
    }

    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for RobotPassword {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter.write_str("RobotPassword(<redacted>)")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn robot_id_accepts_alphanumeric_blid() {
        let id = RobotId::parse(" 3ABC123DEF456789 ").expect("valid blid");
        assert_eq!(id.as_str(), "3ABC123DEF456789");
    }

    #[test]
    fn robot_id_rejects_empty_and_symbolic_values() {
        assert_eq!(RobotId::parse("   "), Err(DomainError::InvalidRobotId));
        assert_eq!(RobotId::parse("abc-123"), Err(DomainError::InvalidRobotId));
        assert_eq!(
            RobotId::parse(&"a".repeat(65)),
            Err(DomainError::InvalidRobotId)
        );
    }

    #[test]
    fn password_rejects_whitespace_inside_value() {
        assert_eq!(
            RobotPassword::parse(":1:secret value"),
            Err(DomainError::InvalidPassword)
        );
    }

    #[test]
    fn password_rejects_missing_version_prefix() {
        assert_eq!(
            RobotPassword::parse("1486937829:secretToken"),
            Err(DomainError::InvalidPassword)
        );
    }

    #[test]
    fn password_debug_output_is_redacted() {
        let password = RobotPassword::parse(":1:1486937829:secret").expect("valid password");
        assert_eq!(format!("{password:?}"), "RobotPassword(<redacted>)");
        assert_eq!(password.expose(), ":1:1486937829:secret");
    }
}
