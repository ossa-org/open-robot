use std::net::Ipv4Addr;

use async_trait::async_trait;
use open_robot_app::{AppError, CredentialStorePort, RobotRepositoryPort};
use open_robot_domain::{Robot, RobotId, RobotPassword};
use serde::{Deserialize, Serialize};

use super::{CREDENTIALS, ROBOTS, RobotStore, delete, failed, put, read, storage};

#[derive(Serialize, Deserialize)]
pub(super) struct StoredRobot {
    pub id: String,
    pub name: Option<String>,
    pub model: Option<String>,
    pub address: Ipv4Addr,
}

#[derive(Serialize, Deserialize)]
pub(super) struct StoredPassword {
    pub password: String,
}

impl TryFrom<StoredRobot> for Robot {
    type Error = AppError;

    fn try_from(stored: StoredRobot) -> Result<Self, Self::Error> {
        Ok(Self {
            id: RobotId::parse(&stored.id)?,
            name: stored.name,
            model: stored.model,
            address: stored.address,
        })
    }
}

#[async_trait]
impl RobotRepositoryPort for RobotStore {
    async fn upsert(&self, robot: &Robot) -> Result<(), AppError> {
        let stored = StoredRobot {
            id: robot.id.as_str().to_owned(),
            name: robot.name.clone(),
            model: robot.model.clone(),
            address: robot.address,
        };
        let change = put(ROBOTS, stored.id.clone(), &stored)?;
        self.documents.apply(vec![change]).await.map_err(failed)
    }

    async fn remove(&self, robot_id: &RobotId) -> Result<(), AppError> {
        let change = delete(ROBOTS, robot_id.to_string());
        self.documents.apply(vec![change]).await.map_err(failed)
    }

    async fn get(&self, robot_id: &RobotId) -> Result<Option<Robot>, AppError> {
        self.documents
            .get(ROBOTS, robot_id.as_str())
            .await
            .map_err(failed)?
            .map(|value| read::<StoredRobot>(value)?.try_into())
            .transpose()
    }

    async fn list(&self) -> Result<Vec<Robot>, AppError> {
        self.documents
            .list(ROBOTS, "")
            .await
            .map_err(failed)?
            .into_iter()
            .map(|document| read::<StoredRobot>(document.value)?.try_into())
            .collect()
    }
}

#[async_trait]
impl CredentialStorePort for RobotStore {
    async fn store(&self, robot_id: &RobotId, password: &RobotPassword) -> Result<(), AppError> {
        let stored = StoredPassword {
            password: password.expose().to_owned(),
        };
        let change = put(CREDENTIALS, robot_id.to_string(), &stored)?;
        self.documents.apply(vec![change]).await.map_err(failed)
    }

    async fn load(&self, robot_id: &RobotId) -> Result<Option<RobotPassword>, AppError> {
        let stored = self
            .documents
            .get(CREDENTIALS, robot_id.as_str())
            .await
            .map_err(failed)?;
        let Some(stored) = stored else {
            return Ok(None);
        };
        serde_json::from_value::<StoredPassword>(stored)
            .ok()
            .and_then(|stored| RobotPassword::parse(&stored.password).ok())
            .map(Some)
            .ok_or_else(|| AppError::StaleCredentials(robot_id.to_string()))
    }

    /// Takes the file of an older version along, because it may hold the same password.
    async fn delete(&self, robot_id: &RobotId) -> Result<(), AppError> {
        if let Some(old) = self.old_file.as_ref().filter(|old| old.exists()) {
            std::fs::remove_file(old).map_err(storage)?;
        }
        let change = delete(CREDENTIALS, robot_id.to_string());
        self.documents.apply(vec![change]).await.map_err(failed)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::storage::in_memory;

    const ID: &str = "356675A28E804DE5ABA1382B048C1BC6";

    fn robot() -> Robot {
        Robot {
            id: RobotId::parse(ID).expect("id"),
            name: Some("Dusty".to_owned()),
            model: Some("i755840".to_owned()),
            address: Ipv4Addr::new(192, 168, 88, 242),
        }
    }

    #[tokio::test]
    async fn a_robot_and_its_password_are_kept_together() {
        let store = in_memory();
        let password = RobotPassword::parse(":1:1486937829:secretToken").expect("password");
        store.store(&robot().id, &password).await.expect("password");
        store.upsert(&robot()).await.expect("robot");
        assert_eq!(store.load(&robot().id).await, Ok(Some(password)));
        assert_eq!(store.list().await, Ok(vec![robot()]));
        assert_eq!(store.get(&robot().id).await, Ok(Some(robot())));

        store.delete(&robot().id).await.expect("delete");
        store.remove(&robot().id).await.expect("remove");
        assert_eq!(store.load(&robot().id).await, Ok(None));
        assert_eq!(store.list().await, Ok(Vec::new()));
    }

    #[tokio::test]
    async fn a_password_that_cannot_be_used_asks_for_pairing() {
        let store = in_memory();
        let old = put(CREDENTIALS, ID.to_owned(), &json!({ "password": "old" })).expect("change");
        store.documents.apply(vec![old]).await.expect("put");
        assert_eq!(
            store.load(&robot().id).await,
            Err(AppError::StaleCredentials(ID.to_owned()))
        );
    }
}
