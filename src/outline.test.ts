import { describe, expect, it } from "vitest";
import { area, estimateHome, wallDirection } from "./outline";
import type { Run } from "./types";

const estimateOutlines = (...given: Parameters<typeof estimateHome>) => estimateHome(...given).outlines;

const mapping = (...segments: number[][]): Run => ({ id: "a", kind: "mapping", mapId: null, startedAt: 0, segments });

/** Along the walls of a room of 4 by 3 metres, turned by `angle`. */
const room = (angle: number) =>
  [[0, 0], [4000, 0], [4000, 3000], [0, 3000], [0, 300]].flatMap(([x, y]) => [
    x * Math.cos(angle) - y * Math.sin(angle),
    x * Math.sin(angle) + y * Math.cos(angle),
  ]);

describe("the estimated outline", () => {
  it.each([0, 0.4])("is the room the robot drove around, turned by %s", (angle) => {
    const outlines = estimateOutlines([mapping(room(angle))]);
    expect(outlines).toHaveLength(1);
    expect(outlines[0]).toHaveLength(4);
    expect(area(outlines[0]) / 1e6).toBeGreaterThan(4.1 * 3.1);
    expect(area(outlines[0]) / 1e6).toBeLessThan(4.6 * 3.6);
  });

  it("joins two rooms the robot drove between", () => {
    const second = [4000, 1500, 6000, 1500, 6000, 0, 9000, 0, 9000, 3000, 6000, 3000, 6000, 1500];
    expect(estimateOutlines([mapping(room(0), second)])).toHaveLength(1);
  });

  it("is square although the drive wobbled and cut a corner", () => {
    const wobbly = [0, 0, 2000, 120, 3600, 0, 4000, 400, 3900, 1500, 4050, 3000, 2000, 2900, 0, 3000, 0, 300];
    expect(estimateOutlines([mapping(wobbly)])[0]).toHaveLength(4);
  });

  it("puts the wall behind the base and not through it", () => {
    const along = [0, 1500, 0, 3000, 4000, 3000, 4000, 0, 0, 0, 0, 1400];
    const [outline] = estimateOutlines([mapping(along.map((value, at) => (at % 2 ? value - 1500 : value)))], { x: 0, y: 0, heading: 0 });
    expect(Math.min(...outline.map(([x]) => x))).toBeCloseTo(-400);
  });

  it("knows the direction of the walls", () => {
    expect(wallDirection([mapping(room(0.4))])).toBeCloseTo(0.4);
  });

  it("waits until the robot has driven far enough to tell", () => {
    expect(estimateOutlines([mapping([0, 0, 2000, 0])])).toEqual([]);
    expect(estimateOutlines([])).toEqual([]);
  });
});
