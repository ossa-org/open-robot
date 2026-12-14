import "./styles.css";
import { host } from "#host";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { reportProblem } from "./api";
import { App } from "./App";
import { Crash } from "./Crash";
import { MapWidget, widgetAsked } from "./MapWidget";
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

const root = document.getElementById("root");
if (root) {
  const widget = host.menuBar ? null : widgetAsked(window.location.search);
  const system = navigator.userAgent.includes("Mac") ? "overlay" : "system";
  document.documentElement.dataset.frame = widget ? "widget" : host.menuBar ? system : "view";
  createRoot(root).render(
    <StrictMode>
      <Crash>
        {widget ? <MapWidget {...widget} /> : <App />}
      </Crash>
    </StrictMode>,
  );
}
