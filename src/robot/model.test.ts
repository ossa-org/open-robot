import { Box3, Vector3, type Mesh } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakePen } from "../testing/pen";
import { NO_LAYOUT } from "../layout";
import type { Home } from "../outline";
import { divideRooms } from "../rooms";
import { buildRobot } from "./build";
import { buildDock } from "./dock";
import { buildFloor, disposeFloor, lightFloor, paintFloor } from "./floor";
import { buildGhost, frontOf, lightGhost } from "./ghost";
import { breath, buildGround, layGround } from "./ground";
import { LOOK_IDS, lookOf } from "./looks";

let pen: ReturnType<typeof fakePen>;

beforeEach(() => {
  pen = fakePen();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(pen.context as never);
});

afterEach(() => vi.restoreAllMocks());

const sizeOf = (group: Parameters<Box3["setFromObject"]>[0]) => new Box3().setFromObject(group).getSize(new Vector3());

describe("a robot", () => {
  it.each(["i755840", "j755840", "s955840", "e515840", "r980020", "980", "c755840", "m611220", "combo", null])("of the model %s is whole", (sku) => {
    const { group, light } = buildRobot(lookOf(sku));
    const { x, y, z } = sizeOf(group);
    for (const side of [x, y, z]) {
      expect(Number.isFinite(side)).toBe(true);
      expect(side).toBeGreaterThan(0.3);
    }
    group.traverse((part) => {
      const { geometry } = part as Mesh;
      if (geometry) {
        expect(geometry.getAttribute("position").array.some(Number.isNaN)).toBe(false);
      }
    });
    expect(light.toneMapped).toBe(false);
  });

  it("has a look for every name", () => {
    expect(LOOK_IDS.length).toBeGreaterThan(5);
  });
});

it("builds a base that is higher when it empties the robot", () => {
  expect(sizeOf(buildDock("tower").group).y).toBeGreaterThan(sizeOf(buildDock("low").group).y);
});

it("breathes between dark and light", () => {
  expect(breath(0)).toBeCloseTo(0);
  expect(breath(2.5)).toBeCloseTo(1);
});

it("lights the dots under a robot by what it does", () => {
  const ground = buildGround();
  const calm = { travelled: 0, clock: 1, strength: 0, swept: 0, scan: 0, charging: 0, asleep: 0 };
  layGround(ground, { ...calm, travelled: 2, strength: 1, charging: 1 }, true);
  const lit = JSON.stringify(Object.entries(ground.material.uniforms).map(([name, { value }]) => [name, value]));
  layGround(ground, calm, false);
  expect(JSON.stringify(Object.entries(ground.material.uniforms).map(([name, { value }]) => [name, value]))).not.toBe(lit);
});

it("uncovers a robot from the ground up while it connects", () => {
  expect(frontOf({ shown: 1, clock: 0 })).toBeGreaterThan(frontOf({ shown: 0, clock: 0 }));
  const ghost = buildGhost();
  lightGhost(ghost, { shown: 0.5, clock: 2 }, true);
  expect(Object.values(ghost.uniforms).every(({ value }) => value !== undefined)).toBe(true);
});

describe("the floor", () => {
  const home: Home = { outlines: [[[0, 0], [6_000, 0], [6_000, 4_000], [0, 4_000]]], partitions: [[[3_000, 0], [3_000, 1_500]]] } as unknown as Home;
  const run = { id: "r", kind: "clean" as const, mapId: null, startedAt: 1, segments: [[300, 300, 2_500, 300, 2_500, 2_500, 5_500, 2_500, 5_500, 300]] };
  const plan = {
    counted: [run],
    home: divideRooms(home, 0, { runs: [run], ...NO_LAYOUT }).home,
    thresholds: [[[3_000, 1_500], [3_000, 2_400]]] as never,
    obstacles: [[[500, 500], [900, 500], [900, 900], [500, 900]]] as never,
    bounds: { minX: 0, minY: 0, maxX: 6_000, maxY: 4_000 },
    walls: true,
    driving: false,
  };

  it("stands its walls up, and lays them down when they are not wanted", () => {
    const floor = buildFloor();
    paintFloor(floor, plan);
    const high = new Box3().setFromObject(floor.walls).getSize(new Vector3());
    expect(high.y).toBeGreaterThan(0);
    expect(high.x).toBeGreaterThan(high.y);
    expect(floor.plan).toBe(plan);
    paintFloor(floor, { ...plan, walls: false });
    expect(floor.walls.visible && floor.walls.geometry.getAttribute("position")?.count > 0 && floor.rings.length > 0).toBe(false);
    disposeFloor(floor);
  });

  it("shows the drive since the last painting and where the robot is", () => {
    const floor = buildFloor();
    paintFloor(floor, { ...plan, driving: true });
    const light = { dark: true, heat: ["#111", "#222", "#333", "#444"], heated: true, robot: { x: 100, y: 100, heading: 0 }, lane: [[0, 0], [100, 0], [200, 50]] };
    lightFloor(floor, light);
    const lit = JSON.stringify(Object.entries(floor.ground.material.uniforms).map(([name, { value }]) => (value?.isTexture ? name : [name, value])));
    lightFloor(floor, { ...light, robot: null, lane: [], heated: false, dark: false });
    expect(JSON.stringify(Object.entries(floor.ground.material.uniforms).map(([name, { value }]) => (value?.isTexture ? name : [name, value])))).not.toBe(lit);
    disposeFloor(floor);
  });
});
