import type { Run } from "./types";

type Point = [number, number];
type Line = [Point, Point];

/** A floor as squares of one size. A square has a number, counted row by row. */
export type Grid = {
  width: number;
  height: number;
  cell: number;
  placeOf: (at: number) => Point;
  at: (place: Point) => number;
};
/** Where a robot worked when it was sent to one room. */
export type Work = { room: number; legs: Line[] };
/** A straight part of the line between two rooms, divided where the robot goes through. */
export type Border = { walls: Line[]; openings: Line[] };

const STRETCH_MM = 6_000;
const HEADWAY_MM = 3_000;
const WHOLE_ROOM_MM = 3_000;
const BESIDE_CELLS = 3;
const LEAST_SAMPLES = 3;
const LEAST_SHARE = 0.15;
const SMOOTH_ROUNDS = 2;
const JOG_CELLS = 4;
const SHORTEST_BORDER_MM = 650;
const THROUGH_MM = 250;
const THROUGH_POINTS = 5;
const HALF_DOOR_MM = 350;
const SHORTEST_WALL_MM = 300;
export const UNTOLD = 100_000;

const apart = ([x, y]: Point, [toX, toY]: Point) => Math.hypot(toX - x, toY - y);

/**
 * The parts of drives to a single room in which the robot went back and forth. The way there and
 * back leads through other rooms and tells nothing about this one. A robot that was called back
 * after a few lanes did not see the whole room, so such a drive does not count.
 */
export function workOf(runs: Run[]): Work[] {
  return runs.flatMap((run) => {
    if (typeof run.room !== "number") {
      return [];
    }
    const points = run.segments.flatMap((segment, part) =>
      Array.from({ length: segment.length / 2 }, (_, at) => ({
        place: [segment[at * 2], segment[at * 2 + 1]] as Point,
        part,
      })),
    );
    const driven = [0];
    for (let at = 1; at < points.length; at += 1) {
      const isJump = points[at].part !== points[at - 1].part;
      driven.push(driven[at - 1] + (isJump ? 0 : apart(points[at - 1].place, points[at].place)));
    }
    const works = new Uint8Array(points.length);
    let end = 0;
    for (let from = 0; from < points.length; from += 1) {
      while (end < points.length && driven[end] - driven[from] < STRETCH_MM) {
        end += 1;
      }
      if (end < points.length && apart(points[from].place, points[end].place) <= HEADWAY_MM) {
        works.fill(1, from, end + 1);
      }
    }
    const legs = points.flatMap(({ place, part }, at): Line[] =>
      at > 0 && works[at] === 1 && works[at - 1] === 1 && points[at - 1].part === part
        ? [[points[at - 1].place, place]]
        : [],
    );
    const worked = legs.reduce((sum, [from, to]) => sum + apart(from, to), 0);
    return worked >= WHOLE_ROOM_MM ? [{ room: run.room, legs }] : [];
  });
}

const aroundOf = (width: number) => (at: number) => [at - 1, at + 1, at - width, at + width];

/**
 * Gives every square of the floor to the room the robot worked in there the most. What it did not
 * reach goes to the nearest of them. A room of `rooms` it was not sent to yet stays as it is.
 * `isBlocked` squares are walls a person drew, which no room grows through.
 */
export function territories(
  grid: Grid,
  isFloor: (at: number) => boolean,
  isBlocked: (at: number) => boolean,
  work: Work[],
  rooms: Point[][],
): Int32Array {
  const { width, height, cell } = grid;
  const size = width * height;
  const around = aroundOf(width);
  const zones = new Int32Array(size);
  const most = new Float32Array(size).fill(LEAST_SAMPLES - 1);
  for (const room of new Set(work.map((visit) => visit.room))) {
    const samples = new Float32Array(size);
    for (const [from, to] of work.filter((visit) => visit.room === room).flatMap(({ legs }) => legs)) {
      const steps = Math.max(1, Math.round(apart(from, to) / cell));
      for (let step = 0; step < steps; step += 1) {
        const at = grid.at([from[0] + ((to[0] - from[0]) * step) / steps, from[1] + ((to[1] - from[1]) * step) / steps]);
        if (at >= 0 && at < size) {
          samples[at] += 1;
        }
      }
    }
    const beside = blur(blur(samples, 1, size), width, size);
    beside.forEach((count, at) => {
      if (isFloor(at) && count > most[at]) {
        most[at] = count;
        zones[at] = room + 1;
      }
    });
  }
  rooms.forEach((cells, index) => {
    const all = cells.map(grid.at);
    if (all.filter((at) => zones[at] > 0 && zones[at] < UNTOLD).length < all.length * LEAST_SHARE) {
      all.forEach((at) => {
        zones[at] = UNTOLD + index;
      });
    }
  });
  keepLargest(zones, around);
  grow(zones, (at) => isFloor(at) && !isBlocked(at), around);
  grow(zones, isFloor, around);
  for (let round = 0; round < SMOOTH_ROUNDS; round += 1) {
    smooth(zones, width);
  }
  keepLargest(zones, around);
  grow(zones, (at) => isFloor(at) && !isBlocked(at), around);
  grow(zones, isFloor, around);
  return zones;
}

/** The sum of the squares next to each one, along one direction. */
function blur(samples: Float32Array, step: number, size: number): Float32Array {
  return samples.map((_, at) => {
    let sum = 0;
    for (let off = -BESIDE_CELLS; off <= BESIDE_CELLS; off += 1) {
      const next = at + off * step;
      sum += next >= 0 && next < size ? samples[next] : 0;
    }
    return sum;
  });
}

function keepLargest(zones: Int32Array, around: (at: number) => number[]) {
  const seen = new Uint8Array(zones.length);
  const largest = new Map<number, number[]>();
  for (let from = 0; from < zones.length; from += 1) {
    const zone = zones[from];
    if (zone === 0 || seen[from] === 1) {
      continue;
    }
    const part = [from];
    seen[from] = 1;
    for (let next = 0; next < part.length; next += 1) {
      for (const at of around(part[next])) {
        if (zones[at] === zone && seen[at] === 0) {
          seen[at] = 1;
          part.push(at);
        }
      }
    }
    const before = largest.get(zone) ?? [];
    const [keep, drop] = part.length > before.length ? [part, before] : [before, part];
    largest.set(zone, keep);
    drop.forEach((at) => {
      zones[at] = 0;
    });
  }
}

function grow(zones: Int32Array, isOpen: (at: number) => boolean, around: (at: number) => number[]) {
  const edge: number[] = [];
  zones.forEach((zone, at) => zone > 0 && isOpen(at) && edge.push(at));
  for (let next = 0; next < edge.length; next += 1) {
    for (const at of around(edge[next])) {
      if (zones[at] === 0 && isOpen(at)) {
        zones[at] = zones[edge[next]];
        edge.push(at);
      }
    }
  }
}

/** Each square takes the side most squares around it are on. */
function smooth(zones: Int32Array, width: number) {
  const before = zones.slice();
  before.forEach((zone, at) => {
    if (zone === 0) {
      return;
    }
    const counts = new Map<number, number>();
    for (let row = -2; row <= 2; row += 1) {
      for (let column = -2; column <= 2; column += 1) {
        const beside = before[at + row * width + column] ?? 0;
        if (beside > 0) {
          counts.set(beside, (counts.get(beside) ?? 0) + 1);
        }
      }
    }
    for (const [beside, count] of counts) {
      if (count > (counts.get(zones[at]) ?? 0)) {
        zones[at] = beside;
      }
    }
  });
}

/** Straight lines between the rooms, along the walls of the home. */
export function bordersOf(zones: Int32Array, { width, cell, placeOf }: Grid): Line[] {
  const edges = new Map<string, { off: number; along: number }[]>();
  const add = (key: string, off: number, along: number) => edges.set(key, [...(edges.get(key) ?? []), { off, along }]);
  zones.forEach((zone, at) => {
    const [column, row] = [at % width, Math.floor(at / width)];
    const [right, above] = [zones[at + 1] ?? 0, zones[at + width] ?? 0];
    if (zone > 0 && right > 0 && right !== zone) {
      add(`${Math.min(zone, right)} ${Math.max(zone, right)} x`, column + 1, row);
    }
    if (zone > 0 && above > 0 && above !== zone) {
      add(`${Math.min(zone, above)} ${Math.max(zone, above)} y`, row + 1, column);
    }
  });
  const [left, low] = placeOf(0).map((middle) => middle - cell / 2);
  return [...edges].flatMap(([key, all]) => {
    const lines: { off: number; along: number }[][] = [];
    for (const edge of all.sort((a, b) => a.along - b.along)) {
      const line = lines.find((other) => {
        const last = other[other.length - 1];
        return edge.along - last.along <= JOG_CELLS && Math.abs(edge.off - median(other)) <= JOG_CELLS;
      });
      line ? line.push(edge) : lines.push([edge]);
    }
    return lines
      .filter((line) => (line[line.length - 1].along - line[0].along + 1) * cell >= SHORTEST_BORDER_MM)
      .map((line): Line => {
        const off = median(line);
        const [from, to] = [line[0].along, line[line.length - 1].along + 1];
        return key.endsWith("x")
          ? [[left + off * cell, low + from * cell], [left + off * cell, low + to * cell]]
          : [[left + from * cell, low + off * cell], [left + to * cell, low + off * cell]];
      });
  });
}

const median = (edges: { off: number }[]) => edges.map(({ off }) => off).sort((a, b) => a - b)[Math.floor(edges.length / 2)];

/** Divides a border into walls and the openings the robot went through. `drives` are its paths. */
export function openBorder([from, to]: Line, drives: Point[][]): Border {
  const length = apart(from, to);
  const way: Point = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
  const along = ([x, y]: Point) => (x - from[0]) * way[0] + (y - from[1]) * way[1];
  const beside = ([x, y]: Point) => (y - from[1]) * way[0] - (x - from[0]) * way[1];
  const crossings: number[] = [];
  for (const drive of drives) {
    for (let at = 1; at < drive.length; at += 1) {
      const [before, after] = [beside(drive[at - 1]), beside(drive[at])];
      if (before > 0 === after > 0) {
        continue;
      }
      const spot = along(drive[at - 1]) + (along(drive[at]) - along(drive[at - 1])) * (before / (before - after));
      const side = Math.sign(after - before);
      const cameFrom = drive.slice(Math.max(0, at - THROUGH_POINTS), at);
      const wentTo = drive.slice(at, at + THROUGH_POINTS);
      const isThrough =
        cameFrom.some((place) => beside(place) * side < -THROUGH_MM) && wentTo.some((place) => beside(place) * side > THROUGH_MM);
      if (isThrough && spot > 0 && spot < length) {
        crossings.push(spot);
      }
    }
  }
  const openings: [number, number][] = [];
  for (const spot of crossings.sort((a, b) => a - b)) {
    const [start, end] = [Math.max(0, spot - HALF_DOOR_MM), Math.min(length, spot + HALF_DOOR_MM)];
    const last = openings[openings.length - 1];
    if (last && start - last[1] < SHORTEST_WALL_MM) {
      last[1] = end;
    } else {
      openings.push([start < SHORTEST_WALL_MM ? 0 : start, end]);
    }
  }
  const final = openings[openings.length - 1];
  if (final && length - final[1] < SHORTEST_WALL_MM) {
    final[1] = length;
  }
  const part = ([start, end]: [number, number]): Line => [
    [from[0] + way[0] * start, from[1] + way[1] * start],
    [from[0] + way[0] * end, from[1] + way[1] * end],
  ];
  const starts = [0, ...openings.map(([, end]) => end)];
  const ends = [...openings.map(([start]) => start), length];
  return {
    walls: starts.map((start, at): [number, number] => [start, ends[at]]).filter(([start, end]) => end - start > 1).map(part),
    openings: openings.map(part),
  };
}
