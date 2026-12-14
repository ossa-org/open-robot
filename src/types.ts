/** How much a person may do with a robot. Each level includes the ones before it. */
export type Level = "view" | "control" | "manage";

/** Without a level everything is allowed, as it is on a desktop. */
export type PairedRobot = {
  id: string;
  name: string | null;
  model: string | null;
  address: string;
  level?: Level;
};

export type DiscoveredRobot = PairedRobot & {
  softwareVersion: string | null;
  discoveryMethod: string;
};

export type ReportedField = {
  path: string;
  value: string;
};

/** A message to or from the robot, or a step of the session around them. */
export type Message = {
  seq: number;
  at: number;
  source: "sent" | "received" | "session";
  topic: string;
  payload: string;
};

export type Pose = {
  x: number;
  y: number;
  heading: number;
};

export type Run = {
  id: string;
  kind: "clean" | "mapping";
  mapId: string | null;
  startedAt: number;
  room?: number | null;
  segments: number[][];
};

export type Room = {
  id: string;
  name: string;
};

export type Notice = {
  level: "info" | "warning";
  title: string;
  detail: string | null;
};

/** A switch has the choices "on" and "off". */
export type Setting = {
  id: string;
  value: string;
  choices: string[];
};

export type Link = "closed" | "connecting" | "online" | "retrying" | "rejected";

export type Command = "start" | "pause" | "resume" | "stop" | "dock" | "train";

export type Dashboard = {
  robot: PairedRobot;
  link: Link;
  trouble: "absent" | "refusing" | null;
  phase: string;
  batteryPercent: number | null;
  softwareVersion: string | null;
  modelSku: string | null;
  availableCommands: Command[];
  notice: Notice | null;
  keepsMaps: boolean;
  position: "unavailable" | "lost" | "known";
  pose: Pose | null;
  run: Run | null;
  mapId: string | null;
  rooms: Room[];
  supplies: { id: string; label: string }[];
  settings: Setting[];
  survey: Survey | null;
};

/** How far the robot is with looking for its rooms. `resting` is the time between two of them. */
export type Survey = { number: number; found: number; rooms: number; resting: boolean; refused: boolean; thorough: boolean };
