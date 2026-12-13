import { describe, expect, it } from "vitest";
import { divideRooms } from "./rooms";
import type { Run } from "./types";

const HOME = { outlines: [[[0, 0], [8_000, 0], [8_000, 4_000], [0, 4_000]] as [number, number][]], partitions: [] };

function clean(room: number, left: number, right: number, lanes = 12): Run {
  const path = [300, 1_000, left + 250, 1_000];
  for (let lane = 0; lane < lanes; lane += 1) {
    const y = 300 + lane * 300;
    const ends = lane % 2 === 0 ? [left + 250, right - 250] : [right - 250, left + 250];
    path.push(ends[0], y, (ends[0] + ends[1]) / 2, y, ends[1], y);
  }
  path.push(left + 250, 1_000, 300, 1_000);
  return { id: `${room}`, kind: "clean", mapId: null, startedAt: room, room, segments: [path] };
}

const runs = [clean(5, 0, 5_000), clean(7, 5_000, 8_000)];

describe("drives to single rooms", () => {
  it("show where a room ends, with a wall and the door the robot used", () => {
    const { rooms, thresholds, home } = divideRooms(HOME, 0, { runs });
    expect(rooms.map(({ area }) => Math.round(area / 1e6))).toEqual([20, 12]);
    expect(rooms[0].next).toEqual([1]);
    expect(thresholds).toHaveLength(1);
    const [[x, low], [, high]] = thresholds[0];
    expect(Math.abs(x - 5_000)).toBeLessThan(150);
    expect(low).toBeLessThan(1_000);
    expect(high).toBeGreaterThan(1_000);
    expect(home.partitions.length).toBeGreaterThan(0);
  });

  it("replace a wall that stands inside a room, unless a person drew it", () => {
    const wall: [[number, number], [number, number]] = [[2_000, 0], [2_000, 2_500]];
    const home = { ...HOME, partitions: [wall] };
    const has = (hints: object) =>
      divideRooms(home, 0, { runs, ...hints }).home.partitions.some(([from]) => Math.abs(from[0] - 2_000) < 100);
    expect(has({})).toBe(false);
    expect(has({ walls: [wall] })).toBe(true);
  });

  it("do not bring back a wall a person took away", () => {
    const gone: [[number, number], [number, number]][] = [[[5_000, 0], [5_000, 4_000]]];
    const { rooms, home } = divideRooms(HOME, 0, { runs, gone });
    expect(rooms).toHaveLength(2);
    expect(home.partitions).toEqual([]);
  });

  it("leave the rooms alone after hardly any work", () => {
    expect(divideRooms(HOME, 0, { runs: [clean(7, 5_000, 8_000, 1)] }).rooms).toHaveLength(1);
  });

  it("wait until every room the robot knows was cleaned", () => {
    const numbers = [{ number: 5 }, { number: 7 }];
    expect(divideRooms(HOME, 0, { runs: runs.slice(0, 1), numbers }).rooms).toHaveLength(1);
    expect(divideRooms(HOME, 0, { runs, numbers }).rooms).toHaveLength(2);
  });

  it("put rooms together that a person joined", () => {
    const joins: [[number, number], [number, number]][] = [[[1_000, 2_000], [7_000, 2_000]]];
    const { rooms, thresholds, home } = divideRooms(HOME, 0, { runs, joins });
    expect([rooms.length, thresholds.length, home.partitions.length]).toEqual([1, 0, 0]);
  });
});
