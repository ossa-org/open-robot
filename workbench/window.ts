const query = new URLSearchParams(window.location.search);
const frame = document.querySelector("iframe")!;
const theme = query.get("theme") ?? "light dark";

/** Presses the button with this label once the scene has one. */
function press(label: string) {
  const buttons = [...(frame.contentDocument?.querySelectorAll("button") ?? [])];
  const button = buttons.find((item) => (item.ariaLabel ?? item.textContent)?.trim() === label);
  if (button) {
    button.click();
  } else {
    window.setTimeout(() => press(label), 100);
  }
}

document.documentElement.style.colorScheme = theme;
frame.src = `./scene.html?${new URLSearchParams({ scene: query.get("scene") ?? "docked", theme })}`;
frame.addEventListener("load", () => query.getAll("press").forEach(press));
