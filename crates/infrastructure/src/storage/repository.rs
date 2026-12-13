use std::net::Ipv4Addr;
use std::path::{Path, PathBuf};
use std::str::FromStr;

use async_trait::async_trait;
use open_roomba_app::{AppError, RobotRepositoryPort};
use open_roomba_domain::{Robot, RobotId};
use sea_orm::{
    ActiveValue, ConnectionTrait, Database, DatabaseConnection, EntityTrait, QueryOrder, Schema,
};

use crate::private_file::keep_private;

use super::credentials::SqliteCredentialStore;
use super::entity::{self, ActiveModel, Column, Entity};
use super::floors::SqliteFloorStore;

#[derive(Debug, Clone)]
pub struct SeaOrmRobotRepository {
    connection: DatabaseConnection,
}

#[derive(Debug, Clone)]
pub struct LocalDataStore {
    pub robots: SeaOrmRobotRepository,
    pub credentials: SqliteCredentialStore,
    pub floors: SqliteFloorStore,
}

impl LocalDataStore {
    pub async fn open(path: impl AsRef<Path>) -> Result<Self, AppError> {
        let path = path.as_ref();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|error| AppError::Storage(error.to_string()))?;
        }
        keep_private(path).map_err(|error| AppError::Storage(error.to_string()))?;
        let url = format!("sqlite:{}?mode=rwc", path.display());
        Self::from_url(&url).await
    }

    pub async fn open_in_memory() -> Result<Self, AppError> {
        Self::from_url("sqlite::memory:").await
    }

    pub fn path_in_directory(directory: impl Into<PathBuf>) -> PathBuf {
        directory.into().join("robots.sqlite3")
    }

    async fn from_url(url: &str) -> Result<Self, AppError> {
        let connection = Database::connect(url)
            .await
            .map_err(|error| AppError::Storage(error.to_string()))?;
        SeaOrmRobotRepository::migrate(&connection).await?;
        SqliteCredentialStore::migrate(&connection).await?;
        SqliteFloorStore::migrate(&connection).await?;
        Ok(Self {
            robots: SeaOrmRobotRepository {
                connection: connection.clone(),
            },
            credentials: SqliteCredentialStore::new(connection.clone()),
            floors: SqliteFloorStore::new(connection),
        })
    }
}

impl SeaOrmRobotRepository {
    pub async fn connect(path: impl AsRef<Path>) -> Result<Self, AppError> {
        Ok(LocalDataStore::open(path).await?.robots)
    }

    pub async fn connect_in_memory() -> Result<Self, AppError> {
        Ok(LocalDataStore::open_in_memory().await?.robots)
    }

    pub fn path_in_directory(directory: impl Into<PathBuf>) -> PathBuf {
        LocalDataStore::path_in_directory(directory)
    }

    async fn migrate(connection: &DatabaseConnection) -> Result<(), AppError> {
        let backend = connection.get_database_backend();
        let schema = Schema::new(backend);
        let mut table = schema.create_table_from_entity(Entity);
        table.if_not_exists();
        connection
            .execute(backend.build(&table))
            .await
            .map_err(|error| AppError::Storage(error.to_string()))?;
        Ok(())
    }
}

#[async_trait]
impl RobotRepositoryPort for SeaOrmRobotRepository {
    async fn upsert(&self, robot: &Robot) -> Result<(), AppError> {
        let model = ActiveModel {
            id: ActiveValue::Set(robot.id.as_str().to_owned()),
            name: ActiveValue::Set(robot.name.clone()),
            model: ActiveValue::Set(robot.model.clone()),
            address: ActiveValue::Set(robot.address.to_string()),
        };
        Entity::insert(model)
            .on_conflict(
                sea_orm::sea_query::OnConflict::column(Column::Id)
                    .update_columns([Column::Name, Column::Model, Column::Address])
                    .to_owned(),
            )
            .exec(&self.connection)
            .await
            .map_err(|error| AppError::Storage(error.to_string()))?;
        Ok(())
    }

    async fn remove(&self, robot_id: &RobotId) -> Result<(), AppError> {
        Entity::delete_by_id(robot_id.as_str().to_owned())
            .exec(&self.connection)
            .await
            .map_err(|error| AppError::Storage(error.to_string()))?;
        Ok(())
    }

    async fn get(&self, robot_id: &RobotId) -> Result<Option<Robot>, AppError> {
        let model = Entity::find_by_id(robot_id.as_str().to_owned())
            .one(&self.connection)
            .await
            .map_err(|error| AppError::Storage(error.to_string()))?;
        model.map(map_robot).transpose()
    }

    async fn list(&self) -> Result<Vec<Robot>, AppError> {
        let models = Entity::find()
            .order_by_asc(Column::Id)
            .all(&self.connection)
            .await
            .map_err(|error| AppError::Storage(error.to_string()))?;
        models.into_iter().map(map_robot).collect()
    }
}

fn map_robot(model: entity::Model) -> Result<Robot, AppError> {
    Ok(Robot {
        id: RobotId::parse(&model.id).map_err(|error| AppError::Storage(error.to_string()))?,
        name: model.name,
        model: model.model,
        address: Ipv4Addr::from_str(&model.address)
            .map_err(|error| AppError::Storage(error.to_string()))?,
    })
}

#[cfg(test)]
mod tests {
    use open_roomba_app::CredentialStorePort;
    use open_roomba_domain::RobotPassword;

    use super::*;

    #[tokio::test]
    async fn local_store_keeps_robot_and_password_together() {
        let store = LocalDataStore::open_in_memory().await.expect("open");
        let robot = Robot {
            id: RobotId::parse("356675A28E804DE5ABA1382B048C1BC6").expect("id"),
            name: Some("Dusty".to_owned()),
            model: Some("i755840".to_owned()),
            address: Ipv4Addr::new(192, 168, 88, 242),
        };
        let password = RobotPassword::parse(":1:1486937829:secretToken").expect("password");

        store
            .credentials
            .store(&robot.id, &password)
            .await
            .expect("store password");
        store.robots.upsert(&robot).await.expect("upsert robot");

        let loaded = store
            .credentials
            .load(&robot.id)
            .await
            .expect("load")
            .expect("password exists");
        assert_eq!(loaded.expose(), password.expose());
        assert_eq!(store.robots.list().await.expect("list").len(), 1);
    }
}
