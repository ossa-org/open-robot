use std::io;
use std::path::Path;

use open_home_plugin::protocol::Picture;
use regex::Regex;
use serde::Deserialize;

const PLAIN: &str = "generic";

#[derive(Deserialize)]
struct Family {
    pattern: String,
    look: String,
}

/// Which picture belongs to a stock number. The list comes from the interface, which draws the
/// robots, so both always agree.
#[derive(Debug, Default)]
pub struct Pictures(Vec<(Regex, String)>);

impl Pictures {
    /// Reads `pictures/looks.json` of a built view.
    pub fn read(web: &Path) -> io::Result<Self> {
        let text = std::fs::read_to_string(web.join("pictures/looks.json"))?;
        Self::parse(&text).map_err(io::Error::other)
    }

    fn parse(text: &str) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let families: Vec<Family> = serde_json::from_str(text)?;
        let read = families.into_iter().map(|family| {
            let pattern = Regex::new(&format!("(?i){}", family.pattern))?;
            Ok((pattern, family.look))
        });
        Ok(Self(read.collect::<Result<_, regex::Error>>()?))
    }

    pub fn of(&self, sku: Option<&str>) -> Picture {
        let found = sku.and_then(|sku| self.0.iter().find(|(pattern, _)| pattern.is_match(sku)));
        let look = found.map_or(PLAIN, |(_, look)| look.as_str());
        Picture::new(
            format!("/pictures/{look}-light.png"),
            format!("/pictures/{look}-dark.png"),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stock_number_leads_to_a_picture() {
        let pictures = Pictures::parse(r#"[{"pattern":"^i([678])","look":"i7"}]"#).expect("looks");
        assert_eq!(pictures.of(Some("I755840")).dark, "/pictures/i7-dark.png");
        for unknown in [None, Some("x1")] {
            assert_eq!(pictures.of(unknown).light, "/pictures/generic-light.png");
        }
    }
}
