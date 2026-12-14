import { host } from "#host";
import type { Layout } from "./layout";
import type {
  Command,
  Dashboard,
  DiscoveredRobot,
  Message,
  PairedRobot,
  ReportedField,
  Run,
} from "./types";
import { t } from "./words";

export const listRobots = () => host.ask<PairedRobot[]>("list_robots");

/** Looks at one address, or at the whole network. */
export const discoverRobots = (address?: string) =>
  host.ask<DiscoveredRobot[]>("discover_robots", { address });

export const pairRobot = ({ id, address, name, model }: PairedRobot) =>
  host.ask<PairedRobot>("pair_robot", { robotId: id, address, name, model });

export const renameRobot = (robotId: string, name: string) =>
  host.ask<PairedRobot>("rename_robot", { robotId, name });

export const forgetRobot = (robotId: string) => host.ask<void>("forget_robot", { robotId });

export const connectRobot = (robotId: string) => host.ask<void>("connect_robot", { robotId });

/** Resolves to false when the robot did not react to the command. */
export const controlRobot = (robotId: string, command: Command, regionId?: string) =>
  host.ask<boolean>("control_robot", { robotId, command, regionId: regionId ?? null });

export type SurveyReport = { end: "finished" | "stopped" | "refused" | "needsHelp"; found: number; rooms: number };

/** Sends the robot to one room after another. Resolves when it is done, which can take hours. */
export const recognizeRooms = (robotId: string, rooms: [number, number][][], thorough: boolean) =>
  host.ask<SurveyReport>("recognize_rooms", { robotId, rooms, thorough });

/** Resolves to false when the robot did not report the new value. */
export const changeSetting = (robotId: string, setting: string, value: string) =>
  host.ask<boolean>("change_setting", { robotId, setting, value });

export const getDashboard = (robotId: string) => host.ask<Dashboard>("get_dashboard", { robotId });

export const getRuns = (robotId: string) => host.ask<Run[]>("get_runs", { robotId });

export const getLayout = (robotId: string, mapId: string | null) =>
  host.ask<Layout>("get_layout", { robotId, mapId });

export const saveLayout = (robotId: string, mapId: string | null, layout: Layout) =>
  host.ask<void>("save_layout", { robotId, mapId, layout });

export const getDiagnostics = (robotId: string) =>
  host.ask<ReportedField[]>("get_diagnostics", { robotId });

/** The messages that came after `after`, oldest first. */
export const getTraffic = (robotId: string, after: number) =>
  host.ask<Message[]>("get_traffic", { robotId, after });

/** Leaves a fault of the interface in the session log. */
export function reportProblem(error: unknown) {
  const text = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : errorMessage(error);
  void host.ask("report_problem", { message: text }).catch(() => undefined);
}

/** The stable name of a failure the Rust side reported. */
export function errorCode(error: unknown): string | null {
  return error && typeof error === "object" && "code" in error ? String(error.code) : null;
}

export function errorMessage(error: unknown): string {
  if (typeof error === "string") {
    return t(error);
  }
  if (error && typeof error === "object" && "message" in error) {
    return t(String(error.message));
  }
  return t("Something went wrong");
}
