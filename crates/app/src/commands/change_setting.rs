use crate::dto::parse_robot_id;
use crate::error::AppError;
use crate::ports::{CommandOutcome, LinkState, SettingChange};
use crate::services::AppServices;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChangeSettingCommand {
    pub robot_id: String,
    pub setting: String,
    pub value: String,
}

/// Changes one of the settings the robot offers. Anything it does not offer is turned away.
#[derive(Debug, Clone)]
pub struct ChangeSetting {
    services: AppServices,
}

impl ChangeSetting {
    pub fn new(services: AppServices) -> Self {
        Self { services }
    }

    pub async fn execute(&self, command: ChangeSettingCommand) -> Result<CommandOutcome, AppError> {
        let robot_id = parse_robot_id(&command.robot_id)?;
        let snapshot = self.services.gateway.snapshot(&robot_id).await;
        if snapshot.link != LinkState::Online {
            return Err(AppError::RobotNotConnected(robot_id.as_str().to_owned()));
        }
        let setting = snapshot
            .settings
            .into_iter()
            .find(|setting| setting.id == command.setting)
            .filter(|setting| setting.choices.contains(&command.value))
            .ok_or_else(|| AppError::UnknownSetting(command.setting.clone()))?;
        if setting.value == command.value {
            return Ok(CommandOutcome::Accepted);
        }
        self.services
            .gateway
            .change_setting(
                &robot_id,
                SettingChange {
                    id: command.setting,
                    value: command.value,
                },
            )
            .await
    }
}
