import { Component, type ReactNode } from "react";
import { reportProblem } from "./api";
import { t } from "./words";

/** Replaces a broken screen with a way back. */
export class Crash extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    reportProblem(error);
  }

  render() {
    if (!this.state.failed) {
      return this.props.children;
    }
    return (
      <main className="content">
        <section className="welcome" data-tauri-drag-region>
          <p>{t("Something in this window broke.")}</p>
          <button
            type="button"
            className="push push-main"
            onClick={() => window.location.reload()}
          >
            {t("Reload")}
          </button>
        </section>
      </main>
    );
  }
}
