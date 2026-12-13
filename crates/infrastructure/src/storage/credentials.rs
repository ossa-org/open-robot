use async_trait::async_trait;
use open_roomba_app::{AppError, CredentialStorePort};
use open_roomba_domain::{RobotId, RobotPassword};
use sea_orm::{ActiveValue, ConnectionTrait, DatabaseConnection, EntityTrait, Schema};

use super::credential_entity::{self, ActiveModel, Entity};

#[derive(Debug, Clone)]
pub struct SqliteCredentialStore {
    connection: DatabaseConnection,
}

impl SqliteCredentialStore {
    pub fn new(connection: DatabaseConnection) -> Self {
        Self { connection }
    }

    pub async fn migrate(connection: &DatabaseConnection) -> Result<(), AppError> {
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
impl CredentialStorePort for SqliteCredentialStore {
    async fn store(&self, robot_id: &RobotId, password: &RobotPassword) -> Result<(), AppError> {
        let model = ActiveModel {
            robot_id: ActiveValue::Set(robot_id.as_str().to_owned()),
            password: ActiveValue::Set(password.expose().to_owned()),
        };
        Entity::insert(model)
            .on_conflict(
                sea_orm::sea_query::OnConflict::column(credential_entity::Column::RobotId)
                    .update_column(credential_entity::Column::Password)
                    .to_owned(),
            )
            .exec(&self.connection)
            .await
            .map_err(|error| AppError::Storage(error.to_string()))?;
        Ok(())
    }

    async fn load(&self, robot_id: &RobotId) -> Result<Option<RobotPassword>, AppError> {
        let model = Entity::find_by_id(robot_id.as_str().to_owned())
            .one(&self.connection)
            .await
            .map_err(|error| AppError::Storage(error.to_string()))?;
        match model {
            Some(model) => match RobotPassword::parse(&model.password) {
                Ok(password) => Ok(Some(password)),
                Err(_) => Err(AppError::StaleCredentials(robot_id.as_str().to_owned())),
            },
            None => Ok(None),
        }
    }

    async fn delete(&self, robot_id: &RobotId) -> Result<(), AppError> {
        Entity::delete_by_id(robot_id.as_str().to_owned())
            .exec(&self.connection)
            .await
            .map_err(|error| AppError::Storage(error.to_string()))?;
        Ok(())
    }
}
