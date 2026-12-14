#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fault {
    code: u16,
}

impl Fault {
    pub fn from_code(code: u16) -> Option<Self> {
        (code != 0).then_some(Self { code })
    }

    pub fn code(self) -> u16 {
        self.code
    }

    pub fn description(self) -> Option<&'static str> {
        describe(self.code)
    }

    pub fn advice(self) -> Option<&'static str> {
        advise(self.code)
    }
}

/// What to do about it. Only where the fix is short and certain.
fn advise(code: u16) -> Option<&'static str> {
    let text = match code {
        1 | 3 | 13 => "Set the robot on flat floor.",
        2 | 1000 | 1001 => "Remove hair and threads from the brushes.",
        4 | 5 | 7 | 10 => "Clear the wheels and check that they turn freely.",
        6 | 12 => "Wipe the sensors underneath.",
        8 | 11 | 14 => "Take the bin out and click it back in.",
        9 => "Tap the bumper to free it.",
        17 | 33 | 48 => "Clear its path and turn on the lights.",
        25 | 31 | 34 | 39 | 47 => "Hold the Clean button to restart the robot.",
        36 => "Empty the bin.",
        68 | 1003 => "Wipe the camera on top, then restart the robot.",
        1010 => {
            "Put it on the base. Clear the way and check that the base is plugged in where it always was."
        }
        224 => "Try again. If it keeps happening, build a new map.",
        _ => return None,
    };
    Some(text)
}

fn describe(code: u16) -> Option<&'static str> {
    let text = match code {
        1 => "Left wheel off floor",
        2 => "Main brushes stuck",
        3 => "Right wheel off floor",
        4 => "Left wheel stuck",
        5 => "Right wheel stuck",
        6 => "Stuck near a cliff",
        7 => "Left wheel error",
        8 => "Bin error",
        9 => "Bumper stuck",
        10 => "Right wheel error",
        11 => "Bin error",
        12 => "Cliff sensor issue",
        13 => "Both wheels off floor",
        14 => "Bin missing",
        15 => "The robot restarted",
        16 => "Bumped unexpectedly",
        17 => "Path blocked",
        18 => "Docking issue",
        19 => "Undocking issue",
        20 => "Docking issue",
        21 => "Navigation problem",
        22 => "Navigation problem",
        23 => "Battery issue",
        24 => "Navigation problem",
        25 => "Reboot required",
        26 => "Vacuum problem",
        27 => "Vacuum problem",
        29 => "Software update needed",
        30 => "Vacuum problem",
        31 => "Reboot required",
        32 => "Smart map problem",
        33 => "Path blocked",
        34 => "Reboot required",
        35 => "Unrecognized cleaning pad",
        36 => "Bin full",
        37 => "Tank needs refilling",
        38 => "Vacuum problem",
        39 => "Reboot required",
        40 => "Navigation problem",
        41 => "Timed out",
        42 => "Localization problem",
        43 => "Navigation problem",
        44 => "Pump issue",
        45 => "Lid open",
        46 => "Low battery",
        47 => "Reboot required",
        48 => "Path blocked",
        52 => "Pad requires attention",
        53 => "Software update required",
        58 => "Navigation problem",
        62 => "Stop button pressed",
        63 => "Hardware problem detected",
        65 => "Hardware problem detected",
        66 => "Low memory",
        68 => "Camera problem",
        69 => "Navigation problem",
        70 => "Cannot sense the base",
        73 => "Pad type changed",
        74 => "Maximum cleaning area reached",
        75 => "Navigation problem",
        76 => "Hardware problem detected",
        78 => "Left wheel error",
        79 => "Right wheel error",
        85 | 86 => "The way to the base is blocked",
        88 => "Back-up refused",
        89 => "Mission runtime too long",
        98 => "Software error",
        99 => "Navigation problem",
        101 => "Battery is not connected",
        102 | 103 => "Charging error",
        104 => "No charge current",
        105 => "Charging current too low",
        106 => "Battery too warm",
        107 => "Battery temperature incorrect",
        108 | 111 | 118 => "Battery communication failure",
        109 => "Battery error",
        110 => "Battery cell imbalance",
        112 => "Invalid charging load",
        114 => "Internal battery failure",
        115 => "Cell failure during charging",
        116 => "Charging error of home base",
        119 => "Charging timeout",
        120 | 123 => "Battery not initialized",
        121 => "Clean the charging contacts",
        122 => "Charging system error",
        216 => "Charging base bag full",
        224 => "Start refused: the map does not match",
        1000 | 1001 => "Side brush stuck",
        1003 => "Camera problem",
        1004 => "Map was unavailable",
        1008 => "Cleaning arm stuck",
        1009 => "Robot stalled",
        1010 => "Could not find the way back",
        _ => return None,
    };
    Some(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zero_code_means_no_fault() {
        assert_eq!(Fault::from_code(0), None);
    }

    #[test]
    fn known_code_has_description() {
        let fault = Fault::from_code(36).expect("non-zero code");
        assert_eq!(fault.code(), 36);
        assert_eq!(fault.description(), Some("Bin full"));
    }

    #[test]
    fn four_digit_codes_from_newer_firmware_are_named() {
        let fault = Fault::from_code(1010).expect("non-zero code");
        assert_eq!(fault.description(), Some("Could not find the way back"));
    }

    #[test]
    fn advice_is_given_only_for_a_fault_with_a_name() {
        let faults: Vec<_> = (1..2_000).filter_map(Fault::from_code).collect();
        let advised: Vec<_> = faults
            .iter()
            .filter(|fault| fault.advice().is_some())
            .collect();
        assert!(advised.len() > 20);
        for fault in advised {
            assert!(fault.description().is_some(), "{}", fault.code());
        }
        for text in faults.iter().filter_map(|fault| fault.description()) {
            assert!(!text.is_empty() && !text.ends_with('.'), "{text}");
        }
    }

    #[test]
    fn unknown_code_keeps_number_without_description() {
        let fault = Fault::from_code(999).expect("non-zero code");
        assert_eq!(fault.description(), None);
    }
}
