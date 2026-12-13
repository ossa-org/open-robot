use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use open_robot_app::AppError;
use serde_json::Value;

use super::protocol::MapRef;
use super::shadow::map_entry;
use crate::private_file::keep_private;

const ROTATE_AT_BYTES: u64 = 5_000_000;

/// One JSON object per line, for finding out later what happened. Passwords are cut out.
#[derive(Debug)]
pub struct SessionLog {
    path: PathBuf,
    file: Mutex<Option<File>>,
}

impl SessionLog {
    #[cfg(test)]
    pub fn discard() -> Self {
        Self {
            path: PathBuf::new(),
            file: Mutex::new(None),
        }
    }

    pub fn open(path: impl Into<PathBuf>) -> Result<Self, AppError> {
        let path = path.into();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|error| {
                AppError::Gateway(format!("session log directory failed: {error}"))
            })?;
        }
        keep_private(&path)
            .map_err(|error| AppError::Gateway(format!("session log failed: {error}")))?;
        let file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .map_err(|error| AppError::Gateway(format!("session log failed: {error}")))?;
        Ok(Self {
            path,
            file: Mutex::new(Some(file)),
        })
    }

    pub fn record(&self, robot_id: &str, event: &str, detail: Value) {
        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|duration| duration.as_millis() as u64)
            .unwrap_or(0);
        let line = serde_json::json!({
            "ts": timestamp,
            "robot": robot_id,
            "event": event,
            "detail": redact(detail),
        });
        let Ok(encoded) = serde_json::to_string(&line) else {
            return;
        };
        self.write_line(&encoded);
    }

    /// The versions of its maps a robot listed while this log was written, the oldest first.
    pub fn listed_maps(&self, robot_id: &str) -> Vec<MapRef> {
        let mut found: Vec<MapRef> = Vec::new();
        let older = self.path.with_extension("jsonl.1");
        for path in [&older, &self.path] {
            let Ok(text) = fs::read_to_string(path) else {
                continue;
            };
            let maps = text
                .lines()
                .filter(|line| line.contains("\"pmaps\""))
                .filter_map(|line| serde_json::from_str::<Value>(line).ok())
                .filter(|entry| entry["robot"] == robot_id)
                .filter_map(|entry| entry.pointer("/detail/pmaps")?.as_array().cloned())
                .flatten()
                .filter_map(|map| map_entry(&map));
            for map in maps {
                found.retain(|known| *known != map);
                found.push(map);
            }
        }
        found
    }

    fn write_line(&self, line: &str) {
        let Ok(mut guard) = self.file.lock() else {
            return;
        };
        let Some(file) = guard.as_mut() else {
            return;
        };
        if file.metadata().map(|meta| meta.len()).unwrap_or(0) > ROTATE_AT_BYTES {
            let _ = file.sync_all();
            let rotated = self.path.with_extension("jsonl.1");
            let _ = fs::rename(&self.path, rotated);
            let _ = keep_private(&self.path);
            if let Ok(reopened) = OpenOptions::new()
                .create(true)
                .append(true)
                .open(&self.path)
            {
                *file = reopened;
            }
        }
        let _ = writeln!(file, "{line}");
        let _ = file.flush();
    }
}

fn redact(value: Value) -> Value {
    match value {
        Value::String(text) => Value::String(redact_text(&text)),
        Value::Array(items) => Value::Array(items.into_iter().map(redact).collect()),
        Value::Object(map) => Value::Object(
            map.into_iter()
                .map(|(key, item)| (key, redact(item)))
                .collect(),
        ),
        other => other,
    }
}

fn redact_text(text: &str) -> String {
    let Some(index) = text.find(":1:") else {
        return text.to_owned();
    };
    format!("{}:1:***", &text[..index])
}

#[cfg(test)]
mod tests {
    use super::SessionLog;
    use serde_json::json;

    #[test]
    fn records_a_command_and_redacts_a_password() {
        let path = std::env::temp_dir().join(format!(
            "open-robot-session-{}-{}.jsonl",
            std::process::id(),
            unique_suffix()
        ));
        let log = SessionLog::open(&path).expect("log");
        log.record(
            "BLID1",
            "cmd",
            json!({ "command": "start", "password": ":1:secret-token" }),
        );
        let text = std::fs::read_to_string(&path).expect("read");
        let _ = std::fs::remove_file(&path);
        assert!(text.contains("\"event\":\"cmd\""));
        assert!(text.contains(":1:***"));
        assert!(!text.contains("secret-token"));
    }

    #[test]
    fn finds_the_map_versions_a_robot_listed() {
        let path = std::env::temp_dir().join(format!(
            "open-robot-maps-{}-{}.jsonl",
            std::process::id(),
            unique_suffix()
        ));
        let log = SessionLog::open(&path).expect("log");
        for (robot, version) in [
            ("A", "v1"),
            ("B", "other"),
            ("A", "v2"),
            ("A", "v1"),
            ("A", "v3"),
        ] {
            log.record(robot, "state", json!({ "pmaps": [{ "home": version }] }));
        }
        let versions: Vec<String> = log
            .listed_maps("A")
            .into_iter()
            .map(|map| map.version)
            .collect();
        let _ = std::fs::remove_file(&path);
        assert_eq!(versions, ["v2", "v1", "v3"]);
    }

    fn unique_suffix() -> u128 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|duration| duration.as_nanos())
            .unwrap_or(0)
    }
}
