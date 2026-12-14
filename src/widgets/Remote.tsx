import { House, Pause, Play, Square } from "lucide-react";
import type { ReactNode } from "react";
import { primaryCommand } from "../model";
import type { Command, Dashboard } from "../types";
import { t } from "../words";

type RemoteProps = { dashboard: Dashboard; pending: Command | null; onCommand: (command: Command) => void };

/** Stop, what makes sense now, and the way to the base. */
export function Remote({ dashboard, pending, onCommand }: RemoteProps) {
  const primary = primaryCommand(dashboard);
  const button = (command: Command, label: string, picture: ReactNode, isMain = false) => (
    <button
      type="button"
      className={isMain ? "control control-main" : "control"}
      aria-label={label}
      aria-busy={pending === command}
      disabled={pending !== null || !dashboard.availableCommands.includes(command)}
      onClick={() => onCommand(command)}
    >
      {picture}
    </button>
  );
  const play = <Play size={20} fill="currentColor" strokeWidth={0} />;
  return (
    <div className="controls">
      {button("stop", t("Stop"), <Square size={16} fill="currentColor" strokeWidth={0} />)}
      {primary === "pause"
        ? button("pause", t("Pause"), <Pause size={20} fill="currentColor" strokeWidth={0} />, true)
        : button(primary ?? "start", t(primary === "resume" ? "Continue" : "Clean"), play, true)}
      {button("dock", t("Send to base"), <House size={19} strokeWidth={1.75} />)}
    </div>
  );
}
