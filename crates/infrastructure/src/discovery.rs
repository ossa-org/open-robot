use std::collections::{HashMap, HashSet};
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4};
use std::time::Duration;

use async_trait::async_trait;
use open_robot_app::{AppError, RobotDiscoveryPort};
use open_robot_domain::{DiscoveredRobot, DiscoveryMethod, LocalNetwork, RobotId};
use serde::Deserialize;
use tokio::net::UdpSocket;
use tokio::time::{Instant, timeout};

const DISCOVERY_PORT: u16 = 5678;
const DISCOVERY_PAYLOAD: &[u8] = b"irobotmcs";
const BROADCAST_WINDOW: Duration = Duration::from_secs(5);
const BROADCAST_EVERY: Duration = Duration::from_secs(1);
const DIRECT_PROBE_TIMEOUT: Duration = Duration::from_millis(350);
const PROBES: usize = 4;
const LAN_SCAN_CONCURRENCY: usize = 64;

#[derive(Debug, Clone, Copy)]
pub struct UdpRobotDiscovery;

#[derive(Debug, Deserialize)]
struct DiscoveryPayload {
    hostname: String,
    robotname: Option<String>,
    ip: String,
    sw: Option<String>,
    sku: Option<String>,
    #[serde(default)]
    blid: Option<String>,
}

#[async_trait]
impl RobotDiscoveryPort for UdpRobotDiscovery {
    async fn discover(&self, networks: &[LocalNetwork]) -> Result<Vec<DiscoveredRobot>, AppError> {
        let mut found = HashMap::<String, DiscoveredRobot>::new();

        for robot in broadcast_discovery(networks).await? {
            found.insert(robot.id.as_str().to_owned(), robot);
        }

        if found.is_empty() {
            for robot in lan_scan_discovery(networks).await? {
                found.insert(robot.id.as_str().to_owned(), robot);
            }
        }

        tracing::info!(
            networks = networks.len(),
            found = found.len(),
            "scan finished"
        );
        let mut robots = found.into_values().collect::<Vec<_>>();
        robots.sort_by(|left, right| left.id.as_str().cmp(right.id.as_str()));
        Ok(robots)
    }

    /// Behind a router the robot names an address from its side, so the one that worked is kept.
    async fn probe(&self, address: Ipv4Addr) -> Result<Option<DiscoveredRobot>, AppError> {
        for _ in 0..PROBES {
            if let Some(robot) = probe_address(address).await {
                return Ok(Some(DiscoveredRobot { address, ..robot }));
            }
        }
        Ok(None)
    }
}

/// Some robots answer to the discovery port instead of the port that asked. Another
/// program can hold it, and then the robots that answer properly are still found.
async fn listen() -> Result<UdpSocket, AppError> {
    let any = Ipv4Addr::UNSPECIFIED;
    match UdpSocket::bind(SocketAddrV4::new(any, DISCOVERY_PORT)).await {
        Ok(socket) => Ok(socket),
        Err(error) => {
            tracing::warn!(%error, "the discovery port is taken");
            UdpSocket::bind(SocketAddrV4::new(any, 0))
                .await
                .map_err(|error| AppError::Discovery(error.to_string()))
        }
    }
}

async fn broadcast_discovery(networks: &[LocalNetwork]) -> Result<Vec<DiscoveredRobot>, AppError> {
    let socket = listen().await?;
    socket
        .set_broadcast(true)
        .map_err(|error| AppError::Discovery(error.to_string()))?;

    let mut targets = vec![SocketAddr::from(SocketAddrV4::new(
        Ipv4Addr::BROADCAST,
        DISCOVERY_PORT,
    ))];
    for network in networks {
        targets.push(SocketAddr::from(SocketAddrV4::new(
            network.subnet.broadcast_address(),
            DISCOVERY_PORT,
        )));
    }

    let deadline = Instant::now() + BROADCAST_WINDOW;
    let mut next_shout = Instant::now();
    let mut silenced = HashSet::new();
    let mut robots = Vec::new();
    let mut buffer = [0_u8; 2048];

    while Instant::now() < deadline {
        if Instant::now() >= next_shout {
            next_shout += BROADCAST_EVERY;
            for target in &targets {
                if let Err(error) = socket.send_to(DISCOVERY_PAYLOAD, target).await
                    && silenced.insert(*target)
                {
                    tracing::warn!(%target, %error, "scan broadcast was not sent");
                }
            }
        }
        let remaining = deadline
            .min(next_shout)
            .saturating_duration_since(Instant::now());
        match timeout(remaining, socket.recv_from(&mut buffer)).await {
            Ok(Ok((size, _))) => {
                if let Some(robot) =
                    parse_discovery_message(&buffer[..size], DiscoveryMethod::Broadcast)
                {
                    robots.push(robot);
                }
            }
            Ok(Err(error)) => return Err(AppError::Discovery(error.to_string())),
            Err(_) => {}
        }
    }

    Ok(robots)
}

async fn lan_scan_discovery(networks: &[LocalNetwork]) -> Result<Vec<DiscoveredRobot>, AppError> {
    let mut targets = Vec::new();
    for network in networks {
        targets.extend(network.subnet.scan_targets());
    }

    let mut robots = Vec::new();
    for chunk in targets.chunks(LAN_SCAN_CONCURRENCY) {
        let mut joins = Vec::with_capacity(chunk.len());
        for address in chunk {
            let address = *address;
            joins.push(tokio::spawn(async move { probe_address(address).await }));
        }
        for join in joins {
            if let Ok(Some(robot)) = join.await {
                robots.push(robot);
            }
        }
    }

    Ok(robots)
}

async fn probe_address(address: Ipv4Addr) -> Option<DiscoveredRobot> {
    let socket = UdpSocket::bind(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, 0))
        .await
        .ok()?;
    let target = SocketAddr::from(SocketAddrV4::new(address, DISCOVERY_PORT));
    socket.send_to(DISCOVERY_PAYLOAD, target).await.ok()?;

    let mut buffer = [0_u8; 2048];
    let (size, _) = timeout(DIRECT_PROBE_TIMEOUT, socket.recv_from(&mut buffer))
        .await
        .ok()?
        .ok()?;
    parse_discovery_message(&buffer[..size], DiscoveryMethod::LanScan)
}

fn parse_discovery_message(bytes: &[u8], method: DiscoveryMethod) -> Option<DiscoveredRobot> {
    let payload: DiscoveryPayload = serde_json::from_slice(bytes).ok()?;
    let blid = payload.blid.or_else(|| {
        payload
            .hostname
            .split_once('-')
            .filter(|(prefix, _)| {
                ["roomba", "irobot"].contains(&prefix.to_ascii_lowercase().as_str())
            })
            .map(|(_, suffix)| suffix.to_owned())
    })?;
    let id = RobotId::parse(&blid).ok()?;
    let address = payload.ip.parse::<Ipv4Addr>().ok()?;

    Some(DiscoveredRobot {
        id,
        name: payload.robotname,
        model: payload.sku,
        software_version: payload.sw,
        address,
        discovery_method: method,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_broadcast_discovery_payload() {
        let json = br#"{
            "ver":"2",
            "hostname":"Roomba-ABCDEF0123456789",
            "robotname":"Dorita",
            "ip":"192.168.1.103",
            "mac":"12:12:12:12:12:12",
            "sw":"v2.0.0-34",
            "sku":"i715820",
            "nc":0,
            "proto":"mqtt"
        }"#;

        let robot = parse_discovery_message(json, DiscoveryMethod::Broadcast).expect("parsed");
        assert_eq!(robot.id.as_str(), "ABCDEF0123456789");
        assert_eq!(robot.name.as_deref(), Some("Dorita"));
        assert_eq!(robot.model.as_deref(), Some("i715820"));
        assert_eq!(robot.address, Ipv4Addr::new(192, 168, 1, 103));
    }

    #[test]
    fn the_host_name_may_be_in_any_case() {
        let json = br#"{"hostname":"irobot-ABC123","ip":"192.168.1.2"}"#;
        assert!(parse_discovery_message(json, DiscoveryMethod::Broadcast).is_some());
    }

    #[test]
    fn our_own_broadcast_is_not_a_robot() {
        assert!(parse_discovery_message(DISCOVERY_PAYLOAD, DiscoveryMethod::Broadcast).is_none());
    }

    #[test]
    fn rejects_non_roomba_hosts() {
        let json = br#"{"hostname":"Printer-ABC","ip":"192.168.1.2"}"#;
        assert!(parse_discovery_message(json, DiscoveryMethod::Broadcast).is_none());
    }
}
