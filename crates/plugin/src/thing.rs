use open_home_plugin::protocol::{
    ActionMeaning, ActionSpec, Kind, Property, Schema, Thing, Tone, WidgetSize, WidgetSpec,
};
use open_robot_app::{DashboardView, LinkState, Summary, Tone as RobotTone, command_label};
use open_robot_domain::RobotCommand;

use crate::Pictures;

/// The action that takes a room, and the name of the room in its input.
pub const CLEAN_ROOM: &str = "clean-room";
pub const ROOM: &str = "room";

/// A robot as a thing of the home.
pub fn describe(dashboard: &DashboardView, pictures: &Pictures) -> Thing {
    let summary = Summary::from(dashboard);
    let snapshot = &dashboard.snapshot;
    let status = snapshot.status.as_ref();
    let reported = status.and_then(|status| status.diagnostics.model_sku.as_deref());
    let id = &dashboard.robot.id;
    let mut thing = Thing::new(id.as_str(), summary.name)
        .is(Kind::VACUUM)
        .available(!matches!(
            snapshot.link,
            LinkState::Closed | LinkState::Retrying
        ))
        .picture(pictures.of(reported.or(dashboard.robot.model.as_deref())))
        .view(format!("/?robot={id}"))
        .property("status", Property::status(), summary.status)
        .property("tone", Property::tone(), tone_of(summary.tone))
        .widget("robot", robot(id))
        .widget("cleanings", cleanings(id))
        .widget("rooms", rooms(dashboard))
        .widget("map", map(id));
    if let Some(percent) = dashboard.battery_percent() {
        thing = thing.property("battery", Property::battery(), percent);
    }
    if let Some(notice) = &dashboard.notice {
        let property = Property::new(Schema::text()).titled("Notice");
        thing = thing.property("notice", property, notice.title.clone());
    }
    for command in buttons(dashboard) {
        let spec = ActionSpec::new(command_label(command))
            .means(meaning_of(command))
            .ready(dashboard.available_commands.contains(&command));
        thing = thing.action(command.name(), spec);
    }
    if let Some(spec) = clean_room(dashboard) {
        thing = thing.action(CLEAN_ROOM, spec);
    }
    thing
}

/// One room at a time, by the name a person knows it by. A robot on its way has no room to choose.
fn clean_room(dashboard: &DashboardView) -> Option<ActionSpec> {
    let rooms = &dashboard.snapshot.rooms;
    if rooms.is_empty() {
        return None;
    }
    let choices = rooms.iter().map(|room| (&*room.id, &*room.name));
    let input = Schema::object(
        [(ROOM, Schema::named_choice(choices).titled("Room"))],
        &[ROOM],
    );
    let is_ready = buttons(dashboard)[1] == RobotCommand::Start
        && dashboard.available_commands.contains(&RobotCommand::Start);
    Some(ActionSpec::new("Clean a room").input(input).ready(is_ready))
}

fn robot(id: &str) -> WidgetSpec {
    let sizes = [WidgetSize::Wide, WidgetSize::Small, WidgetSize::Mini];
    WidgetSpec::new("Robot", format!("/?robot={id}&widget=robot"), &sizes)
        .description("Battery, state and controls")
        .interactive()
}

fn cleanings(id: &str) -> WidgetSpec {
    let sizes = [WidgetSize::Wide, WidgetSize::Mini];
    let view = format!("/?robot={id}&widget=cleanings");
    WidgetSpec::new("Cleanings", view, &sizes)
        .description("Cleaned floor, estimated from the driven path")
        .interactive()
}

/// The names of the pictures are also in `src/widgets/roomIcons.ts`.
const ROOM_PICTURES: [(&str, &str); 11] = [
    ("auto", "Automatic"),
    ("kitchen", "Kitchen"),
    ("living", "Living room"),
    ("bedroom", "Bedroom"),
    ("bathroom", "Bathroom"),
    ("dining", "Dining room"),
    ("children", "Children’s room"),
    ("office", "Office"),
    ("laundry", "Laundry"),
    ("other", "Other room"),
    ("hidden", "Not shown"),
];

/// A person chooses the picture of each room, and which rooms are there.
fn rooms(dashboard: &DashboardView) -> WidgetSpec {
    let view = format!("/?robot={}&widget=rooms", dashboard.robot.id);
    let known = &dashboard.snapshot.rooms;
    let names: Vec<_> = known
        .iter()
        .map(|room| format!("room-{}", room.id))
        .collect();
    let fields = names.iter().zip(known).map(|(name, room)| {
        let picture = Schema::named_choice(ROOM_PICTURES).titled(&room.name);
        (name.as_str(), picture.default_to("auto"))
    });
    WidgetSpec::new("Rooms", view, &[WidgetSize::Wide])
        .description("Tap a room to clean it")
        .interactive()
        .config(Schema::object(fields, &[]))
}

fn map(id: &str) -> WidgetSpec {
    let sizes = [WidgetSize::Large, WidgetSize::Wide, WidgetSize::Small];
    let look = Schema::named_choice([("model", "3D model"), ("plan", "2D plan")]);
    let shown = |title: &str| Schema::boolean().titled(title).default_to(true);
    let hidden = |title: &str| Schema::boolean().titled(title).default_to(false);
    let config = Schema::object(
        [
            ("look", look.titled("Look").default_to("model")),
            ("walls", shown("Walls and rooms")),
            ("names", hidden("Room names when wide")),
            ("drives", shown("Driven path")),
            ("status", hidden("Name and status under the map")),
        ],
        &[],
    );
    WidgetSpec::new("Map", format!("/?robot={id}&widget=map"), &sizes)
        .description("Live position and driven path")
        .interactive()
        .config(config)
}

/// Stop, the one command that makes sense now, and the way to the base.
fn buttons(dashboard: &DashboardView) -> [RobotCommand; 3] {
    let main = [RobotCommand::Pause, RobotCommand::Resume]
        .into_iter()
        .find(|command| dashboard.available_commands.contains(command));
    [
        RobotCommand::Stop,
        main.unwrap_or(RobotCommand::Start),
        RobotCommand::Dock,
    ]
}

fn meaning_of(command: RobotCommand) -> ActionMeaning {
    match command {
        RobotCommand::Start | RobotCommand::Resume | RobotCommand::Train => ActionMeaning::START,
        RobotCommand::Pause => ActionMeaning::PAUSE,
        RobotCommand::Stop => ActionMeaning::STOP,
        RobotCommand::Dock => ActionMeaning::HOME,
    }
}

fn tone_of(tone: RobotTone) -> Tone {
    match tone {
        RobotTone::Off => Tone::Off,
        RobotTone::Waiting => Tone::Waiting,
        RobotTone::Ready => Tone::Ready,
        RobotTone::Working => Tone::Active,
        RobotTone::Warning => Tone::Warning,
    }
}

#[cfg(test)]
mod tests {
    use open_robot_app::{PairedRobotView, RobotSnapshot, RoomTarget};
    use serde_json::json;

    use super::*;

    fn dashboard(link: LinkState, available_commands: Vec<RobotCommand>) -> DashboardView {
        DashboardView {
            robot: PairedRobotView {
                id: "A1".to_owned(),
                name: Some("Dusty".to_owned()),
                model: None,
                address: "192.168.1.2".to_owned(),
            },
            phase: "cleaning".to_owned(),
            available_commands,
            notice: None,
            snapshot: RobotSnapshot {
                link,
                ..RobotSnapshot::default()
            },
            survey: None,
        }
    }

    #[test]
    fn a_working_robot_offers_what_it_can_do_now() {
        let commands = vec![RobotCommand::Pause, RobotCommand::Dock, RobotCommand::Train];
        let thing = describe(
            &dashboard(LinkState::Online, commands),
            &Pictures::default(),
        );
        open_home_plugin::testing::check(&thing);
        assert_eq!(thing.title, "Dusty");
        assert_eq!(thing.values["status"], "Cleaning");
        assert_eq!(thing.values["tone"], "active");
        let ready = |name: &str| thing.actions.get(name).map(|action| action.ready);
        assert_eq!(
            ["stop", "pause", "dock", "start", "train"].map(ready),
            [Some(false), Some(true), Some(true), None, None]
        );
    }

    #[test]
    fn a_room_is_chosen_by_its_name() {
        let room = |id: &str, name: &str| RoomTarget {
            id: id.to_owned(),
            name: name.to_owned(),
            kind: "rid".to_owned(),
            map_id: "home".to_owned(),
            map_version: None,
        };
        let with = |commands: Vec<RobotCommand>| {
            let mut dashboard = dashboard(LinkState::Online, commands);
            dashboard.snapshot.rooms = vec![room("7", "Kitchen"), room("9", "Hall")];
            describe(&dashboard, &Pictures::default())
        };
        let thing = with(vec![RobotCommand::Start]);
        open_home_plugin::testing::check(&thing);
        let clean = &thing.actions[CLEAN_ROOM];
        assert!(clean.ready);
        let schema = clean.input.as_ref().expect("input");
        assert!(schema.check(&json!({ "room": "9" })).is_ok());
        assert!(schema.check(&json!({ "room": "8" })).is_err());
        let config = thing.widgets["rooms"].config.as_ref().expect("config");
        assert_eq!(config.0["properties"]["room-9"]["title"], "Hall");
        assert!(config.check(&json!({ "room-9": "hidden" })).is_ok());
        assert!(config.check(&json!({ "room-9": "cellar" })).is_err());
        assert!(!with(vec![RobotCommand::Pause]).actions[CLEAN_ROOM].ready);
        assert!(!with(vec![RobotCommand::Start, RobotCommand::Resume]).actions[CLEAN_ROOM].ready);
    }

    #[test]
    fn a_robot_that_is_away_is_not_available() {
        let away = describe(
            &dashboard(LinkState::Retrying, Vec::new()),
            &Pictures::default(),
        );
        assert!(!away.available);
        assert!(!away.properties.contains_key("battery"));
    }
}
