use async_trait::async_trait;

use crate::AppError;

/// Everything the app keeps, in one file. It holds passwords, so it is a secret.
#[async_trait]
pub trait BackupPort: Send + Sync {
    async fn make(&self) -> Result<Vec<u8>, AppError>;
    /// Adds what a backup holds and replaces what has the same name. It deletes nothing.
    async fn bring_in(&self, bytes: &[u8]) -> Result<(), AppError>;
}
