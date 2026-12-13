import { playScene } from "./scenes";

const query = new URLSearchParams(window.location.search);
document.documentElement.style.colorScheme = query.get("theme") ?? "light dark";
playScene(query.get("scene") ?? "docked");
void import("../src/main");
