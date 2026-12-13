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
