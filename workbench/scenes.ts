import { emit } from "@tauri-apps/api/event";
import type { Layout } from "../src/layout";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { Command, Dashboard, Message, Run } from "../src/types";

const CONNECTS_AFTER_MS = 6000;
const KITCHEN = { id: "A", name: "Dusty", model: "i755840", address: "192.168.1.20" };
const UPSTAIRS = { id: "B", name: "Upstairs", model: "R675020", address: "192.168.1.21" };

type Box = [left: number, bottom: number, right: number, top: number];

const LIVING: Box = [-4200, 500, 140, 3700];
const BEDROOM: Box = [600, 900, 3200, 5100];
const STUDY: Box = [-3800, 4200, -1400, 6300];
const SOFA: Box = [-3500, 1500, -2500, 2900];
const TABLE: Box = [-1500, 2500, -800, 3100];
const BED: Box = [1400, 2900, 2500, 4400];
const DESK: Box = [-3900, 5500, -2900, 6500];

/** One drive back and forth over a room, around its furniture. */
function cover([left, bottom, right, top]: Box, furniture: Box[]): number[] {
  const path: number[] = [];
  for (let y = bottom, lane = 0; y <= top; y += 280, lane += 1) {
    const wobble = Math.sin(lane * 2.3) * 45;
    const spots = [[left + wobble, y], [right + wobble, y]];
    const inTheWay = furniture
      .filter((box) => y > box[1] - 170 && y < box[3] + 170)
      .sort((one, other) => one[0] - other[0]);
    for (const [from, low, to, high] of inTheWay) {
      const beside = y < (low + high) / 2 ? low - 180 : high + 180;
      const around = [[from - 180, y], [from - 180, beside], [to + 180, beside], [to + 180, y]];
      spots.splice(-1, 0, ...around.map(([x, up]) => [Math.min(right, Math.max(left, x)), up]));
    }
    path.push(...(lane % 2 === 0 ? spots : spots.reverse()).flat());
  }
  return path;
}

/** Once round a box, at a distance from its sides. */
function round([left, bottom, right, top]: Box, away: number): number[] {
  const [a, b, c, d] = [left - away, bottom - away, right + away, top + away];
  return [a, b, c, b, c, d, a, d, a, b];
}

/** A small spiral over a spot the robot found dirty. */
function scrub(x: number, y: number): number[] {
  return Array.from({ length: 60 }, (_, step) => {
    const turn = step / 4;
    const reach = 60 + step * 5;
    return [x + Math.cos(turn) * reach, y + Math.sin(turn) * reach];
  }).flat();
}

const WAY_OUT = [0, 0, -900, 0, -900, 600];
const TO_BEDROOM = [-900, 600, -600, 2000, 600, 2000];
const TO_STUDY = [-900, 600, -2000, 2300, -2000, 3600, -2000, 4300];

const past: Run = {
  id: "old",
  kind: "clean",
  mapId: "home",
  startedAt: 1797066000,
  segments: [
    WAY_OUT,
    cover(LIVING, [SOFA, TABLE]),
    round(LIVING, 0),
    round(SOFA, 180),
    round(TABLE, 180),
    scrub(-1150, 1300),
    TO_BEDROOM,
    cover(BEDROOM, [BED]),
    round(BEDROOM, 0).slice(0, 4),
    scrub(1200, 1500),
    [...TO_BEDROOM].reverse().flatMap((_, at, all) => (at % 2 === 0 ? [all[at + 1], all[at]] : [])),
    TO_STUDY,
    cover(STUDY, [DESK]),
    round(STUDY, 0).slice(0, 6),
    TO_STUDY,
    WAY_OUT,
  ],
};

const earlier: Run = { ...past, id: "older", startedAt: 1796893200, segments: past.segments.slice(0, 4) };

const live: Run = {
  id: "now",
  kind: "clean",
  mapId: "home",
  startedAt: 1797152400,
  segments: [WAY_OUT, round(LIVING, 0), cover([-4200, 500, 140, 2460], [SOFA, TABLE])],
};

/** A robot that maps: along the walls of three rooms, round a table, and partly back again. */
function perimeter(): number[] {
  const corners = [
    [0, 0], [-450, 60], [-450, 2600], [-3800, 2600], [-3800, 6200], [-700, 6200], [-700, 4700], [400, 4650],
    [400, 7000], [4300, 7000], [4300, 3900], [1500, 3900], [1500, 2500], [3900, 2500], [3900, -500],
    [900, -500], [900, 1200], [-300, 1300], [-300, 2500], [1400, 2600], [1400, 4400], [2600, 5000],
    [3100, 5600], [2500, 6100], [2000, 5500], [2600, 5000], [1400, 4500], [1400, 2600], [-300, 2600],
    [-300, 1300], [900, 1200],
  ];
  const points: number[] = [];
  corners.slice(1).forEach(([x, y], at) => {
    const [fromX, fromY] = corners[at];
    const steps = Math.ceil(Math.hypot(x - fromX, y - fromY) / 190);
    for (let step = 0; step < steps; step += 1) {
      const wobble = Math.sin(points.length * 1.3) * 35;
      points.push(fromX + ((x - fromX) * step) / steps + wobble, fromY + ((y - fromY) * step) / steps + wobble);
    }
  });
  return points;
}

const PERIMETER = perimeter();

function exploring(steps: number): Partial<Dashboard> {
  const path = PERIMETER.slice(0, steps * 2);
  const [fromX, fromY, x, y] = path.slice(-4);
  return {
    phase: "training",
    availableCommands: ["pause", "stop", "dock"],
    mapId: "new",
    pose: { x, y, heading: Math.atan2(y - fromY, x - fromX) },
    run: { id: "explore", kind: "mapping", mapId: "new", startedAt: 3, segments: [path] },
  };
}

const docked: Dashboard = {
  robot: KITCHEN,
  link: "online",
  phase: "docked",
  batteryPercent: 100,
  softwareVersion: "lewis+22.52.10+2023",
  modelSku: "i755840",
  availableCommands: ["start", "train"],
  notice: null,
  keepsMaps: true,
  position: "known",
  pose: { x: 0, y: 0, heading: 0 },
  run: null,
  mapId: "home",
  rooms: [
    { id: "5", name: "Kitchen" },
    { id: "7", name: "Living room" },
    { id: "8", name: "Bedroom" },
    { id: "9", name: "Bathroom" },
  ],
  supplies: [{ id: "bag", label: "ok" }],
  trouble: null,
  survey: null,
  settings: [
    { id: "language", value: "en-GB_1", choices: ["de-DE_1", "en-GB_1", "en-US_1", "pl-PL_1", "pl-PL_2"] },
    { id: "passes", value: "auto", choices: ["auto", "one", "two"] },
    { id: "finishFullBin", value: "on", choices: ["on", "off"] },
    { id: "ecoCharge", value: "off", choices: ["on", "off"] },
  ],
};

const REPORTED = Object.entries({
  "audio.volume": "100",
  batAuthEnable: "null",
  "batInfo.cCount": "123",
  "batInfo.mData": "303030333034303200000000000000000000000000",
  "batInfo.mName": "PanasonicEnergy",
  batPct: "100",
  "bbmssn.nMssn": "412",
  "bbmssn.nMssnC": "61",
  "bbmssn.nMssnF": "14",
  "bbmssn.nMssnOk": "337",
  "bbrun.hr": "386",
  "bbrun.nStuck": "58",
  "bbrun.sqft": "1120",
  "bin.full": "false",
  "cleanMissionStatus.phase": "charge",
  "dock.state": "301",
  navSwVer: "01.12.01#1",
  "netinfo.addr": "192.168.1.20",
  "pmaps[0].made-up-map": "260101T101010",
  "signal.rssi": "-48",
  somethingNew: "",
  softwareVer: "made+22.52.10",
}).map(([path, value]) => ({ path, value }));

const SCENES: Record<string, Partial<Dashboard>> = {
  docked: {},
  cleaning: {
    phase: "cleaning",
    batteryPercent: 72,
    availableCommands: ["pause", "stop", "dock"],
    run: live,
    pose: { x: -300, y: 2460, heading: 0 },
  },
  exploring: exploring(230),
  lost: {
    phase: "training",
    batteryPercent: 58,
    availableCommands: ["pause", "stop", "dock"],
    position: "lost",
    pose: null,
    mapId: "new",
    notice: {
      level: "warning",
      title: "The robot can’t tell where it is",
      detail: "Turn on the lights, then wipe the camera on top and the sensors underneath.",
    },
  },
  connecting: { link: "connecting", phase: "unknown", availableCommands: [], mapId: "new", pose: null },
  retrying: {
    link: "retrying",
    trouble: "absent",
    phase: "unknown",
    availableCommands: [],
    mapId: "new",
    notice: {
      level: "info",
      title: "The robot doesn’t answer",
      detail: "Check that it has power and uses the same Wi‑Fi as this computer.",
    },
  },
  restarting: {
    link: "retrying",
    trouble: "refusing",
    phase: "unknown",
    availableCommands: [],
    mapId: "new",
    notice: {
      level: "info",
      title: "The robot is on Wi‑Fi, but won’t connect",
      detail:
        "It takes one connection at a time, so close the iRobot app. After a restart it needs a few minutes.",
    },
  },
  rejected: { link: "rejected", phase: "unknown", availableCommands: [], mapId: "new" },
  charging: { batteryPercent: 64, mapId: "new", pose: null, position: "unavailable" },
  asleep: { mapId: "new", pose: null, position: "unavailable" },
  mapping: {
    phase: "training",
    availableCommands: ["pause", "stop", "dock"],
    mapId: "new",
    pose: null,
    position: "lost",
  },
  sweeping: {
    phase: "cleaning",
    availableCommands: ["pause", "stop", "dock"],
    mapId: "new",
    pose: null,
    position: "unavailable",
  },
  simple: { keepsMaps: false, mapId: null, pose: null, position: "unavailable", rooms: [] },
};

/** Every state the workbench can show. */
export const SCENE_NAMES = [...Object.keys(SCENES), "ignoring", "empty"];

const AFTER: Partial<Record<Command, Partial<Dashboard>>> = {
  start: { phase: "cleaning", availableCommands: ["pause", "stop", "dock"], run: live },
  resume: { phase: "cleaning", availableCommands: ["pause", "stop", "dock"] },
  pause: { phase: "paused", availableCommands: ["resume", "stop", "dock"] },
  stop: { phase: "stopped", availableCommands: ["start", "dock"], run: null },
  dock: { phase: "returning", availableCommands: ["pause", "stop"] },
  train: { phase: "training", availableCommands: ["pause", "stop", "dock"] },
};

const STARTED = Date.now();
const SAID: [Message["source"], string, unknown][] = [
  ["sent", "req", { reqId: "0000002a", reqType: "current", conType: "local" }],
  ["received", "data", { reqId: "0000002a", data: [{ pmap_id: "home", pmapv_id: "v1", coords: [{ type: "current", xyt: [-1.42, 0.86, 1.57] }] }] }],
  ["received", "$aws/things/MADEUP/shadow/update", { state: { reported: { signal: { rssi: -54, snr: 38 } } } }],
  ["sent", "cmd", { command: "start", time: 1797170000, initiator: "localApp" }],
  ["session", "accepted", { command: "start", ms: 412 }],
  ["received", "$aws/things/MADEUP/shadow/update", { state: { reported: { cleanMissionStatus: { cycle: "clean", phase: "run", error: 0, notReady: 0 }, batPct: 98 } } }],
  ["sent", "delta", { state: { noAutoPasses: true, twoPass: true } }],
  ["session", "ignored", { command: "passes" }],
];

/** A conversation that never ends: some of it is past, then two messages come every second. */
function chatter(after: number): Message[] {
  const now = 400 + Math.floor((Date.now() - STARTED) / 500);
  return Array.from({ length: Math.max(0, now - after) }, (_, index) => {
    const seq = after + index + 1;
    const [source, topic, body] =
      seq === 1 ? (["session", "connected", { address: "192.168.1.20" }] as const) : SAID[seq % SAID.length];
    return { seq, at: STARTED + (seq - 400) * 500, source, topic, payload: JSON.stringify(body) };
  });
}

/** Stands in for the Rust side with robots that follow commands. */
export function playScene(scene: string) {
  const dashboards: Record<string, Dashboard> = {
    A: { ...docked, ...SCENES[scene] },
    B: { ...docked, robot: UPSTAIRS, batteryPercent: 64 },
  };
  if (scene === "connecting") {
    window.setTimeout(() => {
      dashboards.A = { ...dashboards.A, ...SCENES.mapping, link: "online" };
      void emit("robot-changed", "A");
    }, CONNECTS_AFTER_MS);
  }
  if (scene === "exploring") {
    let steps = 230;
    window.setInterval(() => {
      steps += 1;
      dashboards.A = { ...dashboards.A, ...exploring(steps) };
      void emit("robot-changed", "A");
    }, 1000);
  }
  let robots = scene === "empty" ? [] : [KITCHEN, UPSTAIRS];

  let layout: Layout = {
    names: [{ place: [-1_956, 2_147], name: "Living room" }],
    labels: [],
    dividers: [],
    walls: [],
    gone: [],
    numbers: [],
    joins: [],
  };

  /** Finds a room every few seconds, until it is stopped by a command. */
  function search(robotId: string, rooms: [number, number][][], thorough: boolean, done: (report: unknown) => void) {
    let found = 0;
    const show = (resting: boolean) => {
      const survey = { number: found + (resting ? 0 : 1), found, rooms: rooms.length, resting, refused: false, thorough };
      const phase = resting ? "returning" : "cleaning";
      dashboards[robotId] = { ...dashboards[robotId], phase, survey, availableCommands: ["pause", "stop", "dock"] };
      void emit("robot-changed", robotId);
    };
    show(false);
    const timer = window.setInterval(() => {
      const { survey } = dashboards[robotId];
      if (!survey || found === rooms.length) {
        window.clearInterval(timer);
        dashboards[robotId] = { ...docked, ...SCENES[scene], survey: null };
        done({ end: survey ? "finished" : "stopped", found, rooms: rooms.length });
        return;
      }
      if (survey.resting) {
        show(false);
        return;
      }
      const cells = rooms[found];
      found += 1;
      layout = { ...layout, numbers: [...layout.numbers, { place: cells[Math.floor(cells.length / 2)], number: found * 2 - 1 }] };
      show(true);
    }, 1500);
  }

  mockWindows("main");
  mockIPC(
    (called, sent) => {
      const { request } = (sent ?? {}) as { request?: { command: string; input?: object } };
      const [command, payload] = request ? [request.command, request.input] : [called, sent];
      const args = (payload ?? {}) as { robotId: string; command: Command; name: string; thorough?: boolean };
      switch (command) {
        case "list_robots":
          return robots;
        case "discover_robots":
          return [{ ...UPSTAIRS, id: "C", name: "Braava", model: "m611220", discoveryMethod: "broadcast" }];
        case "get_dashboard":
          return dashboards[args.robotId];
        case "get_runs":
          return args.robotId === "A" && scene !== "simple" ? [past, earlier] : [];
        case "get_layout":
          return layout;
        case "save_layout":
          layout = (payload as unknown as { layout: Layout }).layout;
          return null;
        case "get_traffic":
          return chatter((payload as unknown as { after: number }).after);
        case "get_diagnostics":
          return REPORTED;
        case "recognize_rooms":
          return new Promise((done) => search(args.robotId, (payload as unknown as { rooms: [number, number][][] }).rooms, args.thorough === true, done));
        case "control_robot":
          if (scene === "ignoring") {
            return false;
          }
          dashboards[args.robotId] = { ...dashboards[args.robotId], ...AFTER[args.command], survey: null };
          return true;
        case "change_setting": {
          const { setting, value } = payload as unknown as { setting: string; value: string };
          if (setting === "ecoCharge") {
            return new Promise((answer) => window.setTimeout(() => answer(false), 1500));
          }
          const current = dashboards[args.robotId];
          dashboards[args.robotId] = {
            ...current,
            settings: current.settings.map((item) => (item.id === setting ? { ...item, value } : item)),
          };
          void emit("robot-changed", args.robotId);
          return true;
        }
        case "rename_robot":
          robots = robots.map((robot) =>
            robot.id === args.robotId ? { ...robot, name: args.name } : robot,
          );
          return null;
        case "pair_robot":
          return new Promise(() => undefined);
        case "plugin:menu|new":
          return [1, "menu"];
        default:
          return null;
      }
    },
    { shouldMockEvents: true },
  );
}
