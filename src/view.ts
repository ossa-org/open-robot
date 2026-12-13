export type View = "map" | "robot" | "log";

const KEY = "view";

/** What the middle of the window shows when there is a map. Kept on this computer. */
export function storedView(): View {
  try {
    return localStorage.getItem(KEY) === "robot" ? "robot" : "map";
  } catch {
    return "map";
  }
}

const FLAT_KEY = "flat";

/** Whether the map was last shown as a plan from above. Kept on this computer. */
export function storedFlat(): boolean {
  try {
    return localStorage.getItem(FLAT_KEY) === "yes";
  } catch {
    return false;
  }
}

export function storeFlat(isFlat: boolean) {
  try {
    localStorage.setItem(FLAT_KEY, isFlat ? "yes" : "no");
  } catch {
    return;
  }
}

/** The log is for a look now and then, so the app never opens on it. */
export function storeView(view: View) {
  if (view === "log") {
    return;
  }
  try {
    localStorage.setItem(KEY, view);
  } catch {
    return;
  }
}
