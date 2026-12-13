use std::net::Ipv4Addr;

use thiserror::Error;

#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum DomainError {
    #[error("robot identifier must be 1 to 64 ASCII letters or digits")]
    InvalidRobotId,
    #[error("robot password must look like :1:<time>:<token>")]
    InvalidPassword,
    #[error("battery level {0}% is outside the 0 to 100 range")]
    BatteryOutOfRange(u8),
    #[error("prefix length {0} is not a valid IPv4 prefix")]
    InvalidPrefixLength(u8),
    #[error("netmask {0} is not a contiguous IPv4 netmask")]
    InvalidNetmask(Ipv4Addr),
}
