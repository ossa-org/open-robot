import { modelName } from "./robot/looks";
import type { Command, Dashboard, Level, PairedRobot, Run } from "./types";
import { locale, t } from "./words";

const PHASES: Record<string, string> = {
  idle: "Standing by",
  stopped: "Standing by",
  completed: "Done",
  cleaning: "Cleaning",
  returning: "Going to base",
  paused: "Paused",
  stuck: "Stuck",
  emptying: "Emptying the bin",
  training: "Mapping",
  recharging: "Charging to continue",
};

export type Mood = "off" | "calm" | "busy" | "warning";

export function robotName(robot: PairedRobot): string {
  return robot.name || modelName(robot.model) || "Roomba";
}

const LEVELS: Level[] = ["view", "control", "manage"];

export function may(robot: PairedRobot, level: Level): boolean {
  return LEVELS.indexOf(robot.level ?? "manage") >= LEVELS.indexOf(level);
}

/** The model to show beside the name, unless the name already says it. */
export function modelBeside(robot: PairedRobot, dashboard: Dashboard | undefined): string | null {
  const model = modelName(dashboard?.modelSku ?? robot.model);
  return model === robotName(robot) ? null : model;
}

/** A robot also charges halfway through a run, when the battery did not last. */
export function isCharging(dashboard: Dashboard): boolean {
  return ["docked", "recharging"].includes(dashboard.phase);
}

export function statusText(dashboard: Dashboard | undefined): string {
  switch (dashboard?.link) {
    case "online":
      break;
    case "retrying":
      return t("Not reachable");
    case "rejected":
      return t("Needs pairing");
    case "connecting":
      return t("Connecting…");
    default:
      return t("Not connected");
  }
  if (dashboard.phase === "unknown") {
    return t("Connecting…");
  }
  if (dashboard.phase === "docked") {
    return dashboard.batteryPercent === 100 ? t("Ready") : t("Charging");
  }
  return t(PHASES[dashboard.phase] ?? "Busy");
}

export function mood(dashboard: Dashboard | undefined): Mood {
  if (dashboard?.link !== "online" || dashboard.phase === "unknown") {
    return "off";
  }
  if (dashboard.notice?.level === "warning" || dashboard.phase === "stuck") {
    return "warning";
  }
  return ["cleaning", "training", "returning", "emptying"].includes(dashboard.phase)
    ? "busy"
    : "calm";
}

export type Tone = "ready" | "working" | "charging" | "warning" | "waiting" | "off";

/** Which colour the words of the status have. */
export function tone(dashboard: Dashboard | undefined): Tone {
  if (!dashboard) {
    return "off";
  }
  if (isLoading(dashboard) || dashboard.link === "retrying") {
    return "waiting";
  }
  const look = mood(dashboard);
  if (look === "warning" || dashboard.link === "rejected") {
    return "warning";
  }
  if (look === "busy") {
    return "working";
  }
  return look === "off" ? "off" : motion(dashboard) === "charging" ? "charging" : "ready";
}

export type Motion = "sweeping" | "scanning" | "driving" | "charging" | "asleep" | "searching" | "still";

export function motion(dashboard: Dashboard | undefined): Motion {
  if (dashboard?.link === "retrying") {
    return "searching";
  }
  if (dashboard?.link !== "online") {
    return "still";
  }
  if (dashboard.phase === "cleaning") {
    return "sweeping";
  }
  if (dashboard.phase === "training") {
    return "scanning";
  }
  if (dashboard.phase === "returning") {
    return "driving";
  }
  if (isCharging(dashboard) && dashboard.batteryPercent !== null) {
    return dashboard.batteryPercent < 100 ? "charging" : "asleep";
  }
  return "still";
}

/** The robot has not said anything yet, and nothing has gone wrong either. */
export function isLoading(dashboard: Dashboard | undefined): boolean {
  return (
    !dashboard ||
    dashboard.link === "connecting" ||
    (dashboard.link === "online" && dashboard.phase === "unknown")
  );
}

/** The one command the large button carries. */
export function primaryCommand(dashboard: Dashboard | undefined): Command | null {
  const order: Command[] = ["pause", "resume", "start"];
  return order.find((command) => dashboard?.availableCommands.includes(command)) ?? null;
}

export function ignoredText(command: Command): string {
  const names: Record<Command, string> = {
    start: "The robot didn’t start",
    pause: "The robot didn’t pause",
    resume: "The robot didn’t continue",
    stop: "The robot didn’t stop",
    dock: "The robot didn’t go to its base",
    train: "The robot didn’t start mapping",
  };
  return t(names[command]);
}

/** Runs drawn on another map use another origin, so they cannot share a picture. */
export function runsOnMap(stored: Run[], live: Run | null, mapId: string | null) {
  const belongs = (run: Run) => mapId === null || run.mapId === null || run.mapId === mapId;
  const current = live && belongs(live) ? live : null;
  return {
    past: stored.filter((run) => belongs(run) && run.id !== current?.id),
    current: [...stored.filter((run) => run.id === current?.id), ...(current ? [current] : [])],
  };
}

/** When a run began, as short as it can be told. `startedAt` is in seconds. */
export function runLabel(run: Run, isNow: boolean, today = new Date()): string {
  if (isNow) {
    return t("Now");
  }
  const began = new Date(run.startedAt * 1000);
  const time = began.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
  const isToday = began.toDateString() === today.toDateString();
  return `${isToday ? t("Today") : began.toLocaleDateString(locale(), { day: "numeric", month: "short" })} ${time}`;
}
