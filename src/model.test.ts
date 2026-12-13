import { describe, expect, it } from "vitest";
import { isCharging, isLoading, modelBeside, mood, motion, primaryCommand, runsOnMap, statusText, tone, runLabel } from "./model";
import type { Dashboard, Run } from "./types";

function dashboard(change: Partial<Dashboard>): Dashboard {
  return {
    robot: { id: "R", name: null, model: null, address: "10.0.0.2" },
    link: "online",
    phase: "docked",
    batteryPercent: 100,
    softwareVersion: null,
    modelSku: null,
    availableCommands: [],
    notice: null,
    keepsMaps: false,
    position: "unavailable",
    pose: null,
    run: null,
    mapId: null,
    rooms: [],
    supplies: [],
    survey: null,
    settings: [],
    trouble: null,
    ...change,
  };
}

function run(id: string, mapId: string | null): Run {
  return { id, mapId, kind: "clean", startedAt: 0, segments: [[0, 0, 100, 0]] };
}

describe("motion", () => {
  it("looks for a robot that is out of reach", () => {
    expect(motion(dashboard({ link: "retrying" }))).toBe("searching");
  });

  it("tells a charging robot from a full one", () => {
    expect(motion(dashboard({ batteryPercent: 91 }))).toBe("charging");
    expect(motion(dashboard({ phase: "recharging", batteryPercent: 20 }))).toBe("charging");
    expect(motion(dashboard({ batteryPercent: 100 }))).toBe("asleep");
    expect(motion(dashboard({ batteryPercent: null }))).toBe("still");
  });

  it("moves only while the robot drives and can be heard", () => {
    expect(motion(dashboard({ phase: "cleaning" }))).toBe("sweeping");
    expect(motion(dashboard({ phase: "training" }))).toBe("scanning");
    expect(motion(dashboard({ phase: "emptying" }))).toBe("still");
    expect(motion(dashboard({ phase: "cleaning", link: "closed" }))).toBe("still");
    expect(motion(undefined)).toBe("still");
  });
});

describe("isLoading", () => {
  it("ends with the first report or the first failure", () => {
    expect(isLoading(undefined)).toBe(true);
    expect(isLoading(dashboard({ link: "connecting" }))).toBe(true);
    expect(isLoading(dashboard({ phase: "unknown" }))).toBe(true);
    expect(isLoading(dashboard({}))).toBe(false);
    expect(isLoading(dashboard({ link: "closed", phase: "unknown" }))).toBe(false);
  });
});

describe("modelBeside", () => {
  const robot = { id: "R", name: "Dusty", model: "i755840", address: "10.0.0.2" };

  it("prefers what the robot reports over what pairing found", () => {
    expect(modelBeside(robot, undefined)).toBe("Roomba i7");
    expect(modelBeside(robot, dashboard({ modelSku: "j755840" }))).toBe("Roomba j7");
  });

  it("does not repeat a robot that goes by its model", () => {
    expect(modelBeside({ ...robot, name: null }, undefined)).toBeNull();
    expect(modelBeside({ ...robot, model: null }, undefined)).toBeNull();
  });
});

describe("isCharging", () => {
  it("covers a charge in the middle of a run", () => {
    expect(isCharging(dashboard({ phase: "recharging" }))).toBe(true);
    expect(isCharging(dashboard({ phase: "training" }))).toBe(false);
  });
});

describe("statusText", () => {
  it("puts the link before a stale phase", () => {
    expect(statusText(dashboard({ link: "retrying", phase: "cleaning" }))).toBe("Not reachable");
    expect(statusText(undefined)).toBe("Not connected");
  });

  it("tells charging from ready", () => {
    expect(statusText(dashboard({ batteryPercent: 64 }))).toBe("Charging");
    expect(statusText(dashboard({}))).toBe("Ready");
  });

  it("never shows a raw phase name", () => {
    expect(statusText(dashboard({ phase: "somersault" }))).toBe("Busy");
  });
});

describe("primaryCommand", () => {
  it("is the one thing that makes sense now", () => {
    expect(primaryCommand(dashboard({ availableCommands: ["start", "train"] }))).toBe("start");
    expect(primaryCommand(dashboard({ availableCommands: ["pause", "stop"] }))).toBe("pause");
    expect(primaryCommand(dashboard({ availableCommands: ["resume", "stop"] }))).toBe("resume");
    expect(primaryCommand(dashboard({ availableCommands: ["stop"] }))).toBeNull();
  });
});

describe("mood", () => {
  it("warns only when there is something to fix", () => {
    const notice = { level: "warning" as const, title: "Lost", detail: null };
    expect(mood(dashboard({ phase: "cleaning" }))).toBe("busy");
    expect(mood(dashboard({ phase: "cleaning", notice }))).toBe("warning");
    expect(mood(dashboard({ notice: { ...notice, level: "info" } }))).toBe("calm");
    expect(mood(dashboard({ link: "retrying", notice }))).toBe("off");
  });
});

describe("runsOnMap", () => {
  it("leaves out runs from another map", () => {
    const { past } = runsOnMap([run("a", "home"), run("b", "attic"), run("c", null)], null, "home");
    expect(past.map((item) => item.id)).toEqual(["a", "c"]);
  });

  it("joins the stored half of the current run with the live one", () => {
    const { past, current } = runsOnMap([run("a", "home"), run("b", "home")], run("b", "home"), "home");
    expect(past.map((item) => item.id)).toEqual(["a"]);
    expect(current).toHaveLength(2);
  });
});

describe("tone", () => {
  it("gives every kind of status its own mark", () => {
    expect(tone(undefined)).toBe("off");
    expect(tone(dashboard({ link: "retrying" }))).toBe("waiting");
    expect(tone(dashboard({ link: "rejected" }))).toBe("warning");
    expect(tone(dashboard({ link: "closed" }))).toBe("off");
    expect(tone(dashboard({ phase: "cleaning" }))).toBe("working");
    expect(tone(dashboard({ phase: "stuck" }))).toBe("warning");
    expect(tone(dashboard({ batteryPercent: 40 }))).toBe("charging");
    expect(tone(dashboard({ batteryPercent: 100 }))).toBe("ready");
  });
});

describe("the name of a run", () => {
  const now = new Date(2026, 11, 13, 18, 0);
  const at = (day: number) => ({ ...run("a", "home"), startedAt: new Date(2026, 11, day, 9, 5).getTime() / 1000 });

  it("is as short as the day allows", () => {
    expect(runLabel(at(13), true, now)).toBe("Now");
    expect(runLabel(at(13), false, now)).toMatch(/^Today .*9.05/);
    expect(runLabel(at(11), false, now)).toMatch(/11/);
    expect(runLabel(at(11), false, now)).not.toMatch(/Today/);
  });
});
