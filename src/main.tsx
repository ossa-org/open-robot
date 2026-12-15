import "./styles.css";
import { host } from "#host";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { reportProblem } from "./api";
import { Crash } from "./Crash";
import { widgetAsked, type Asked } from "./widgets/asked";
import { speakLikeHome } from "./words";

declare global {
  interface Window {
    openHome?: { language?: string };
  }
}

window.addEventListener("contextmenu", (event) => {
  if (!(event.target instanceof HTMLInputElement)) {
    event.preventDefault();
  }
});

window.addEventListener("error", (event) => reportProblem(event.error ?? event.message));
window.addEventListener("unhandledrejection", (event) => reportProblem(event.reason));

if (!host.menuBar) {
  await speakLikeHome(window.openHome).catch(() => undefined);
}

/** A widget leaves out the rest of the interface, so a dashboard with many of them stays light. */
async function load(asked: Asked | null) {
  if (!asked) {
    return (await import("./App")).App;
  }
  const { Widget } = await import("./widgets/Widget");
  return () => <Widget {...asked} />;
}

const root = document.getElementById("root");
if (root) {
  const widget = host.menuBar ? null : widgetAsked(window.location.search);
  const system = navigator.userAgent.includes("Mac") ? "overlay" : "system";
  document.documentElement.dataset.frame = widget ? "widget" : host.menuBar ? system : "view";
  const Shown = await load(widget);
  createRoot(root).render(
    <StrictMode>
      <Crash>
        <Shown />
      </Crash>
    </StrictMode>,
  );
}
