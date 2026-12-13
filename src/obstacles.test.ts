import { expect, it } from "vitest";
import { drivenThrough, obstaclesOf } from "./obstacles";
import type { Home } from "./outline";
import type { Run } from "./types";

type Box = [left: number, low: number, right: number, high: number];

const HOME: Home = { outlines: [[[0, 0], [6_000, 0], [6_000, 4_000], [0, 4_000]]], partitions: [] };
const TABLE: Box = [2_000, 1_500, 3_000, 2_300];
const MOVED: Box = [4_000, 1_500, 5_000, 2_300];

/** Lanes over the whole room that go around one thing in it. */
function clean(id: number, thing: Box | null, kind: Run["kind"] = "clean"): Run {
  const path: number[] = [];
  for (let lane = 0; lane * 250 + 200 <= 3_800; lane += 1) {
    const y = lane * 250 + 200;
    const spots: [number, number][] = [[200, y]];
    if (thing && y > thing[1] - 170 && y < thing[3] + 170) {
      const around = y < (thing[1] + thing[3]) / 2 ? thing[1] - 180 : thing[3] + 180;
      spots.push([thing[0] - 180, y], [thing[0] - 180, around], [thing[2] + 180, around], [thing[2] + 180, y]);
    }
    spots.push([5_800, y]);
    path.push(...(lane % 2 === 0 ? spots : spots.reverse()).flat());
  }
  return { id: `${id}`, kind, mapId: null, startedAt: id, segments: [path] };
}

const middles = (runs: Run[], home = HOME) =>
  obstaclesOf(home, runs, 0).map((corners) =>
    [0, 1].map((axis) => Math.round(corners.reduce((sum, corner) => sum + corner[axis], 0) / corners.length / 100) / 10),
  );

it("finds what the robot drove around, about as big as it is", () => {
  const [table, ...others] = obstaclesOf(HOME, [clean(1, TABLE)], 0);
  expect(others).toEqual([]);
  const [width, height] = [table[2][0] - table[0][0], table[2][1] - table[0][1]];
  expect(Math.abs(width - 1_000)).toBeLessThan(120);
  expect(Math.abs(height - 800)).toBeLessThan(120);
});

it("goes by the last drive when a thing was moved, brought in or taken away", () => {
  expect(middles([clean(1, TABLE), clean(2, MOVED)])).toEqual([[4.5, 1.9]]);
  expect(middles([clean(1, null), clean(2, TABLE)])).toEqual([[2.5, 1.9]]);
  expect(middles([clean(2, null), clean(1, TABLE)])).toEqual([]);
});

it("keeps a thing that a later drive did not come near", () => {
  const short: Run = { ...clean(2, null), segments: [[200, 200, 5_800, 200]] };
  expect(middles([clean(1, TABLE), short])).toEqual([[2.5, 1.9]]);
});

it("takes no wall and no gap in what the robot told for a thing", () => {
  expect(middles([clean(1, TABLE)], { ...HOME, partitions: [[[2_500, 0], [2_500, 2_000]]] })).toEqual([]);
  const whole = clean(1, null).segments[0];
  const lost = [whole.slice(0, 24), [5_800, 1_700, ...whole.slice(28)]];
  expect(middles([{ ...clean(1, null), segments: lost }])).toEqual([]);
  expect(middles([clean(1, TABLE, "mapping")])).toEqual([]);
});

it("notices right away that the robot drives through where a thing was", () => {
  const known = obstaclesOf(HOME, [clean(1, TABLE)], 0);
  const drive = (...path: number[]): Run[] => [{ ...clean(2, null), segments: [path] }];
  expect(drivenThrough(known, drive(1_000, 1_850, 4_000, 1_850))).toEqual([0]);
  expect(drivenThrough(known, drive(1_000, 1_300, 4_000, 1_300))).toEqual([]);
});
