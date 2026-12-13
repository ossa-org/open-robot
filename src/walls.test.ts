import { describe, expect, it } from "vitest";
import { NO_LAYOUT, type Layout } from "./layout";
import type { Home } from "./outline";
import type { Threshold } from "./rooms";
import { changeWall, gripAt, homeWith, isOnWall, slide, snap } from "./walls";

const inner: Threshold = [[3_000, 0], [3_000, 4_000]];
const home: Home = {
  outlines: [[[0, 0], [8_000, 0], [8_000, 4_000], [0, 4_000]]],
  partitions: [inner],
};
const aim = { reach: 100, angle: 0, from: null, without: null };

describe("walls a person changes", () => {
  it("are added to the ones that were estimated", () => {
    const drawn: Threshold = [[5_000, 0], [5_000, 4_000]];
    expect(homeWith(home, changeWall(NO_LAYOUT, null, drawn)).partitions).toEqual([inner, drawn]);
  });

  it("leave the home as it is when there are none", () => {
    expect(homeWith(home, NO_LAYOUT)).toBe(home);
  });

  it("stay away after the robot finds them again a little further on", () => {
    const layout = changeWall(NO_LAYOUT, inner, null);
    const again: Home = { ...home, partitions: [[[3_120, 200], [3_120, 3_900]]] };
    expect(homeWith(again, layout).partitions).toEqual([]);
  });

  it("stand where they were moved to", () => {
    const moved = slide(inner, [3_000, 2_000], [3_600, 2_900]);
    expect(moved).toEqual([[3_600, 0], [3_600, 4_000]]);
    const layout = changeWall(NO_LAYOUT, inner, moved);
    expect(homeWith(home, layout).partitions).toEqual([moved]);
    const further: Layout = changeWall(layout, layout.walls[0], inner);
    expect(further.walls).toEqual([inner]);
    expect(further.gone).toHaveLength(1);
  });

  it("do not push out a wall that only crosses them", () => {
    const across: Threshold = [[0, 2_000], [8_000, 2_000]];
    expect(homeWith(home, changeWall(NO_LAYOUT, null, across)).partitions).toHaveLength(2);
  });
});

describe("the pointer", () => {
  it("takes an end before the wall itself", () => {
    expect(gripAt(home, [3_040, 3_950], 100)).toEqual({ wall: inner, end: 1 });
    expect(gripAt(home, [3_040, 2_000], 100)).toEqual({ wall: inner, end: null });
    expect(gripAt(home, [4_000, 2_000], 100)).toBeNull();
  });

  it("is pulled to a corner, then to a wall", () => {
    expect(snap(home, { ...aim, place: [7_950, 60] })).toEqual([8_000, 0]);
    expect(snap(home, { ...aim, place: [5_000, 60] })).toEqual([5_000, 0]);
    expect(snap(home, { ...aim, place: [5_000, 2_000] })).toEqual([5_000, 2_000]);
  });

  it("draws straight and ends on the wall ahead", () => {
    const [x, y] = snap(home, { ...aim, from: [5_000, 0], place: [5_200, 3_950] });
    expect(x).toBeCloseTo(5_000);
    expect(y).toBeCloseTo(4_000);
    expect(isOnWall(home, [x, y])).toBe(true);
    expect(snap(home, { ...aim, from: [5_000, 0], place: [7_000, 2_000] })).toEqual([7_000, 2_000]);
  });
});
