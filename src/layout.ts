import type { Home } from "./outline";
import { divideRooms, type Room, type Threshold } from "./rooms";
import type { Run } from "./types";

type Point = [number, number];

/**
 * What a person told about the rooms on one map. The rooms are estimated anew whenever the walls
 * change, so a name belongs to a place, and a line or a pair of places divides or joins rooms.
 * `walls` are drawn by hand. An estimated wall that lies on a line in `gone` is not there.
 * `numbers` are the robot's own for its rooms. Only a search for the rooms changes them. `labels` are
 * the names of the rooms with such a number, for a place that does not know the walls.
 */
export type Layout = {
  names: { place: Point; name: string }[];
  dividers: Threshold[];
  joins: Threshold[];
  walls: Threshold[];
  gone: Threshold[];
  numbers: { place: Point; number: number }[];
  labels: { number: number; name: string }[];
};

/** The walls the rooms lie between, with the drives they were estimated from. */
export type Ground = { home: Home; walls: number; runs: Run[] };

export const NO_LAYOUT: Layout = { names: [], dividers: [], joins: [], walls: [], gone: [], numbers: [], labels: [] };

const NEAR_MM = 300;
const SHORTEST_LINE_MM = 300;
const STRAIGHTEN = Math.PI / 15;

const whole = ([x, y]: Point): Point => [Math.round(x), Math.round(y)];

/** How far a place is from a room. It is no further than half a cell from one it lies in. */
const distanceTo = ({ cells }: Room, [x, y]: Point) =>
  cells.reduce((nearest, cell) => Math.min(nearest, Math.hypot(cell[0] - x, cell[1] - y)), Infinity);

const holds = (room: Room, place: Point) => distanceTo(room, place) < NEAR_MM;

/** The name of every room, or nothing for one without. A name goes to the one room it is nearest to. */
export function namesOf(rooms: Room[], { names }: Layout): (string | null)[] {
  const given = rooms.map((): { name: string | null; off: number } => ({ name: null, off: NEAR_MM }));
  for (const { place, name } of names) {
    const offs = rooms.map((room) => distanceTo(room, place));
    const off = Math.min(...offs);
    const at = offs.indexOf(off);
    if (at >= 0 && off < given[at].off) {
      given[at] = { name, off };
    }
  }
  return given.map(({ name }) => name);
}

/** The robot's numbers for every room. It can have several when the robot divides it and the app does not. */
export function numbersOf(rooms: Room[], { numbers }: Layout): number[][] {
  const given = rooms.map((): number[] => []);
  for (const { place, number } of numbers) {
    const offs = rooms.map((room) => distanceTo(room, place));
    const off = Math.min(...offs);
    if (off < NEAR_MM) {
      given[offs.indexOf(off)].push(number);
    }
  }
  return given.map((all) => all.sort((a, b) => a - b));
}

export function nameRoom(layout: Layout, room: Room, name: string): Layout {
  const others = layout.names.filter(({ place }) => !holds(room, place));
  return { ...layout, names: name.trim() ? [...others, { place: whole(room.middle), name: name.trim() }] : others };
}

/**
 * Cuts the room in which the line was drawn. A line that nearly follows the walls is made to
 * follow them. Returns `null` when the line divides nothing.
 */
export function divide(layout: Layout, ground: Ground, line: Threshold): Layout | null {
  const [from, to] = line;
  if (Math.hypot(to[0] - from[0], to[1] - from[1]) < SHORTEST_LINE_MM) {
    return null;
  }
  const straight = straighten(line, ground.walls).map(whole) as Threshold;
  const next = {
    ...layout,
    dividers: [...layout.dividers, straight],
    joins: layout.joins.filter((join) => !crosses(join, straight)),
  };
  return roomsOf(ground, next).length > roomsOf(ground, layout).length ? next : null;
}

/** Makes two rooms one. A line a person drew between them is taken back before anything is added. */
export function join(layout: Layout, ground: Ground, room: Room, other: Room): Layout {
  const names = namesOf([room, other], layout)[0]
    ? layout.names.filter(({ place }) => !holds(other, place) || holds(room, place))
    : layout.names;
  const isOne = (next: Layout) =>
    roomsOf(ground, next).some((found) => holds(found, room.middle) && holds(found, other.middle));
  const without = layout.dividers
    .map((line) => ({ ...layout, names, dividers: layout.dividers.filter((kept) => kept !== line) }))
    .find(isOne);
  return without ?? { ...layout, names, joins: [...layout.joins, [whole(room.middle), whole(other.middle)]] };
}

const roomsOf = ({ home, walls, runs }: Ground, layout: Layout) =>
  divideRooms(home, walls, { runs, ...layout }).rooms;

function straighten([from, to]: Threshold, walls: number): Threshold {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const square = walls + Math.round((angle - walls) / (Math.PI / 2)) * (Math.PI / 2);
  if (Math.abs(angle - square) > STRAIGHTEN) {
    return [from, to];
  }
  const half = Math.hypot(to[0] - from[0], to[1] - from[1]) / 2;
  const [x, y] = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
  const [overX, overY] = [Math.cos(square) * half, Math.sin(square) * half];
  return [
    [x - overX, y - overY],
    [x + overX, y + overY],
  ];
}

function crosses([a, b]: Threshold, [c, d]: Threshold): boolean {
  const side = (from: Point, to: Point, at: Point) =>
    (to[0] - from[0]) * (at[1] - from[1]) - (to[1] - from[1]) * (at[0] - from[0]) > 0;
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}
