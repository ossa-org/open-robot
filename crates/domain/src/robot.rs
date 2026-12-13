use std::net::Ipv4Addr;

use crate::RobotId;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiscoveryMethod {
    Broadcast,
    LanScan,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DiscoveredRobot {
    pub id: RobotId,
    pub name: Option<String>,
    pub model: Option<String>,
    pub software_version: Option<String>,
    pub address: Ipv4Addr,
    pub discovery_method: DiscoveryMethod,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Robot {
    pub id: RobotId,
    pub name: Option<String>,
    pub model: Option<String>,
    pub address: Ipv4Addr,
}
