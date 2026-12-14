//! What the app keeps, as documents. The same code runs on a file of the standalone app and on the
//! database that Open Home gives to a plugin.

mod backup;
mod floors;
mod local;
mod robots;
mod tables;

use std::path::PathBuf;
use std::sync::Arc;

use open_home_documents::{Change, Document, Documents, DocumentsError, Model};
use open_robot_app::AppError;
use open_robot_domain::RobotId;
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

/// The app and the schema of its documents.
pub const MODEL: Model = Model {
    app: "open-robot",
    version: env!("CARGO_PKG_VERSION"),
    steps: &[],
};

const ROBOTS: &str = "robots";
const CREDENTIALS: &str = "credentials";
const RUNS: &str = "runs";
const ROOMS: &str = "rooms";
const LAYOUTS: &str = "layouts";

/// Robots, their passwords, recorded runs, rooms and layouts.
#[derive(Clone)]
pub struct RobotStore {
    documents: Arc<dyn Documents>,
    old_file: Option<PathBuf>,
}

impl std::fmt::Debug for RobotStore {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.debug_struct("RobotStore").finish_non_exhaustive()
    }
}

impl RobotStore {
    /// Works on documents that were opened with [`MODEL`].
    pub fn new(documents: Arc<dyn Documents>) -> Self {
        Self {
            documents,
            old_file: None,
        }
    }
}

/// The start of every key that belongs to a robot. An id has no colon, so no other id fits it.
fn owned(robot_id: &RobotId) -> String {
    format!("{robot_id}:")
}

fn put(collection: &str, key: String, value: &impl Serialize) -> Result<Change, AppError> {
    Ok(Change::Put(Document {
        collection: collection.to_owned(),
        key,
        value: serde_json::to_value(value).map_err(storage)?,
    }))
}

fn delete(collection: &str, key: String) -> Change {
    Change::Delete {
        collection: collection.to_owned(),
        key,
    }
}

fn read<T: DeserializeOwned>(value: Value) -> Result<T, AppError> {
    serde_json::from_value(value).map_err(storage)
}

fn failed(error: DocumentsError) -> AppError {
    storage(error)
}

fn storage(error: impl std::fmt::Display) -> AppError {
    AppError::Storage(error.to_string())
}

#[cfg(test)]
fn in_memory() -> RobotStore {
    RobotStore::new(Arc::new(open_home_documents::MemoryDocuments::default()))
}
