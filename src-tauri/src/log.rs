use std::fmt::Debug;
use std::sync::Arc;

use open_roomba_infrastructure::SessionLog;
use serde_json::{Map, Value, json};
use tracing::field::{Field, Visit};
use tracing::{Event, Level, Subscriber};
use tracing_subscriber::filter::Targets;
use tracing_subscriber::layer::{Context, Layer, SubscriberExt};
use tracing_subscriber::util::SubscriberInitExt;
use tracing_subscriber::{EnvFilter, fmt};

/// Sends our own events and every panic to the session log, next to what robots say.
///
/// Libraries are left out: the database layer would fill the file with queries.
pub fn start(log: Arc<SessionLog>) {
    let console = fmt::layer()
        .with_target(false)
        .compact()
        .with_filter(EnvFilter::from_default_env());
    let file = AppEvents(log).with_filter(Targets::new().with_target("open_roomba", Level::INFO));
    let _ = tracing_subscriber::registry()
        .with(console)
        .with(file)
        .try_init();

    let print = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |panic| {
        tracing::error!(%panic, "the app panicked");
        print(panic);
    }));
    tracing::info!(
        version = env!("CARGO_PKG_VERSION"),
        os = std::env::consts::OS,
        arch = std::env::consts::ARCH,
        "app started"
    );
}

struct AppEvents(Arc<SessionLog>);

impl<S: Subscriber> Layer<S> for AppEvents {
    fn on_event(&self, event: &Event<'_>, _context: Context<'_, S>) {
        let mut fields = Fields(Map::new());
        event.record(&mut fields);
        fields.0.insert(
            "level".to_owned(),
            json!(event.metadata().level().to_string()),
        );
        self.0.record("", "app", Value::Object(fields.0));
    }
}

struct Fields(Map<String, Value>);

impl Visit for Fields {
    fn record_str(&mut self, field: &Field, value: &str) {
        self.0.insert(field.name().to_owned(), json!(value));
    }

    fn record_debug(&mut self, field: &Field, value: &dyn Debug) {
        self.0
            .insert(field.name().to_owned(), json!(format!("{value:?}")));
    }
}
