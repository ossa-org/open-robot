#[cfg(unix)]
#[tokio::main]
async fn main() -> Result<(), open_home_plugin::StartError> {
    use std::path::Path;
    use std::sync::Arc;

    use open_home_plugin::{Home, Settings, documents::DocumentsError};
    use open_robot_api::{MODEL, services_on};
    use open_robot_app::AppServices;
    use open_robot_infrastructure::{SessionLog, UdpRobotDiscovery};
    use open_robot_plugin::{Pictures, RobotPlugin, view};

    open_home_plugin::start_log();
    let settings = Settings::from_env()?;
    let home = Home::connect(&settings, MODEL.version).await?;
    let documents = home.documents(MODEL).await?;
    let log = SessionLog::open(settings.files.join("session.jsonl"))
        .map_err(|error| DocumentsError::Database(error.to_string()))?;
    let web = Path::new("web");
    let services = AppServices {
        discovery: Arc::new(UdpRobotDiscovery::behind_router()),
        ..services_on(documents, Arc::new(log))
    };
    let plugin = RobotPlugin::start(home.clone(), services, Pictures::read(web)?).await;
    home.serve(&settings, plugin.clone(), view(plugin, web))
        .await
}

#[cfg(not(unix))]
fn main() {}
