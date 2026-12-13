import { divideRooms, type Rooms } from "../src/rooms";
import { keepSurvey, type Plan } from "../src/plan";
import type { MadeUpHome } from "./homes";

type Point = [number, number];

export type Verdict = {
  plan: Plan;
  found: Rooms;
  right: number;
  rooms: number;
  isRight: boolean;
};

const SAME_ROOM = 0.65;
const CELL_M2 = 0.01;

function holds(outline: Point[], [x, y]: Point): boolean {
  return outline.reduce((inside, [fromX, fromY], at) => {
    const [toX, toY] = outline[(at + 1) % outline.length];
    const isCrossed = fromY > y !== toY > y && x < fromX + ((y - fromY) / (toY - fromY)) * (toX - fromX);
    return isCrossed ? !inside : inside;
  }, false);
}

const sizeOf = (outline: Point[]) =>
  Math.abs(
    outline.reduce((sum, [x, y], at) => {
      const [nextX, nextY] = outline[(at + 1) % outline.length];
      return sum + x * nextY - nextX * y;
    }, 0),
  ) / 2e6;

/** Estimates the rooms from the drives alone and compares them with the rooms there are. */
export function judge({ rooms, runs }: MadeUpHome): Verdict {
  const { plan } = keepSurvey(null, { past: runs, current: [], driving: false, now: 0 });
  const found = divideRooms(plan.home, plan.walls, { runs });
  const right = rooms.filter((room) => {
    const size = room.reduce((sum, outline) => sum + sizeOf(outline), 0);
    return found.rooms.some(({ cells }) => {
      const shared = cells.filter((cell) => room.some((outline) => holds(outline, cell))).length * CELL_M2;
      return shared / (cells.length * CELL_M2 + size - shared) > SAME_ROOM;
    });
  }).length;
  return { plan, found, right, rooms: rooms.length, isRight: right === rooms.length && found.rooms.length === rooms.length };
}
