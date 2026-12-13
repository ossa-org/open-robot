use open_roomba_app::{AppError, RobotBackup};

pub fn encode_backup_toml(backup: &RobotBackup) -> Result<String, AppError> {
    toml::to_string_pretty(backup).map_err(|error| AppError::Storage(error.to_string()))
}

pub fn decode_backup_toml(contents: &str) -> Result<RobotBackup, AppError> {
    toml::from_str(contents).map_err(|error| AppError::Storage(error.to_string()))
}

#[cfg(test)]
mod tests {
    use open_roomba_app::ExportedRobot;

    use super::*;

    #[test]
    fn round_trips_toml_backup() {
        let backup = RobotBackup {
            version: 1,
            robots: vec![ExportedRobot {
                id: "ABCDEF0123456789".to_owned(),
                name: Some("Kitchen".to_owned()),
                model: Some("i715820".to_owned()),
                address: "192.168.1.40".to_owned(),
                password: Some(":1:1486937829:secret".to_owned()),
            }],
        };
        let encoded = encode_backup_toml(&backup).expect("encode");
        let decoded = decode_backup_toml(&encoded).expect("decode");
        assert_eq!(decoded, backup);
        assert!(encoded.contains("Kitchen"));
    }
}
