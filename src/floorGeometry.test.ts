import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import {
  boxOf,
  estimateBase,
  extentOf,
  floorBounds,
  floorUnder,
  glide,
  onScreen,
  smoothPath,
  standCamera,
  toScene,
  UNIT_MM,
  wholeFloor,
  zoomAt,
} from "./floorGeometry";
import type { Run } from "./types";

const run: Run = {
  id: "a",
  kind: "clean",
  mapId: null,
  startedAt: 0,
  segments: [
    [0, 0, 4000, 1000],
    [-2000, -3000],
  ],
};
const size = { width: 800, height: 600 };
const inset = { top: 60, bottom: 100, side: 20 };

describe("glide", () => {
  it("turns the short way round", () => {
    const half = glide({ x: 0, y: 0, heading: 3 }, { x: 200, y: 100, heading: -3 }, 0.5);
    expect(half.x).toBe(100);
    expect(half.y).toBe(50);
    expect(half.heading).toBeCloseTo(Math.PI);
  });

  it("does not slide across the home when the robot finds itself elsewhere", () => {
    const there = { x: 5000, y: 0, heading: 1 };
    expect(glide({ x: 0, y: 0, heading: 0 }, there, 0.1)).toEqual(there);
  });
});

describe("floor geometry", () => {
  it("keeps the dock in view even when the robot never came near it", () => {
    const far: Run = { ...run, segments: [[5000, 5000, 6000, 6000]] };
    expect(floorBounds([far], null)).toEqual({ minX: 0, minY: 0, maxX: 6000, maxY: 6000 });
  });

  it("includes the robot itself", () => {
    expect(floorBounds([], { x: -700, y: 900, heading: 0 }).minX).toBe(-700);
  });

  const place = (bounds = floorBounds([run], null), turn = 0, tilt = 0.9) => {
    const camera = standCamera(size, inset, wholeFloor(extentOf(boxOf(bounds), 0), size, inset, { turn, tilt, flat: 0 }));
    return (x: number, y: number) => {
      const [sceneX, sceneZ] = toScene(x, y);
      return onScreen(camera, size, new Vector3(sceneX, 0, sceneZ));
    };
  };

  it.each([
    [0, 0.9],
    [0.8, 0.5],
    [-2, 1.5],
  ])("fits the floor between the toolbar and the controls, turned %s and tilted %s", (turn, tilt) => {
    const at = place(undefined, turn, tilt);
    for (const [x, y] of [
      [4000, 1000],
      [-2000, -3000],
      [4000, -3000],
      [-2000, 1000],
    ]) {
      const [left, top] = at(x, y);
      expect(left).toBeGreaterThan(inset.side);
      expect(left).toBeLessThan(size.width - inset.side);
      expect(top).toBeGreaterThan(inset.top);
      expect(top).toBeLessThan(size.height - inset.bottom);
    }
  });

  it("puts the middle of the floor in the middle of the free space", () => {
    const [left, top] = place()(1000, -1000);
    expect(left).toBeCloseTo(size.width / 2, 3);
    expect(top).toBeCloseTo((inset.top + size.height - inset.bottom) / 2, 3);
  });

  it("draws both sides the same until it is turned", () => {
    const at = place();
    const [left, leftTop] = at(-2000, -3000);
    const [right, rightTop] = at(4000, -3000);
    expect(left - 0).toBeCloseTo(size.width - right, 3);
    expect(leftTop).toBeCloseTo(rightTop, 3);
  });

  it("draws up as up", () => {
    const at = place();
    expect(at(0, 1000)[1]).toBeLessThan(at(0, 0)[1]);
  });

  it("does not zoom into a robot that has barely moved", () => {
    const at = place(floorBounds([], null));
    expect(at(UNIT_MM, 0)[0] - at(-UNIT_MM, 0)[0]).toBeLessThan(70);
  });
});

describe("the base", () => {
  const heading = (segments: number[][]) => {
    const runs = [{ ...run, segments }];
    return estimateBase(runs, floorBounds(runs, null), 0).heading;
  };

  it("opens square to the walls, the way the robot left it or came back", () => {
    expect(heading([[0, 0, -600, 100, -600, 4000]])).toBeCloseTo(Math.PI);
    expect(heading([[3000, 3000, 200, 700, 20, 10]])).toBeCloseTo(Math.PI / 2);
  });

  it("does not stand where the robot drove", () => {
    expect(heading([[0, 0, 300, 400, 3000, 400], [-350, -3000, -350, 3000]])).toBeCloseTo(Math.PI / 2);
  });

  it("faces the floor when no drive touched it", () => {
    expect(heading([[1000, 2000, 1000, 4000]])).toBeCloseTo(Math.PI / 2);
    expect(estimateBase([], floorBounds([], null), 0).heading).toBeCloseTo((3 * Math.PI) / 2);
  });
});

describe("the place of the base", () => {
  const place = (visits: [number, number][], unfinished: string | null = null) => {
    const runs = visits.map(([x, y], at) => ({
      ...run,
      id: `${at}`,
      startedAt: at,
      segments: [[x, y, x + 1500, y, x + 1500, y + 2000, x, y]],
    }));
    const { x, y } = estimateBase(runs, floorBounds(runs, null), 0, unfinished);
    return { x, y };
  };
  const near = (found: { x: number; y: number }, x: number, y: number) =>
    expect(Math.hypot(found.x - x, found.y - y)).toBeLessThan(15);

  it("is where the robot set off from and came back to", () => {
    near(place([[-40, 240], [-40, 240]]), -40, 240);
    near(place([]), 0, 0);
  });

  it("is corrected by later runs and not moved by one that strays", () => {
    near(place([[700, -500], [-40, 240], [-40, 250], [-40, 230]]), -40, 240);
  });

  it("does not take the middle of a run for a return", () => {
    const halfway = [{ ...run, segments: [[0, 0, 1500, 0, 600, 300]] }];
    near(estimateBase(halfway, floorBounds(halfway, null), 0, run.id), 0, 0);
  });
});

describe("the path", () => {
  it("is rounded at a bend and keeps its ends", () => {
    const path = smoothPath([0, 0, 1000, 0, 1000, 1000]);
    expect(path[0]).toEqual([0, 0]);
    expect(path.at(-1)).toEqual([1000, 1000]);
    expect(path).toContainEqual([880, 0]);
    expect(path.every(([x, y]) => x < 1000 || y > 0)).toBe(true);
    expect(smoothPath([5, 6])).toEqual([[5, 6], [5, 6]]);
  });
});

describe("the camera", () => {
  const eye = { turn: 0.5, tilt: 0.8, flat: 0, x: 3, z: -2, distance: 60 };
  const camera = standCamera(size, inset, eye);

  it("finds the floor under the pointer", () => {
    const [left, top] = onScreen(camera, size, new Vector3(7, 0, 4));
    const [x, z] = floorUnder(camera, size, left, top)!;
    expect(x).toBeCloseTo(7, 4);
    expect(z).toBeCloseTo(4, 4);
    expect(floorUnder(standCamera(size, inset, { ...eye, tilt: 0.1 }), size, 400, 0)).toBeNull();
  });

  it("comes closer to the place under the pointer", () => {
    const before = onScreen(camera, size, new Vector3(7, 0, 4));
    const after = onScreen(standCamera(size, inset, zoomAt(eye, [7, 4], 30)), size, new Vector3(7, 0, 4));
    expect(after[0]).toBeCloseTo(before[0], 3);
    expect(after[1]).toBeCloseTo(before[1], 3);
  });
});
