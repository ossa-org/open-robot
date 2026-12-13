import { estimateBase, floorBounds } from "./floorGeometry";
import { estimateHome, wallDirection, type Home } from "./outline";
import type { Pose, Run } from "./types";

/** The home as it is drawn: the direction of its walls, the base, and the walls. */
export type Plan = { walls: number; base: Pose; home: Home };

/** A plan, with what it was made from. `settled` counts the points behind a plan made at rest. */
export type Survey = {
  plan: Plan;
  past: Run[];
  live: string | null;
  settled: number | null;
  checked: number;
  doubted: boolean;
  at: number;
};

export type Drives = { past: Run[]; current: Run[]; driving: boolean; held?: boolean; now: number };

const SAME_WALLS = 0.05;
const SAME_BASE_MM = 150;
const SAME_HEADING = 0.1;
const OUTSIDE_MM = 100;
const WALL_END_MM = 150;
const AMEND_MS = 3000;

type Point = [number, number];

/**
 * Keeps the plan up to date. While the robot drives, the walls stay where they are until it leaves
 * the known floor or goes through one. Once it rests, everything is estimated afresh from all the
 * drives, so each run repairs what the earlier ones got wrong. While the robot looks for its rooms
 * the plan is `held`, because its short drives say little and the rooms must not change meanwhile.
 */
export function keepSurvey(before: Survey | null, { past, current, driving, held = false, now }: Drives): Survey {
  if (before && held && before.plan.home.outlines.length > 0) {
    return before;
  }
  const live = current.at(-1)?.id ?? null;
  const count = pointsOf(current);
  const points = pointsOf(past) + count;
  const made = { past, live, settled: driving ? null : points, checked: count, doubted: false, at: now };
  if (!before || !driving) {
    const isSame = before?.settled === points && before.past === past;
    return isSame ? before : { ...made, plan: draw(past, current, driving, null) };
  }
  if (before.past !== past && before.live === live) {
    return { ...made, plan: draw(past, current, driving, before.plan) };
  }
  const checked = before.live === live ? before.checked : 0;
  const doubted = before.doubted || contradicts(before.plan.home, current, checked);
  if (doubted && now - before.at >= AMEND_MS) {
    return { ...made, plan: draw(past, current, driving, before.plan) };
  }
  return { ...before, past, live, checked: count, doubted };
}

function draw(past: Run[], current: Run[], driving: boolean, before: Plan | null): Plan {
  const runs = [...past, ...current];
  const bounds = floorBounds(runs, null);
  const found = wallDirection(runs);
  const known = before && before.home.outlines.length > 0 ? before : null;
  const walls = known && Math.abs(found - known.walls) < SAME_WALLS ? known.walls : found;
  const base = estimateBase(runs, bounds, walls, driving ? (current.at(-1)?.id ?? null) : null);
  const stays =
    known !== null &&
    Math.hypot(base.x - known.base.x, base.y - known.base.y) < SAME_BASE_MM &&
    Math.cos(base.heading - known.base.heading) > Math.cos(SAME_HEADING);
  const place = stays ? known.base : base;
  return { walls, base: place, home: estimateHome(runs, place, walls, known?.home ?? null) };
}

/** Whether the robot drove where the plan says it cannot, after the first `checked` points. */
export function contradicts({ outlines, partitions }: Home, current: Run[], checked: number): boolean {
  let seen = 0;
  for (const segment of current.flatMap((run) => run.segments)) {
    for (let at = 0; at < segment.length; at += 2) {
      seen += 1;
      if (seen <= checked) {
        continue;
      }
      const spot: Point = [segment[at], segment[at + 1]];
      if (!outlines.some((outline) => holds(outline, spot))) {
        return true;
      }
      const from: Point | null = at > 0 ? [segment[at - 2], segment[at - 1]] : null;
      if (from && partitions.some(([start, end]) => crosses(from, spot, start, end))) {
        return true;
      }
    }
  }
  return false;
}

const pointsOf = (runs: Run[]) =>
  runs.reduce((sum, run) => run.segments.reduce((length, segment) => length + segment.length / 2, sum), 0);

function holds(outline: Point[], [x, y]: Point): boolean {
  let inside = false;
  let nearest = Infinity;
  outline.forEach(([fromX, fromY], at) => {
    const [toX, toY] = outline[(at + 1) % outline.length];
    if (fromY > y !== toY > y && x < fromX + ((y - fromY) / (toY - fromY)) * (toX - fromX)) {
      inside = !inside;
    }
    const [overX, overY] = [toX - fromX, toY - fromY];
    const share = ((x - fromX) * overX + (y - fromY) * overY) / (overX ** 2 + overY ** 2 || 1);
    const along = Math.min(1, Math.max(0, share));
    nearest = Math.min(nearest, Math.hypot(x - fromX - overX * along, y - fromY - overY * along));
  });
  return inside || nearest < OUTSIDE_MM;
}

/** Passing close by the end of a wall is not going through it. */
function crosses(from: Point, to: Point, start: Point, end: Point): boolean {
  const length = Math.hypot(end[0] - start[0], end[1] - start[1]) || 1;
  const way: Point = [(end[0] - start[0]) / length, (end[1] - start[1]) / length];
  const beside = ([x, y]: Point) => (y - start[1]) * way[0] - (x - start[0]) * way[1];
  const along = ([x, y]: Point) => (x - start[0]) * way[0] + (y - start[1]) * way[1];
  const [a, b] = [beside(from), beside(to)];
  if (a > 0 === b > 0) {
    return false;
  }
  const at = along(from) + (along(to) - along(from)) * (a / (a - b));
  return at > WALL_END_MM && at < length - WALL_END_MM;
}
