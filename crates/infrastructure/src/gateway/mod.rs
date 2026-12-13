//! The local session with a robot, in layers. Each one only knows the one below it.
//!
//! - `registry` keeps one session per robot and implements the application port.
//! - `session` keeps one robot connected: connect, talk, notice a dead link, retry.
//! - `twin` is the robot as last reported. It has no I/O and no clock of its own.
//! - `settings` knows which reported fields can be changed and how.
//! - `traffic` keeps the last messages both ways for the log view.
//! - `protocol` turns commands into payloads and payloads into events.
//! - `wire` frames MQTT packets over any byte stream.
//! - `transport` opens that byte stream. Tests replace it with a scripted robot.

mod log;
mod protocol;
mod registry;
mod session;
mod settings;
mod shadow;
#[cfg(test)]
mod simulator;
mod traffic;
mod transport;
mod twin;
mod wire;

pub use log::SessionLog;
pub use registry::MqttRobotGateway;
