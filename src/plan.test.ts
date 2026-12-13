import { describe, expect, it } from "vitest";
import { contradicts, keepSurvey, type Survey } from "./plan";
import type { Run } from "./types";

const run = (id: string, startedAt: number, ...segments: number[][]): Run => ({
  id,
  kind: "clean",
  mapId: null,
  startedAt,
  segments,
});
const ROOM = [0, 0, 4000, 0, 4000, 3000, 0, 3000, 0, 300];
const past = [run("old", 1, ROOM)];

function follow(segment: number[], before: Survey | null = null): Survey[] {
  const surveys: Survey[] = [];
  for (let length = 2; length <= segment.length; length += 2) {
    const current = [run("new", 2, segment.slice(0, length))];
    const last = surveys.at(-1) ?? before;
    surveys.push(keepSurvey(last, { past, current, driving: true, now: length * 4000 }));
  }
  return surveys;
}

describe("the plan of the home", () => {
  it("does not move while the robot drives where the floor is known", () => {
    const plans = follow([0, 0, 1000, 60, 2000, 1500, 3900, 2900, 60, 2950]).map(({ plan }) => plan);
    expect(new Set(plans).size).toBe(1);
  });

  it("grows when the robot leaves the known floor, and keeps the other walls", () => {
    const surveys = follow([0, 0, 2000, 0, 2000, 1500, 7000, 1500, 7000, 2900, 4100, 2900]);
    const [first, last] = [surveys[0].plan.home.outlines[0], surveys.at(-1)!.plan.home.outlines[0]];
    const right = (outline: number[][]) => Math.max(...outline.map(([x]) => x));
    const left = (outline: number[][]) => Math.min(...outline.map(([x]) => x));
    expect(right(last)).toBeGreaterThan(right(first) + 2000);
    expect(left(last)).toBeCloseTo(left(first));
  });

  it("is made afresh from every drive once the robot rests", () => {
    const driven = follow([0, 0, 1000, 60, 2000, 1500]).at(-1)!;
    const current = [run("new", 2, [0, 0, 1000, 60, 2000, 1500])];
    const rested = keepSurvey(driven, { past, current, driving: false, now: 0 });
    const again = keepSurvey(null, { past, current, driving: false, now: 0 });
    expect(rested.plan).toEqual(again.plan);
    expect(keepSurvey(rested, { past, current: [...current], driving: false, now: 0 })).toBe(rested);
  });

  it("does not move while the robot looks for its rooms", () => {
    const before = keepSurvey(null, { past, current: [], driving: false, now: 0 });
    const current = [run("new", 2, [0, 0, 2000, 0, 2000, 1500, 7000, 1500, 7000, 2900])];
    const drives = { past: [...past], current, now: 60_000 };
    expect(keepSurvey(before, { ...drives, driving: true, held: true })).toBe(before);
    expect(keepSurvey(before, { ...drives, driving: false, held: true })).toBe(before);
    expect(keepSurvey(before, { ...drives, driving: false }).plan).not.toEqual(before.plan);
  });

  it("is doubted by a drive through a wall, but not by one past its end", () => {
    const home = {
      outlines: [[[0, 0], [4000, 0], [4000, 4000], [0, 4000]] as [number, number][]],
      partitions: [[[2000, 0], [2000, 2000]] as [[number, number], [number, number]]],
    };
    expect(contradicts(home, [run("a", 1, [1500, 1000, 2500, 1000])], 0)).toBe(true);
    expect(contradicts(home, [run("a", 1, [1500, 2100, 2500, 2100])], 0)).toBe(false);
    expect(contradicts(home, [run("a", 1, [1500, 1000, 4400, 3000])], 0)).toBe(true);
    expect(contradicts(home, [run("a", 1, [1500, 1000, 2500, 1000])], 2)).toBe(false);
  });
});
