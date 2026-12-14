export type View = "map" | "robot" | "log";

const KEY = "view";
const FLAT_KEY = "flat";

/** What was kept on this computer. A view inside Open Home has no such place. */
export function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    return;
  }
}

/** What the middle of the window shows when there is a map. */
export const storedView = (): View => (stored(KEY) === "robot" ? "robot" : "map");

/** Whether the map was last shown as a plan from above. */
export const storedFlat = () => stored(FLAT_KEY) === "yes";

export const storeFlat = (isFlat: boolean) => store(FLAT_KEY, isFlat ? "yes" : "no");

/** The log is for a look now and then, so the app never opens on it. */
export function storeView(view: View) {
  if (view !== "log") {
    store(KEY, view);
  }
}
