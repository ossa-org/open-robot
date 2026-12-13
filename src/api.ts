import { invoke } from "@tauri-apps/api/core";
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

export const listRobots = () => invoke<PairedRobot[]>("list_robots");

export const discoverRobots = () => invoke<DiscoveredRobot[]>("discover_robots");

export const pairRobot = ({ id, address, name, model }: PairedRobot) =>
  invoke<PairedRobot>("pair_robot", { robotId: id, address, name, model });

export const renameRobot = (robotId: string, name: string) =>
  invoke<PairedRobot>("rename_robot", { robotId, name });

export const forgetRobot = (robotId: string) => invoke<void>("forget_robot", { robotId });

export const connectRobot = (robotId: string) => invoke<void>("connect_robot", { robotId });

/** Resolves to false when the robot did not react to the command. */
export const controlRobot = (robotId: string, command: Command, regionId?: string) =>
  invoke<boolean>("control_robot", { robotId, command, regionId: regionId ?? null });

export type SurveyReport = { end: "finished" | "stopped" | "refused" | "needsHelp"; found: number; rooms: number };

/** Sends the robot to one room after another. Resolves when it is done, which can take hours. */
export const recognizeRooms = (robotId: string, rooms: [number, number][][], thorough: boolean) =>
  invoke<SurveyReport>("recognize_rooms", { robotId, rooms, thorough });

/** Resolves to false when the robot did not report the new value. */
export const changeSetting = (robotId: string, setting: string, value: string) =>
  invoke<boolean>("change_setting", { robotId, setting, value });

export const getDashboard = (robotId: string) => invoke<Dashboard>("get_dashboard", { robotId });

export const getRuns = (robotId: string) => invoke<Run[]>("get_runs", { robotId });

export const getLayout = (robotId: string, mapId: string | null) =>
  invoke<Layout>("get_layout", { robotId, mapId });

export const saveLayout = (robotId: string, mapId: string | null, layout: Layout) =>
  invoke<void>("save_layout", { robotId, mapId, layout });

export const getDiagnostics = (robotId: string) =>
  invoke<ReportedField[]>("get_diagnostics", { robotId });

/** The messages that came after `after`, oldest first. */
export const getTraffic = (robotId: string, after: number) =>
  invoke<Message[]>("get_traffic", { robotId, after });

export const exportText = (path: string, contents: string) =>
  invoke<void>("export_text", { path, contents });

export const exportRobots = (path: string) => invoke<void>("export_robots", { path });

export const importRobots = (path: string) => invoke<void>("import_robots", { path });

/** Leaves a fault of the interface in the session log. */
export function reportProblem(error: unknown) {
  const text = error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : errorMessage(error);
  void invoke("report_problem", { message: text }).catch(() => undefined);
}

/** The stable name of a failure the Rust side reported. */
export function errorCode(error: unknown): string | null {
  return error && typeof error === "object" && "code" in error ? String(error.code) : null;
}

export function errorMessage(error: unknown): string {
  if (typeof error === "string") {
    return error;
  }
  if (error && typeof error === "object" && "message" in error) {
    return String(error.message);
  }
  return "Something went wrong";
}
