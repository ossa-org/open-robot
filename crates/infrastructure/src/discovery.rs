use std::collections::{HashMap, HashSet};
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4};
use std::time::Duration;

use async_trait::async_trait;
use open_robot_app::{AppError, RobotDiscoveryPort};
use open_robot_domain::{DiscoveredRobot, DiscoveryMethod, LocalNetwork, RobotId};
use serde::Deserialize;
use tokio::net::UdpSocket;
use tokio::time::{Instant, sleep, timeout, timeout_at};

const DISCOVERY_PORT: u16 = 5678;
const DISCOVERY_PAYLOAD: &[u8] = b"irobotmcs";
const BROADCAST_WINDOW: Duration = Duration::from_secs(5);
const BROADCAST_EVERY: Duration = Duration::from_secs(1);
const DIRECT_PROBE_TIMEOUT: Duration = Duration::from_millis(350);
const PROBES: usize = 4;
const SWEEPS: usize = 2;
const SWEEP_WAIT: Duration = Duration::from_millis(1500);
const SWEEP_BURST: usize = 64;
const SWEEP_PAUSE: Duration = Duration::from_millis(5);
const RECOVER: Duration = Duration::from_millis(1);

/// The networks that home routers come with.
const HOMES: [[u8; 3]; 17] = [
    [192, 168, 0],
    [192, 168, 1],
    [192, 168, 2],
    [192, 168, 3],
    [192, 168, 4],
    [192, 168, 8],
    [192, 168, 10],
    [192, 168, 18],
    [192, 168, 31],
    [192, 168, 50],
    [192, 168, 68],
    [192, 168, 86],
    [192, 168, 88],
    [192, 168, 100],
    [192, 168, 178],
    [10, 0, 0],
    [10, 0, 1],
];

/// Finds robots by asking for them on the network.
#[derive(Debug, Clone, Copy, Default)]
pub struct UdpRobotDiscovery {
    is_behind_router: bool,
}

impl UdpRobotDiscovery {
    /// For a container. Its own network is not the one of the home and broadcasts stay inside, but
    /// a robot that is asked by its address answers. So the usual networks of a home are asked too.
    pub fn behind_router() -> Self {
        Self {
            is_behind_router: true,
        }
    }
}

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
            let near = networks.iter().flat_map(|one| one.subnet.scan_targets());
            for robot in sweep(&asked(near)).await? {
                found.insert(robot.id.as_str().to_owned(), robot);
            }
        }

        if found.is_empty() && self.is_behind_router {
            for robot in sweep(&asked(home_addresses())).await? {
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
        Ok(probe(SocketAddrV4::new(address, DISCOVERY_PORT)).await)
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

    let mut silenced = HashSet::new();
    let mut robots = Vec::new();
    let deadline = Instant::now() + BROADCAST_WINDOW;
    while Instant::now() < deadline {
        let next_shout = deadline.min(Instant::now() + BROADCAST_EVERY);
        for target in &targets {
            if let Err(error) = socket.send_to(DISCOVERY_PAYLOAD, target).await
                && silenced.insert(*target)
            {
                tracing::warn!(%target, %error, "scan broadcast was not sent");
            }
        }
        robots.extend(answers(&socket, next_shout, DiscoveryMethod::Broadcast).await);
    }
    Ok(robots)
}

/// The robots that answer until a moment. A machine that refuses to be asked is an error on some
/// systems and says nothing about the others.
async fn answers(
    socket: &UdpSocket,
    until: Instant,
    method: DiscoveryMethod,
) -> Vec<DiscoveredRobot> {
    let mut robots = Vec::new();
    let mut buffer = [0_u8; 2048];
    while let Ok(received) = timeout_at(until, socket.recv_from(&mut buffer)).await {
        match received {
            Ok((size, _)) => robots.extend(parse_discovery_message(&buffer[..size], method)),
            Err(_) => sleep(RECOVER).await,
        }
    }
    robots
}

fn asked(addresses: impl IntoIterator<Item = Ipv4Addr>) -> Vec<SocketAddrV4> {
    let target = |address| SocketAddrV4::new(address, DISCOVERY_PORT);
    addresses.into_iter().map(target).collect()
}

fn home_addresses() -> Vec<Ipv4Addr> {
    HOMES
        .iter()
        .flat_map(|[a, b, c]| (1..=254).map(move |last| Ipv4Addr::new(*a, *b, *c, last)))
        .collect()
}

/// Asks every address for itself. Addresses that nobody has are no errors.
///
/// Linux holds a question to an address nobody has for seconds, and a socket with too many of them
/// cannot send. So a few addresses share a socket, and all of them are asked side by side.
async fn sweep(targets: &[SocketAddrV4]) -> Result<Vec<DiscoveredRobot>, AppError> {
    let bursts = targets.chunks(SWEEP_BURST).zip(0_u32..);
    let asking = bursts.map(|(burst, turn)| ask_all(burst, SWEEP_PAUSE * turn));
    let robots = futures::future::try_join_all(asking).await?;
    Ok(robots.into_iter().flatten().collect())
}

async fn ask_all(
    targets: &[SocketAddrV4],
    rest: Duration,
) -> Result<Vec<DiscoveredRobot>, AppError> {
    sleep(rest).await;
    let socket = UdpSocket::bind(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, 0))
        .await
        .map_err(|error| AppError::Discovery(error.to_string()))?;
    let mut robots = Vec::new();
    for _ in 0..SWEEPS {
        for target in targets {
            let _ = socket.send_to(DISCOVERY_PAYLOAD, target).await;
        }
        let until = Instant::now() + SWEEP_WAIT;
        robots.extend(answers(&socket, until, DiscoveryMethod::LanScan).await);
    }
    Ok(robots)
}

async fn probe(target: SocketAddrV4) -> Option<DiscoveredRobot> {
    for _ in 0..PROBES {
        if let Some(robot) = probe_address(target).await {
            let address = *target.ip();
            return Some(DiscoveredRobot { address, ..robot });
        }
    }
    None
}

async fn probe_address(target: SocketAddrV4) -> Option<DiscoveredRobot> {
    let socket = UdpSocket::bind(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, 0))
        .await
        .ok()?;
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
    fn only_private_addresses_are_asked_beyond_a_router() {
        let addresses = home_addresses();
        assert_eq!(addresses.len(), HOMES.len() * 254);
        assert!(addresses.iter().all(Ipv4Addr::is_private));
    }

    #[tokio::test]
    async fn somebody_who_does_not_speak_like_a_robot_is_left_out() {
        let socket = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .expect("bind");
        let robot = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .expect("bind");
        let address = socket.local_addr().expect("address");
        let answer = br#"{"hostname":"iRobot-ABC123","ip":"192.168.1.2"}"#;
        robot.send_to(b"hello", address).await.expect("send");
        robot.send_to(answer, address).await.expect("send");

        let until = Instant::now() + Duration::from_millis(200);
        let found = answers(&socket, until, DiscoveryMethod::LanScan).await;

        assert_eq!(found.len(), 1);
        assert_eq!(found[0].address, Ipv4Addr::new(192, 168, 1, 2));
    }

    #[test]
    fn rejects_non_roomba_hosts() {
        let json = br#"{"hostname":"Printer-ABC","ip":"192.168.1.2"}"#;
        assert!(parse_discovery_message(json, DiscoveryMethod::Broadcast).is_none());
    }

    const ANSWER: &[u8] = br#"{"hostname":"iRobot-ABC123","ip":"192.168.1.2"}"#;

    /// Something at an address that answers with each of the texts in turn.
    async fn neighbour(answers: &'static [&'static [u8]]) -> SocketAddrV4 {
        let socket = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .expect("bind");
        let SocketAddr::V4(address) = socket.local_addr().expect("address") else {
            panic!("an IPv4 address");
        };
        tokio::spawn(async move {
            let mut buffer = [0_u8; 64];
            for answer in answers {
                let (size, from) = socket.recv_from(&mut buffer).await.expect("question");
                assert_eq!(&buffer[..size], DISCOVERY_PAYLOAD);
                socket.send_to(answer, from).await.expect("answer");
            }
        });
        address
    }

    #[tokio::test]
    async fn a_robot_is_asked_again_until_it_answers() {
        let address = neighbour(&[b"busy", ANSWER]).await;
        assert!(probe_address(address).await.is_none());
        let robot = probe_address(address).await.expect("robot");
        assert_eq!(robot.id.as_str(), "ABC123");
    }

    #[tokio::test]
    async fn an_address_that_worked_is_kept_over_the_one_the_robot_names() {
        let address = neighbour(&[b"busy", ANSWER]).await;
        let robot = probe(address).await.expect("robot");
        assert_eq!(robot.address, Ipv4Addr::LOCALHOST);
    }

    #[tokio::test]
    async fn every_address_is_asked_for_itself() {
        let targets = [neighbour(&[ANSWER]).await, neighbour(&[b"busy"]).await];
        let found = sweep(&targets).await.expect("sweep");
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].discovery_method, DiscoveryMethod::LanScan);
    }

    /// Only Linux makes the questions wait, and only when there are more than one network can have.
    #[cfg(target_os = "linux")]
    #[tokio::test]
    async fn addresses_that_nobody_has_do_not_hold_up_the_search() {
        let networks =
            open_robot_app::LocalNetworkPort::list_ipv4_networks(&crate::SystemNetworkInterfaces);
        let networks = networks.await.expect("networks");
        let near = networks.iter().flat_map(|one| one.subnet.scan_targets());
        let begun = Instant::now();
        sweep(&asked(near)).await.expect("sweep");
        assert!(begun.elapsed() < SWEEP_WAIT * 2 + Duration::from_secs(1));
    }
}
