import { describe, expect, it } from "vitest";
import { estimatePartitions } from "./partitions";

type Point = [number, number];

const home: Point[] = [[0, 0], [8000, 0], [8000, 4000], [0, 4000]];
/** Around two rooms with a wall between them at x = 4000 and a door at the top. */
const left: Point[] = [[3000, 3500], [200, 3500], [200, 200], [3780, 200], [3780, 3500], [4220, 3500]];
const right: Point[] = [[4220, 3500], [4220, 200], [7800, 200], [7800, 3500], [4220, 3500]];

describe("the inner walls", () => {
  it("stand where the robot followed both sides, and leave the door open", () => {
    const walls = estimatePartitions([left, right], [home]);
    expect(walls).toHaveLength(1);
    const [[fromX, fromY], [toX, toY]] = walls[0];
    expect(Math.abs(fromX - 4000)).toBeLessThan(60);
    expect(toX).toBe(fromX);
    expect(fromY).toBeLessThan(60);
    expect(toY).toBeGreaterThan(2900);
    expect(toY).toBeLessThan(3500);
  });

  it("are not made of furniture the robot drove around", () => {
    const around: Point[] = [[2000, 1000], [6000, 1000], [6000, 1700], [2000, 1700], [2000, 1000]];
    expect(estimatePartitions([around], [home])).toEqual([]);
  });

  it("line a corridor between two doors when the robot had to take it again and again", () => {
    const corridor: Point[] = [[3000, 1500], [6000, 1500]];
    const back: Point[] = [...corridor].reverse();
    const once = [[[3000, 1500], [3000, 2900]], [[6000, 1500], [6000, 2900]], corridor] as Point[][];
    expect(estimatePartitions(once, [home])).toEqual([]);
    const walls = estimatePartitions([...once, back, corridor], [home]);
    expect(walls.some(([[, fromY], [, toY]]) => fromY === toY && Math.abs(fromY - 1500) > 170 && Math.abs(fromY - 1500) < 400)).toBe(true);
  });

  it("stand on the side of a drive where they close a corner", () => {
    const corridor: Point[] = [[2500, 1500], [5000, 1500]];
    const along: Point[] = [[5000, 1500], [5000, 3800]];
    const next: Point[] = [[5600, 3800], [5600, 2600]];
    const below: Point[] = [[2500, 1240], [5000, 1240]];
    const walls = estimatePartitions([corridor, [...corridor].reverse(), corridor, below, along, next], [home]);
    const upright = walls.filter(([[fromX], [toX]]) => fromX === toX);
    const level = walls.filter(([[, fromY], [, toY]]) => fromY === toY && fromY > 1500);
    expect(upright.some(([[x]]) => x > 4600 && x < 4850)).toBe(true);
    expect(upright.some(([[x]]) => x > 5000 && x < 5500)).toBe(false);
    expect(level).toHaveLength(1);
  });

  it("do not stand beside the base", () => {
    const room: Point[] = [[-400, -2000], [6000, -2000], [6000, 2000], [-400, 2000]];
    const beside: Point[][] = [[[0, 0], [2000, 0]], [[2000, 500], [0, 500]]];
    const walls = estimatePartitions(beside, [room]);
    const close = walls.filter(([[, fromY]]) => Math.abs(fromY) < 550);
    expect(close.every(([[fromX], [toX]]) => Math.min(fromX, toX) > 500)).toBe(true);
  });

  it("go on behind a door, where each part alone is too short to tell", () => {
    const beside: Point[] = [[5000, 2200], [7800, 2200]];
    const through: Point[] = [[6600, 2200], [6600, 1300]];
    const beyond: Point[] = [[7800, 1300], [5000, 1300]];
    const narrow: Point[] = [[4800, 1100], [8000, 1100], [8000, 2400], [4800, 2400]];
    const walls = estimatePartitions([beside, through, beyond], [narrow]).filter(([[, from], [, to]]) => from === to);
    expect(walls).toHaveLength(2);
    expect(walls.every(([[, y]]) => y > 1400 && y < 2100)).toBe(true);
  });

  it("are not guessed without a drive beside them", () => {
    expect(estimatePartitions([[[200, 200], [7800, 200], [7800, 3800]]], [home])).toEqual([]);
    expect(estimatePartitions([], [])).toEqual([]);
  });
});
