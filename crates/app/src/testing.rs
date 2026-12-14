use std::collections::HashMap;
use std::net::Ipv4Addr;
use std::sync::Arc;

use async_trait::async_trait;
use open_robot_domain::{
    BatteryLevel, BinStatus, Diagnostics, DiscoveredRobot, DiscoveryMethod, Fault, FloorPoint,
    FloorPose, Layout, LocalNetwork, MissionPhase, Position, Robot, RobotCommand, RobotId,
    RobotPassword, RobotStatus, Run, Subnet,
};
use tokio::sync::{Mutex, broadcast};

use crate::commands::{ConnectRobot, ConnectRobotCommand, PairRobot, PairRobotCommand};
use crate::error::AppError;
use crate::ports::{
    BackupPort, CommandOutcome, CommandRequest, CredentialStorePort, FloorStorePort, LinkState,
    LocalNetworkPort, PairingPort, ReportedField, RobotDiscoveryPort, RobotGatewayPort,
    RobotRepositoryPort, RobotSnapshot, RoomTarget, Setting, SettingChange, TrafficEntry,
};
use crate::services::AppServices;

#[derive(Debug, Default)]
pub struct FakeNetworks {
    pub networks: Mutex<Vec<LocalNetwork>>,
}

#[async_trait]
impl LocalNetworkPort for FakeNetworks {
    async fn list_ipv4_networks(&self) -> Result<Vec<LocalNetwork>, AppError> {
        Ok(self.networks.lock().await.clone())
    }
}

#[derive(Debug, Default)]
pub struct FakeDiscovery {
    pub robots: Mutex<Vec<DiscoveredRobot>>,
}

#[async_trait]
impl RobotDiscoveryPort for FakeDiscovery {
    async fn discover(&self, _networks: &[LocalNetwork]) -> Result<Vec<DiscoveredRobot>, AppError> {
        Ok(self.robots.lock().await.clone())
    }

    async fn probe(&self, address: Ipv4Addr) -> Result<Option<DiscoveredRobot>, AppError> {
        let robots = self.robots.lock().await;
        Ok(robots
            .iter()
            .find(|robot| robot.address == address)
            .cloned())
    }
}

#[derive(Debug, Default)]
pub struct FakePairing {
    pub passwords: Mutex<HashMap<Ipv4Addr, RobotPassword>>,
    pub fail: Mutex<bool>,
}

#[async_trait]
impl PairingPort for FakePairing {
    async fn retrieve_password(&self, address: Ipv4Addr) -> Result<RobotPassword, AppError> {
        if *self.fail.lock().await {
            return Err(AppError::Pairing(
                "robot did not return credentials".to_owned(),
            ));
        }
        self.passwords
            .lock()
            .await
            .get(&address)
            .cloned()
            .ok_or_else(|| AppError::Pairing("password unavailable".to_owned()))
    }
}

#[derive(Debug, Default)]
pub struct FakeRepository {
    pub robots: Mutex<HashMap<String, Robot>>,
}

#[async_trait]
impl RobotRepositoryPort for FakeRepository {
    async fn upsert(&self, robot: &Robot) -> Result<(), AppError> {
        self.robots
            .lock()
            .await
            .insert(robot.id.as_str().to_owned(), robot.clone());
        Ok(())
    }

    async fn remove(&self, robot_id: &RobotId) -> Result<(), AppError> {
        self.robots.lock().await.remove(robot_id.as_str());
        Ok(())
    }

    async fn get(&self, robot_id: &RobotId) -> Result<Option<Robot>, AppError> {
        Ok(self.robots.lock().await.get(robot_id.as_str()).cloned())
    }

    async fn list(&self) -> Result<Vec<Robot>, AppError> {
        Ok(self.robots.lock().await.values().cloned().collect())
    }
}

#[derive(Debug, Default)]
pub struct FakeCredentials {
    pub passwords: Mutex<HashMap<String, RobotPassword>>,
}

#[async_trait]
impl CredentialStorePort for FakeCredentials {
    async fn store(&self, robot_id: &RobotId, password: &RobotPassword) -> Result<(), AppError> {
        self.passwords
            .lock()
            .await
            .insert(robot_id.as_str().to_owned(), password.clone());
        Ok(())
    }

    async fn load(&self, robot_id: &RobotId) -> Result<Option<RobotPassword>, AppError> {
        Ok(self.passwords.lock().await.get(robot_id.as_str()).cloned())
    }

    async fn delete(&self, robot_id: &RobotId) -> Result<(), AppError> {
        self.passwords.lock().await.remove(robot_id.as_str());
        Ok(())
    }
}

struct NoBackups;

#[async_trait]
impl BackupPort for NoBackups {
    async fn make(&self) -> Result<Vec<u8>, AppError> {
        Ok(Vec::new())
    }

    async fn bring_in(&self, _bytes: &[u8]) -> Result<(), AppError> {
        Ok(())
    }
}

#[derive(Debug, Default)]
pub struct FakeFloors {
    pub runs: Mutex<HashMap<String, Vec<Run>>>,
    pub rooms: Mutex<HashMap<String, Vec<RoomTarget>>>,
    pub writes: Mutex<usize>,
    pub layouts: Mutex<HashMap<(String, Option<String>), Layout>>,
}

#[async_trait]
impl FloorStorePort for FakeFloors {
    async fn save_run(&self, robot_id: &RobotId, run: &Run) -> Result<(), AppError> {
        *self.writes.lock().await += 1;
        let mut all = self.runs.lock().await;
        let runs = all.entry(robot_id.as_str().to_owned()).or_default();
        runs.retain(|stored| stored.mission_id != run.mission_id);
        runs.insert(0, run.clone());
        Ok(())
    }

    async fn runs(&self, robot_id: &RobotId) -> Result<Vec<Run>, AppError> {
        Ok(self
            .runs
            .lock()
            .await
            .get(robot_id.as_str())
            .cloned()
            .unwrap_or_default())
    }

    async fn save_rooms(&self, robot_id: &RobotId, rooms: &[RoomTarget]) -> Result<(), AppError> {
        self.rooms
            .lock()
            .await
            .entry(robot_id.as_str().to_owned())
            .or_default()
            .extend_from_slice(rooms);
        Ok(())
    }

    async fn rooms(&self, robot_id: &RobotId) -> Result<Vec<RoomTarget>, AppError> {
        Ok(self
            .rooms
            .lock()
            .await
            .get(robot_id.as_str())
            .cloned()
            .unwrap_or_default())
    }

    async fn save_layout(
        &self,
        robot_id: &RobotId,
        map_id: Option<&str>,
        layout: &Layout,
    ) -> Result<(), AppError> {
        let key = (robot_id.as_str().to_owned(), map_id.map(str::to_owned));
        self.layouts.lock().await.insert(key, layout.clone());
        Ok(())
    }

    async fn layout(&self, robot_id: &RobotId, map_id: Option<&str>) -> Result<Layout, AppError> {
        let key = (robot_id.as_str().to_owned(), map_id.map(str::to_owned));
        Ok(self
            .layouts
            .lock()
            .await
            .get(&key)
            .cloned()
            .unwrap_or_default())
    }

    async fn forget(&self, robot_id: &RobotId) -> Result<(), AppError> {
        self.runs.lock().await.remove(robot_id.as_str());
        self.rooms.lock().await.remove(robot_id.as_str());
        Ok(())
    }
}

/// A robot that obeys, with one quirk of the real ones: `dock` does nothing
/// while it is cleaning.
#[derive(Debug)]
pub struct FakeGateway {
    pub snapshots: Mutex<HashMap<String, RobotSnapshot>>,
    pub sent: Mutex<Vec<CommandRequest>>,
    pub ignores_pause: Mutex<bool>,
    pub refuses_rooms: Mutex<bool>,
    pub changed: Mutex<Vec<SettingChange>>,
    pub walks: Mutex<HashMap<String, Vec<FloorPoint>>>,
    pub takes_version: Mutex<Option<String>>,
    pub said: Mutex<Vec<TrafficEntry>>,
    walking: Mutex<Vec<FloorPoint>>,
    sender: broadcast::Sender<RobotId>,
}

impl Default for FakeGateway {
    fn default() -> Self {
        let (sender, _) = broadcast::channel(16);
        Self {
            snapshots: Mutex::new(HashMap::new()),
            sent: Mutex::new(Vec::new()),
            ignores_pause: Mutex::new(false),
            refuses_rooms: Mutex::new(false),
            changed: Mutex::new(Vec::new()),
            walks: Mutex::default(),
            takes_version: Mutex::default(),
            said: Mutex::default(),
            walking: Mutex::default(),
            sender,
        }
    }
}

#[async_trait]
impl RobotGatewayPort for FakeGateway {
    async fn connect(&self, robot: &Robot, _password: &RobotPassword) -> Result<(), AppError> {
        self.snapshots.lock().await.insert(
            robot.id.as_str().to_owned(),
            RobotSnapshot {
                link: LinkState::Online,
                status: Some(RobotStatus {
                    phase: MissionPhase::Docked,
                    battery: BatteryLevel::from_percent(88).ok(),
                    bin: Some(BinStatus {
                        present: true,
                        full: false,
                    }),
                    fault: None,
                    diagnostics: Diagnostics::default(),
                }),
                settings: vec![Setting {
                    id: "language",
                    value: "en-US_1".to_owned(),
                    choices: vec!["en-US_1".to_owned(), "pl-PL_1".to_owned()],
                }],
                ..RobotSnapshot::default()
            },
        );
        Ok(())
    }

    async fn disconnect(&self, robot_id: &RobotId) -> Result<(), AppError> {
        self.snapshots.lock().await.remove(robot_id.as_str());
        Ok(())
    }

    /// A robot that was given a walk is one step further each time it is looked at.
    async fn snapshot(&self, robot_id: &RobotId) -> RobotSnapshot {
        let mut snapshots = self.snapshots.lock().await;
        let Some(snapshot) = snapshots.get_mut(robot_id.as_str()) else {
            return RobotSnapshot::default();
        };
        if let Some(status) = snapshot.status.as_mut()
            && !self.walks.lock().await.is_empty()
        {
            match (&status.phase, self.walking.lock().await.pop()) {
                (MissionPhase::Cleaning, Some(point)) => {
                    snapshot.position = Position::Known(FloorPose {
                        x_mm: point.x_mm,
                        y_mm: point.y_mm,
                        heading_mrad: 0,
                    });
                }
                (MissionPhase::Cleaning, None) => status.phase = MissionPhase::Returning,
                (MissionPhase::Returning, _) => status.phase = MissionPhase::Docked,
                _ => {}
            }
        }
        snapshot.clone()
    }

    async fn reported(&self, _robot_id: &RobotId) -> Vec<ReportedField> {
        vec![ReportedField {
            path: "batPct".to_owned(),
            value: "88".to_owned(),
        }]
    }

    async fn traffic(&self, _robot_id: &RobotId, after: u64) -> Vec<TrafficEntry> {
        let said = self.said.lock().await;
        said.iter().filter(|one| one.seq > after).cloned().collect()
    }

    async fn change_setting(
        &self,
        _robot_id: &RobotId,
        change: SettingChange,
    ) -> Result<CommandOutcome, AppError> {
        self.changed.lock().await.push(change);
        Ok(CommandOutcome::Accepted)
    }

    async fn send(
        &self,
        robot_id: &RobotId,
        request: CommandRequest,
    ) -> Result<CommandOutcome, AppError> {
        self.sent.lock().await.push(request.clone());
        let count = self.sent.lock().await.len();
        let mut snapshots = self.snapshots.lock().await;
        let snapshot = snapshots
            .get_mut(robot_id.as_str())
            .ok_or_else(|| AppError::RobotNotConnected(robot_id.as_str().to_owned()))?;
        let status = snapshot
            .status
            .as_mut()
            .ok_or_else(|| AppError::RobotNotConnected(robot_id.as_str().to_owned()))?;
        status.phase = match request.command {
            RobotCommand::Start | RobotCommand::Resume => MissionPhase::Cleaning,
            RobotCommand::Pause if *self.ignores_pause.lock().await => status.phase.clone(),
            RobotCommand::Pause => MissionPhase::Paused,
            RobotCommand::Stop => MissionPhase::Stopped,
            RobotCommand::Dock if status.phase.is_working() => status.phase.clone(),
            RobotCommand::Dock => MissionPhase::Returning,
            RobotCommand::Train => MissionPhase::Training,
        };
        let walks = self.walks.lock().await;
        let walk = request.room.as_ref().and_then(|room| walks.get(&room.id));
        let takes_version = self.takes_version.lock().await;
        let is_old = takes_version.is_some()
            && request.room.as_ref().map(|room| &room.map_version) != Some(&*takes_version);
        let is_unknown = is_old || (!walks.is_empty() && walk.is_none());
        if let Some(walk) = walk {
            *self.walking.lock().await = walk.iter().rev().copied().collect();
        }
        if request.room.is_some() && (is_unknown || *self.refuses_rooms.lock().await) {
            status.phase = MissionPhase::Docked;
            status.fault = Fault::from_code(224);
            snapshot.mission_id = Some(count.to_string());
        }
        let _ = self.sender.send(robot_id.clone());
        Ok(CommandOutcome::Accepted)
    }

    fn subscribe(&self) -> broadcast::Receiver<RobotId> {
        self.sender.subscribe()
    }
}

#[derive(Debug)]
pub struct FakeBundle {
    pub networks: Arc<FakeNetworks>,
    pub discovery: Arc<FakeDiscovery>,
    pub pairing: Arc<FakePairing>,
    pub robots: Arc<FakeRepository>,
    pub credentials: Arc<FakeCredentials>,
    pub floors: Arc<FakeFloors>,
    pub gateway: Arc<FakeGateway>,
    pub services: AppServices,
}

impl Default for FakeBundle {
    fn default() -> Self {
        Self::new()
    }
}

impl FakeBundle {
    pub fn new() -> Self {
        let networks = Arc::new(FakeNetworks::default());
        let discovery = Arc::new(FakeDiscovery::default());
        let pairing = Arc::new(FakePairing::default());
        let robots = Arc::new(FakeRepository::default());
        let credentials = Arc::new(FakeCredentials::default());
        let floors = Arc::new(FakeFloors::default());
        let gateway = Arc::new(FakeGateway::default());
        let services = AppServices {
            networks: networks.clone(),
            discovery: discovery.clone(),
            pairing: pairing.clone(),
            robots: robots.clone(),
            credentials: credentials.clone(),
            floors: floors.clone(),
            backups: Arc::new(NoBackups),
            gateway: gateway.clone(),
            surveys: Arc::default(),
        };
        Self {
            networks,
            discovery,
            pairing,
            robots,
            credentials,
            floors,
            gateway,
            services,
        }
    }

    /// Pairs the sample robot and opens its session.
    pub async fn with_online_robot(self) -> Self {
        let robot = sample_discovered_robot();
        self.pairing
            .passwords
            .lock()
            .await
            .insert(robot.address, sample_password());
        PairRobot::new(self.services.clone())
            .execute(PairRobotCommand {
                robot_id: robot.id.as_str().to_owned(),
                address: robot.address.to_string(),
                name: robot.name.clone(),
                model: robot.model.clone(),
            })
            .await
            .expect("pair");
        ConnectRobot::new(self.services.clone())
            .execute(ConnectRobotCommand {
                robot_id: robot.id.as_str().to_owned(),
            })
            .await
            .expect("connect");
        self
    }

    pub async fn with_local_network(self) -> Self {
        self.networks.networks.lock().await.push(LocalNetwork {
            interface_name: "en0".to_owned(),
            subnet: Subnet::new(Ipv4Addr::new(192, 168, 1, 10), 24).expect("valid subnet"),
        });
        self
    }
}

pub fn sample_discovered_robot() -> DiscoveredRobot {
    DiscoveredRobot {
        id: RobotId::parse("ABCDEF0123456789").expect("valid id"),
        name: Some("Roomba".to_owned()),
        model: Some("i7158".to_owned()),
        software_version: Some("v3.12.8".to_owned()),
        address: Ipv4Addr::new(192, 168, 1, 50),
        discovery_method: DiscoveryMethod::Broadcast,
    }
}

pub fn sample_password() -> RobotPassword {
    RobotPassword::parse(":1:1486937829:secretToken").expect("valid password")
}
