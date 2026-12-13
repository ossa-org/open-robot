import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { reportProblem } from "./api";
import { App } from "./App";
import { Crash } from "./Crash";

window.addEventListener("contextmenu", (event) => {
  if (!(event.target instanceof HTMLInputElement)) {
    event.preventDefault();
  }
});

window.addEventListener("error", (event) => reportProblem(event.error ?? event.message));
window.addEventListener("unhandledrejection", (event) => reportProblem(event.reason));

const root = document.getElementById("root");
if (root) {
  document.documentElement.dataset.frame = navigator.userAgent.includes("Mac") ? "overlay" : "system";

createRoot(root).render(
    <StrictMode>
      <Crash>
        <App />
      </Crash>
    </StrictMode>,
  );
}
