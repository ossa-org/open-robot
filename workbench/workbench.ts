import { SCENE_NAMES } from "./scenes";

const form = document.querySelector("form")!;
const frame = document.querySelector("iframe")!;
document.querySelector<HTMLElement>(".lights")!.hidden = !navigator.userAgent.includes("Mac");
const fields = form.elements as typeof form.elements &
  Record<"scene" | "theme" | "size", HTMLSelectElement>;

fields.scene.append(...SCENE_NAMES.map((name) => new Option(name)));
for (const [name, value] of new URLSearchParams(window.location.search)) {
  if (name === "scene" || name === "theme" || name === "size") {
    fields[name].value = value;
  }
}

/** Loads the chosen scene afresh and keeps the choice in the address. */
function show() {
  const scene = fields.scene.value;
  const theme = fields.theme.value;
  const size = fields.size.value;
  const [width, height] = size.split("x");
  frame.width = width;
  frame.height = height;
  frame.src = `./scene.html?${new URLSearchParams({ scene, theme })}`;
  window.history.replaceState(null, "", `?${new URLSearchParams({ scene, theme, size })}`);
}

form.addEventListener("change", show);
form.addEventListener("submit", (event) => {
  event.preventDefault();
  show();
});
show();
