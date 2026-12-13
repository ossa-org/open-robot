import type { Layout } from "./layout";
import type { Home } from "./outline";
import type { Threshold } from "./rooms";

type Point = [number, number];
/** A wall under the pointer. `end` is the end that was taken, or nothing for the wall itself. */
export type Grip = { wall: Threshold; end: 0 | 1 | null };

const SAME_MM = 300;
const SAME_WAY = Math.cos(Math.PI / 12);
const STRAIGHTEN = Math.PI / 18;

export const lengthOf = ([from, to]: Threshold) => Math.hypot(to[0] - from[0], to[1] - from[1]);

const apart = (a: Point, b: Point) => lengthOf([a, b]);

function wayOf(line: Threshold): Point {
  const length = lengthOf(line) || 1;
  return [(line[1][0] - line[0][0]) / length, (line[1][1] - line[0][1]) / length];
}

/** The place on a wall that is the nearest to another place. */
function nearestOn(wall: Threshold, [x, y]: Point): Point {
  const [wayX, wayY] = wayOf(wall);
  const along = Math.min(lengthOf(wall), Math.max(0, (x - wall[0][0]) * wayX + (y - wall[0][1]) * wayY));
  return [wall[0][0] + wayX * along, wall[0][1] + wayY * along];
}

/** Whether two lines stand for one wall, although each was told from other drives. */
export function isSameWall(a: Threshold, b: Threshold): boolean {
  const [wayX, wayY] = wayOf(a);
  const [overX, overY] = wayOf(b);
  if (Math.abs(wayX * overX + wayY * overY) < SAME_WAY) {
    return false;
  }
  const along = b.map(([x, y]) => (x - a[0][0]) * wayX + (y - a[0][1]) * wayY);
  const beside = b.map(([x, y]) => (y - a[0][1]) * wayX - (x - a[0][0]) * wayY);
  const shared = Math.min(lengthOf(a), Math.max(...along)) - Math.max(0, Math.min(...along));
  return Math.abs((beside[0] + beside[1]) / 2) < SAME_MM && shared > Math.min(lengthOf(a), lengthOf(b)) / 2;
}

/** The estimated home with the walls a person drew and without the ones they took away. */
export function homeWith(home: Home, { walls, gone }: Layout): Home {
  if (walls.length === 0 && gone.length === 0) {
    return home;
  }
  const replaced = [...walls, ...gone];
  const kept = home.partitions.filter((wall) => !replaced.some((other) => isSameWall(wall, other)));
  return { ...home, partitions: [...kept, ...walls] };
}

/** Puts one wall in the place of another. Without `before` it is new, and without `after` it goes. */
export function changeWall(layout: Layout, before: Threshold | null, after: Threshold | null): Layout {
  const isDrawn = before !== null && layout.walls.includes(before);
  const walls = layout.walls.filter((wall) => wall !== before);
  return {
    ...layout,
    walls: after ? [...walls, after] : walls,
    gone: before && !isDrawn ? [...layout.gone, before.map(whole) as Threshold] : layout.gone,
  };
}

const whole = ([x, y]: Point): Point => [Math.round(x), Math.round(y)];

export const tidy = (wall: Threshold): Threshold => [whole(wall[0]), whole(wall[1])];

/** The inner wall within reach of a place. An end is taken before the wall itself. */
export function gripAt({ partitions }: Home, place: Point, reach: number): Grip | null {
  const ends = partitions
    .flatMap((wall) => ([0, 1] as const).map((end) => ({ wall, end, off: apart(wall[end], place) })))
    .sort((a, b) => a.off - b.off)[0];
  if (ends && ends.off < reach) {
    return { wall: ends.wall, end: ends.end };
  }
  const nearest = partitions
    .map((wall) => ({ wall, off: apart(nearestOn(wall, place), place) }))
    .sort((a, b) => a.off - b.off)[0];
  return nearest && nearest.off < reach ? { wall: nearest.wall, end: null } : null;
}

const sidesOf = (outline: Point[]): Threshold[] =>
  outline.map((from, at) => [from, outline[(at + 1) % outline.length]]);

/** Whether a place lies on a wall, so that a wall drawn to it is finished. */
export const isOnWall = ({ outlines, partitions }: Home, place: Point) =>
  [...outlines.flatMap(sidesOf), ...partitions].some((wall) => apart(nearestOn(wall, place), place) < 2);

/** Where two endless lines meet, or nothing when they run side by side. */
function meet(from: Point, [wayX, wayY]: Point, wall: Threshold): Point | null {
  const [overX, overY] = wayOf(wall);
  const cross = wayX * overY - wayY * overX;
  if (Math.abs(cross) < 0.1) {
    return null;
  }
  const along = ((wall[0][0] - from[0]) * overY - (wall[0][1] - from[1]) * overX) / cross;
  return [from[0] + wayX * along, from[1] + wayY * along];
}

export type Aim = { place: Point; from: Point | null; reach: number; angle: number; without: Threshold | null };

/**
 * Pulls the end of a wall to what is close: a corner or the end of a wall, then a wall. A wall
 * that nearly follows the others is made to follow them, and `angle` is the direction they have.
 */
export function snap({ outlines, partitions }: Home, { place, from, reach, angle, without }: Aim): Point {
  const walls = [...outlines.flatMap(sidesOf), ...partitions.filter((wall) => wall !== without)];
  const closest = (points: Point[], to = place) =>
    points
      .map((point) => ({ point, off: apart(point, to) }))
      .filter(({ off }) => off < reach)
      .sort((a, b) => a.off - b.off)[0]?.point;
  const way = from && squareWay([from, place], angle);
  if (from && way) {
    const along = (place[0] - from[0]) * way[0] + (place[1] - from[1]) * way[1];
    const straight: Point = [from[0] + way[0] * along, from[1] + way[1] * along];
    const met = walls
      .map((wall) => ({ wall, point: meet(from, way, wall) }))
      .filter(({ wall, point }) => point !== null && apart(nearestOn(wall, point), point) < 1)
      .map(({ point }) => point as Point);
    return closest(met, straight) ?? straight;
  }
  return closest(walls.flat()) ?? closest(walls.map((wall) => nearestOn(wall, place))) ?? place;
}

/** The direction of the walls that a line nearly has, or nothing when it runs across them. */
function squareWay([from, to]: Threshold, angle: number): Point | null {
  const own = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const square = angle + Math.round((own - angle) / (Math.PI / 2)) * (Math.PI / 2);
  return Math.abs(own - square) < STRAIGHTEN ? [Math.cos(square), Math.sin(square)] : null;
}

/** Moves a wall sideways. Along itself it stays where it is, so it keeps meeting the walls at its ends. */
export function slide(wall: Threshold, from: Point, to: Point): Threshold {
  const [wayX, wayY] = wayOf(wall);
  const off = (to[1] - from[1]) * wayX - (to[0] - from[0]) * wayY;
  return wall.map(([x, y]) => [x - wayY * off, y + wayX * off]) as Threshold;
}
