//! Open Robot as a plugin of Open Home.
//!
//! The app is the same as on a desktop. Here the portal keeps its documents, every robot is a
//! thing of the home, and the interface is a view that knows who is looking.
#![cfg(unix)]

mod pictures;
mod plugin;
mod rights;
mod thing;
mod view;

pub use pictures::Pictures;
pub use plugin::RobotPlugin;
pub use view::view;
