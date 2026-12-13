import { describe, expect, it } from "vitest";
import { BEHIND_MS, drivenBy, poseAt, report, type Trail } from "./trail";

const at = (x: number) => ({ x, y: 0, heading: 0 });
const heard = (...times: [number, number][]) =>
  times.reduce<Trail>((trail, [time, x]) => report(trail, at(x), time), []);

describe("the trail", () => {
  it("moves at an even pace although reports come early and late", () => {
    const trail = heard([0, 0], [1000, 200], [1900, 380], [3100, 620]);
    for (const time of [500, 1000, 1450, 2500]) {
      expect(poseAt(trail, time)?.x).toBeCloseTo(time / 5);
    }
  });

  it("is not disturbed by the same place reported again", () => {
    const trail = heard([0, 0], [1000, 200]);
    expect(report(trail, at(200), 1400)).toBe(trail);
  });

  it("sets off from where it rested instead of jumping", () => {
    const trail = heard([0, 0], [60_000, 200]);
    expect(poseAt(trail, 59_000)?.x).toBe(0);
    expect(poseAt(trail, 59_500)?.x).toBe(100);
  });

  it("shows the first report at once and waits after the last", () => {
    const trail = heard([5000, 70]);
    expect(poseAt(trail, 5000 - BEHIND_MS)?.x).toBe(70);
    expect(poseAt(trail, 99_000)?.x).toBe(70);
    expect(report(trail, null, 6000)).toEqual([]);
  });

  it("draws the drive no further than the robot has come", () => {
    const trail = heard([0, 0], [1000, 200], [2000, 400]);
    const lane = [[-200, 0], [0, 0], [200, 0], [400, 0]];
    expect(drivenBy(lane, trail, 1500)).toEqual(lane.slice(0, 3));
    expect(drivenBy(lane, trail, 2000)).toBe(lane);
  });
});
