//! Draws the app's mark for the menu bar: an open ring around a button, like the one in
//! `icons/logo.svg`.

use tauri::image::Image;

pub const FRAMES: usize = 24;

const SIZE: u32 = 64;
const SCALE: f32 = 64.0 / 60.0;
const RING_RADIUS: f32 = 24.0;
const RING_HALF_WIDTH: f32 = 3.5;
const RING_REACH: f32 = 148.0;
const BUTTON_RADIUS: f32 = 9.0;
const OFFLINE_ALPHA: f32 = 0.45;

/// Menu bars on macOS tint the icon themselves. Elsewhere it has to be light.
const INK: [u8; 3] = if cfg!(target_os = "macos") {
    [0, 0, 0]
} else {
    [0xe6, 0xed, 0xf3]
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mark {
    Offline,
    Rest,
    Working(usize),
    Alert,
}

pub fn image(mark: Mark) -> Image<'static> {
    Image::new_owned(pixels(mark), SIZE, SIZE)
}

fn pixels(mark: Mark) -> Vec<u8> {
    let mut rgba = Vec::with_capacity((SIZE * SIZE * 4) as usize);
    for row in 0..SIZE {
        for column in 0..SIZE {
            let x = (column as f32 + 0.5 - 32.0) / SCALE;
            let y = (row as f32 + 0.5 - 32.0) / SCALE;
            let alpha = (coverage(mark, x, y) * 255.0).round() as u8;
            rgba.extend_from_slice(&[INK[0], INK[1], INK[2], alpha]);
        }
    }
    rgba
}

fn coverage(mark: Mark, x: f32, y: f32) -> f32 {
    let turn = match mark {
        Mark::Working(frame) => 360.0 * (frame % FRAMES) as f32 / FRAMES as f32,
        _ => 0.0,
    };
    let middle = match mark {
        Mark::Alert => exclamation(x, y),
        _ => fill(x.hypot(y) - BUTTON_RADIUS),
    };
    let strength = if mark == Mark::Offline {
        OFFLINE_ALPHA
    } else {
        1.0
    };
    middle.max(fill(ring_distance(x, y, turn))) * strength
}

/// Distance to the ring, which is open at the bottom until it turns.
fn ring_distance(x: f32, y: f32, turn: f32) -> f32 {
    let from_top = (y.atan2(x).to_degrees() + 90.0 - turn + 180.0).rem_euclid(360.0) - 180.0;
    if from_top.abs() <= RING_REACH {
        return (x.hypot(y) - RING_RADIUS).abs() - RING_HALF_WIDTH;
    }
    let (cap_x, cap_y) = on_ring(turn + RING_REACH.copysign(from_top));
    (x - cap_x).hypot(y - cap_y) - RING_HALF_WIDTH
}

fn exclamation(x: f32, y: f32) -> f32 {
    let bar = x.hypot(y - y.clamp(-9.5, 1.5)) - 3.2;
    let dot = x.hypot(y - 10.5) - 3.6;
    fill(bar.min(dot))
}

/// A point on the ring, measured in degrees clockwise from the top.
fn on_ring(from_top: f32) -> (f32, f32) {
    let (sin, cos) = from_top.to_radians().sin_cos();
    (sin * RING_RADIUS, -cos * RING_RADIUS)
}

fn fill(distance: f32) -> f32 {
    (0.5 - distance * SCALE).clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_ring_is_open_at_the_bottom_around_a_button() {
        assert_eq!(coverage(Mark::Rest, 0.0, 0.0), 1.0);
        assert_eq!(coverage(Mark::Rest, 0.0, -RING_RADIUS), 1.0);
        assert_eq!(coverage(Mark::Rest, 0.0, RING_RADIUS), 0.0);
        assert_eq!(coverage(Mark::Rest, 16.0, 0.0), 0.0);
    }

    #[test]
    fn both_halves_are_the_same_at_rest() {
        for mark in [Mark::Rest, Mark::Alert, Mark::Offline] {
            let rgba = pixels(mark);
            let alpha = |x: u32, y: u32| rgba[((y * SIZE + x) * 4 + 3) as usize];
            for y in 0..SIZE {
                for x in 0..SIZE / 2 {
                    assert!(alpha(x, y).abs_diff(alpha(SIZE - 1 - x, y)) <= 1);
                }
            }
        }
    }

    #[test]
    fn a_working_ring_turns_once() {
        assert_eq!(coverage(Mark::Working(FRAMES / 2), 0.0, RING_RADIUS), 1.0);
        assert_ne!(pixels(Mark::Working(1)), pixels(Mark::Working(2)));
        assert_eq!(pixels(Mark::Working(FRAMES)), pixels(Mark::Rest));
    }

    #[test]
    fn every_state_has_its_own_picture() {
        let marks = [Mark::Offline, Mark::Rest, Mark::Alert].map(pixels);
        assert_ne!(marks[0], marks[1]);
        assert_ne!(marks[1], marks[2]);
        assert_eq!(marks[1].len(), (SIZE * SIZE * 4) as usize);
    }
}
