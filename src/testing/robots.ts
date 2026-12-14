import type { Dashboard, PairedRobot } from "../types";

export const DUSTY: PairedRobot = { id: "A1", name: "Dusty", model: "i755840", address: "192.168.1.20" };
export const UPSTAIRS: PairedRobot = { id: "B2", name: "Upstairs", model: "r980020", address: "192.168.1.21" };

/** A robot that waits on its base, unless a test says otherwise. */
export const dashboard = (differences: Partial<Dashboard> = {}): Dashboard => ({
  robot: DUSTY,
  link: "online",
  trouble: null,
  phase: "docked",
  batteryPercent: 100,
  softwareVersion: "lewis+22.52.10+9",
  modelSku: "i755840",
  availableCommands: ["start", "train"],
  notice: null,
  keepsMaps: true,
  position: "known",
  pose: null,
  run: null,
  mapId: null,
  rooms: [],
  supplies: [],
  settings: [],
  survey: null,
  ...differences,
});
