import { LOOK_IDS, lookOf, PATTERNS } from "../src/robot/looks";
import { photograph } from "../src/robot/studio";

/** Pictures of the robots for the home screen of Open Home. Every link is a file that belongs in `crates/plugin/web/pictures`. */

const PIXELS = 320;
const TURN = 2;
const SAMPLES: Partial<Record<string, string>> = {
  r600: "R675020",
  r694: "R694020",
  r800: "R890020",
  r900: "R980040",
  e: "e515020",
  i3: "i355020",
  i7: "i755840",
  j: "j755840",
  s9: "s955840",
  m6: "m611220",
};

function link(name: string, href: string, picture?: string) {
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = name;
  if (picture) {
    anchor.append(Object.assign(new Image(), { src: picture }));
  }
  anchor.append(name);
  document.body.append(anchor);
}

const looks = `${JSON.stringify(PATTERNS, null, 2)}\n`;
link("looks.json", `data:application/json,${encodeURIComponent(looks)}`);
for (const id of LOOK_IDS) {
  for (const theme of ["light", "dark"]) {
    const shot = { pixels: PIXELS, turn: TURN, light: "#ffffff", dark: theme === "dark", ground: null, loading: null };
    const picture = photograph(lookOf(SAMPLES[id]), shot);
    if (picture) {
      const href = picture.toDataURL("image/png");
      link(`${id}-${theme}.png`, href, href);
    }
  }
}
