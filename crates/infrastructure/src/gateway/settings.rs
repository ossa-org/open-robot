//! The preferences a robot reports and takes back on `delta`.
//!
//! A setting is offered only when the robot reports its fields, and not when it says that it
//! lacks the ability. Fields that belong together are written together, because the firmware
//! drops half a pair.

use open_roomba_app::Setting;
use serde_json::{Value, json};

const PASSES: [(&str, [bool; 2]); 3] = [
    ("auto", [false, false]),
    ("one", [true, false]),
    ("two", [true, true]),
];
const SUCTION: [(&str, [bool; 2]); 3] = [
    ("auto", [true, false]),
    ("quiet", [false, false]),
    ("strong", [false, true]),
];
const WETNESS: [(&str, u64); 3] = [("low", 1), ("medium", 2), ("high", 3)];
const VOLUMES: [u64; 5] = [0, 25, 50, 75, 100];

/// A field that is on or off. `inverted` ones report the opposite of what their name says here.
struct Switch {
    id: &'static str,
    field: &'static str,
    ability: Option<&'static str>,
    inverted: bool,
}

const SWITCHES: [Switch; 4] = [
    Switch {
        id: "edges",
        field: "openOnly",
        ability: Some("edge"),
        inverted: true,
    },
    Switch {
        id: "finishFullBin",
        field: "binPause",
        ability: Some("binFullDetect"),
        inverted: true,
    },
    Switch {
        id: "childLock",
        field: "childLock",
        ability: None,
        inverted: false,
    },
    Switch {
        id: "ecoCharge",
        field: "ecoCharge",
        ability: Some("eco"),
        inverted: false,
    },
];

pub fn read(root: &Value) -> Vec<Setting> {
    let mut found = Vec::new();
    if let Some(voice) = root.pointer("/langs2/sLang").and_then(Value::as_str) {
        let choices: Vec<String> = root
            .pointer("/langs2/dLangs/langs")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|voice| voice.as_str().map(str::to_owned))
            .collect();
        if choices.len() > 1 {
            found.push(Setting {
                id: "language",
                value: voice.to_owned(),
                choices,
            });
        }
    }
    if let Some(volume) = root.pointer("/audio/volume").and_then(Value::as_u64) {
        let mut choices = VOLUMES.to_vec();
        if !choices.contains(&volume) {
            choices.push(volume);
            choices.sort_unstable();
        }
        found.push(Setting {
            id: "volume",
            value: volume.to_string(),
            choices: choices.iter().map(u64::to_string).collect(),
        });
    }
    if !lacks(root, "multiPass") {
        found.extend(pair(root, "passes", ["noAutoPasses", "twoPass"], &PASSES));
    }
    if ability(root, "carpetBoost").is_some_and(|level| level > 0) {
        found.extend(pair(root, "suction", ["carpetBoost", "vacHigh"], &SUCTION));
    }
    if let Some(level) = root
        .pointer("/padWetness/disposable")
        .and_then(Value::as_u64)
        && let Some((name, _)) = WETNESS.iter().find(|(_, value)| *value == level)
    {
        found.push(Setting {
            id: "wetness",
            value: (*name).to_owned(),
            choices: WETNESS.iter().map(|(name, _)| (*name).to_owned()).collect(),
        });
    }
    for switch in &SWITCHES {
        if switch.ability.is_some_and(|key| lacks(root, key)) {
            continue;
        }
        if let Some(flag) = root.get(switch.field).and_then(Value::as_bool) {
            found.push(Setting {
                id: switch.id,
                value: if flag == switch.inverted { "off" } else { "on" }.to_owned(),
                choices: vec!["on".to_owned(), "off".to_owned()],
            });
        }
    }
    found
}

/// The fields to send for a setting. `None` when the value is not one it can take.
pub fn patch(id: &str, value: &str) -> Option<Value> {
    if let Some(switch) = SWITCHES.iter().find(|switch| switch.id == id) {
        let on = match value {
            "on" => true,
            "off" => false,
            _ => return None,
        };
        return Some(json!({ switch.field: on != switch.inverted }));
    }
    match id {
        "language" => Some(json!({ "langs2": { "sLang": value } })),
        "volume" => Some(json!({ "audio": { "volume": value.parse::<u64>().ok()? } })),
        "passes" => {
            let [manual, two] = flags(&PASSES, value)?;
            Some(json!({ "noAutoPasses": manual, "twoPass": two }))
        }
        "suction" => {
            let [boost, high] = flags(&SUCTION, value)?;
            Some(json!({ "carpetBoost": boost, "vacHigh": high }))
        }
        "wetness" => {
            let level = WETNESS.iter().find(|(name, _)| *name == value)?.1;
            Some(json!({ "padWetness": { "disposable": level, "reusable": level } }))
        }
        _ => None,
    }
}

fn pair(
    root: &Value,
    id: &'static str,
    fields: [&str; 2],
    options: &[(&str, [bool; 2])],
) -> Option<Setting> {
    let flag = |field| root.get(field).and_then(Value::as_bool);
    let current = [flag(fields[0])?, flag(fields[1])?];
    let (name, _) = options
        .iter()
        .find(|(_, flags)| *flags == current)
        .or_else(|| options.iter().find(|(_, flags)| flags[0] == current[0]))?;
    Some(Setting {
        id,
        value: (*name).to_owned(),
        choices: options.iter().map(|(name, _)| (*name).to_owned()).collect(),
    })
}

fn flags(options: &[(&str, [bool; 2])], value: &str) -> Option<[bool; 2]> {
    options
        .iter()
        .find(|(name, _)| *name == value)
        .map(|(_, flags)| *flags)
}

fn ability(root: &Value, key: &str) -> Option<u64> {
    root.get("cap")?.get(key)?.as_u64()
}

fn lacks(root: &Value, key: &str) -> bool {
    ability(root, key) == Some(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn i7() -> Value {
        json!({
            "cap": { "multiPass": 2, "edge": 0, "eco": 1, "binFullDetect": 2 },
            "langs2": { "sLang": "en-US_1", "dLangs": { "langs": ["en-US_1", "pl-PL_1"] } },
            "noAutoPasses": true, "twoPass": false,
            "carpetBoost": false, "vacHigh": false,
            "openOnly": false, "binPause": true, "ecoCharge": false,
        })
    }

    fn values(root: &Value) -> Vec<(&'static str, String)> {
        read(root)
            .into_iter()
            .map(|setting| (setting.id, setting.value))
            .collect()
    }

    #[test]
    fn offers_what_the_robot_reports_and_can_do() {
        assert_eq!(
            values(&i7()),
            [
                ("language", "en-US_1".to_owned()),
                ("passes", "one".to_owned()),
                ("finishFullBin", "off".to_owned()),
                ("ecoCharge", "off".to_owned()),
            ]
        );
        assert!(read(&json!({})).is_empty());
    }

    #[test]
    fn a_robot_without_abilities_still_offers_the_fields_it_reports() {
        assert_eq!(
            values(&json!({ "openOnly": true, "childLock": true })),
            [("edges", "off".to_owned()), ("childLock", "on".to_owned())]
        );
    }

    #[test]
    fn every_choice_reads_back_as_itself() {
        let mut root = i7();
        root["cap"] = json!({ "carpetBoost": 1 });
        root["padWetness"] = json!({ "disposable": 2, "reusable": 2 });
        root["audio"] = json!({ "volume": 40 });
        root["childLock"] = json!(false);
        let offered = read(&root);
        assert_eq!(offered.len(), 9);
        for setting in offered {
            for choice in &setting.choices {
                let mut shadow = super::super::shadow::Shadow::default();
                shadow.merge(&root);
                shadow.merge(&patch(setting.id, choice).expect("patch"));
                let now = shadow.settings();
                let read = now.iter().find(|other| other.id == setting.id);
                assert_eq!(read.map(|read| &read.value), Some(choice), "{}", setting.id);
            }
        }
    }

    #[test]
    fn nonsense_makes_no_message() {
        assert_eq!(patch("passes", "nine"), None);
        assert_eq!(patch("edges", "maybe"), None);
        assert_eq!(patch("password", "x"), None);
    }
}
