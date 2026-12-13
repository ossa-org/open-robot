use std::collections::VecDeque;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

use open_roomba_app::{TrafficEntry, TrafficSource};
use open_roomba_domain::RobotPassword;

const KEPT: usize = 5_000;
const KEPT_BYTES: usize = 8 * 1024 * 1024;
const HIDDEN: &str = "[password]";

/// The last messages of one robot. It outlives a session, so a reconnect stays in view.
///
/// The login is never added, and a password inside a message is blanked.
#[derive(Clone, Default)]
pub struct Traffic(Arc<Mutex<Kept>>);

#[derive(Default)]
struct Kept {
    entries: VecDeque<TrafficEntry>,
    bytes: usize,
    last: u64,
}

impl Traffic {
    pub fn add(&self, source: TrafficSource, topic: &str, payload: &str, password: &RobotPassword) {
        let mut kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        kept.last += 1;
        let entry = TrafficEntry {
            seq: kept.last,
            at_ms: epoch_ms(),
            source,
            topic: topic.to_owned(),
            payload: payload.replace(password.expose(), HIDDEN),
        };
        kept.bytes += entry.payload.len();
        kept.entries.push_back(entry);
        while kept.entries.len() > KEPT || (kept.bytes > KEPT_BYTES && kept.entries.len() > 1) {
            if let Some(old) = kept.entries.pop_front() {
                kept.bytes -= old.payload.len();
            }
        }
    }

    pub fn after(&self, seq: u64) -> Vec<TrafficEntry> {
        let kept = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let first = kept.entries.partition_point(|entry| entry.seq <= seq);
        kept.entries.range(first..).cloned().collect()
    }
}

fn epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn password() -> RobotPassword {
        RobotPassword::parse(":1:1486937829:secretToken").expect("password")
    }

    #[test]
    fn keeps_the_newest_and_hands_out_only_what_is_new() {
        let traffic = Traffic::default();
        for number in 0..KEPT + 10 {
            traffic.add(TrafficSource::Sent, "req", &number.to_string(), &password());
        }
        let all = traffic.after(0);
        assert_eq!(all.len(), KEPT);
        assert_eq!(all[0].payload, "10");
        let last = all.last().expect("entry").seq;
        assert_eq!(traffic.after(last - 2).len(), 2);
        assert!(traffic.after(last).is_empty());
    }

    #[test]
    fn large_messages_push_old_ones_out() {
        let traffic = Traffic::default();
        let large = "x".repeat(KEPT_BYTES / 2 + 1);
        for _ in 0..3 {
            traffic.add(TrafficSource::Received, "state", &large, &password());
        }
        assert_eq!(traffic.after(0).len(), 1);
    }

    #[test]
    fn a_password_is_blanked() {
        let traffic = Traffic::default();
        traffic.add(
            TrafficSource::Received,
            "state",
            r#"{"p":":1:1486937829:secretToken"}"#,
            &password(),
        );
        assert_eq!(traffic.after(0)[0].payload, r#"{"p":"[password]"}"#);
    }
}
