# Pictures

The pictures in the root README show made-up robots and a made-up home. `workbench/window.html` sets the app window on a backdrop of 1440 by 900 points.

The backdrop is Golden Gate, the default wallpaper of macOS 27. It belongs to Apple and the licences of this repository do not cover it, so the file itself is not here. On a Mac, copy it first:

```bash
sips -s format jpeg /System/Library/CoreServices/DefaultDesktop.heic --out workbench/backdrop.jpg
```

Without it the backdrop is plain grey.

1. Run `pnpm workbench`.
2. Open `http://127.0.0.1:1430/window.html` with the query from the table and `theme=dark` or `theme=light`.
3. Wait until the map has settled, then capture the page at 1.5 times its size, 2160 by 1350 pixels, as JPEG.

| File | Query |
| --- | --- |
| `map` | `scene=docked` |
| `cleaning` | `scene=cleaning` |
| `mapping` | `scene=exploring` |
| `help` | `scene=lost` |
| `log` | `scene=cleaning&press=Log` |

The `banner` and `how` drawings are SVG files, one for each theme. Change both together.

`press` presses the button with that label. Never use a picture of a real home, network name or robot.
