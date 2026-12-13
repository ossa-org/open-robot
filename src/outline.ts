import { estimatePartitions, type Partition } from "./partitions";
import type { Run } from "./types";

type Point = [number, number];
/** A closed line around a part of the floor, in map millimetres. */
export type Outline = Point[];
/** The walls of the home, as far as they can be told from the drives. */
export type Home = { outlines: Outline[]; partitions: Partition[] };

const CELL_MM = 80;
const ROBOT_MM = 170;
const BRIDGE_CELLS = 7;
const SMALLEST_MM2 = 1_500_000;
const SHORTEST_DRIVE_MM = 6_000;
const TOLERANCE_MM = 190;
const DIAGONAL_MM = 1_200;
const JOG_MM = 360;
const SNUG_CELLS = 6;
const BEHIND_BASE_MM = 400;
const STRAIGHTEN = Math.PI / 7;

type Grid = { width: number; height: number; cells: Uint8Array };

/**
 * Guesses the walls of the home from where the robot drove. A robot that maps follows the
 * walls, so the ground inside its loops belongs to the floor, narrow gaps are closed, and
 * edges that nearly follow the main direction of the walls are made to follow it. `base` is the
 * heading in which the base opens: the wall behind it leaves room for it.
 */
export function estimateHome(runs: Run[], base: number | null = null): Home {
  const segments = drives(runs);
  const { angle, length } = mainDirection(segments);
  if (length < SHORTEST_DRIVE_MM) {
    return { outlines: [], partitions: [] };
  }
  const turned = segments.map((segment) => pairs(segment).map((point) => rotate(point, -angle)));
  const all = turned.flat();
  const pad = (BRIDGE_CELLS + 4) * CELL_MM;
  const left = Math.min(...all.map(([x]) => x)) - pad;
  const low = Math.min(...all.map(([, y]) => y)) - pad;
  const grid: Grid = {
    width: Math.ceil((Math.max(...all.map(([x]) => x)) + pad - left) / CELL_MM),
    height: Math.ceil((Math.max(...all.map(([, y]) => y)) + pad - low) / CELL_MM),
    cells: new Uint8Array(),
  };
  grid.cells = new Uint8Array(grid.width * grid.height);
  for (const points of turned) {
    drive(grid, points.map(([x, y]) => [(x - left) / CELL_MM, (y - low) / CELL_MM]));
  }
  const closed = spread(spread(grid, BRIDGE_CELLS, 1), BRIDGE_CELLS, 0);
  fillHoles(closed);
  const isDriven = (x: number, y: number) => {
    const [column, row] = [Math.floor((x - left) / CELL_MM), Math.floor((y - low) / CELL_MM)];
    return column >= 0 && column < grid.width && row >= 0 && grid.cells[row * grid.width + column] === 1;
  };
  const outlines = trace(closed)
    .map((loop) => loop.map(([x, y]): Point => [x * CELL_MM + left, y * CELL_MM + low]))
    .filter((loop) => area(loop) > SMALLEST_MM2)
    .map((loop) => {
      const sides = settle(snug(settle(sidesOf(simplify(loop))), isDriven));
      const roomy = base === null ? sides : leaveRoom(sides, base - angle);
      return cornersOf(roomy);
    });
  const back = (point: Point) => rotate(point, angle);
  return {
    outlines: outlines.map((outline) => outline.map(back)),
    partitions: estimatePartitions(turned, outlines).map(([from, to]) => [back(from), back(to)]),
  };
}

/** The direction most walls follow, between minus and plus an eighth of a turn. */
export function wallDirection(runs: Run[]): number {
  return mainDirection(drives(runs)).angle;
}

function drives(runs: Run[]): number[][] {
  return runs.flatMap((run) => run.segments).filter((segment) => segment.length >= 4);
}

function pairs(segment: number[]): Point[] {
  return Array.from({ length: segment.length / 2 }, (_, at) => [segment[at * 2], segment[at * 2 + 1]]);
}

function rotate([x, y]: Point, angle: number): Point {
  return [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
}

/** Walls meet at right angles, so directions a quarter turn apart count as one. */
function mainDirection(segments: number[][]) {
  let [x, y, length] = [0, 0, 0];
  for (const segment of segments) {
    for (let at = 2; at < segment.length; at += 2) {
      const [overX, overY] = [segment[at] - segment[at - 2], segment[at + 1] - segment[at - 1]];
      const step = Math.hypot(overX, overY);
      const four = Math.atan2(overY, overX) * 4;
      x += Math.cos(four) * step;
      y += Math.sin(four) * step;
      length += step;
    }
  }
  return { angle: Math.atan2(y, x) / 4, length };
}

function drive({ width, cells }: Grid, points: Point[]) {
  const radius = ROBOT_MM / CELL_MM;
  points.forEach(([x, y], at) => {
    const [fromX, fromY] = points[Math.max(0, at - 1)];
    const steps = Math.max(1, Math.ceil(Math.hypot(x - fromX, y - fromY)));
    for (let step = 0; step <= steps; step += 1) {
      const [atX, atY] = [fromX + ((x - fromX) * step) / steps, fromY + ((y - fromY) * step) / steps];
      for (let row = Math.floor(atY - radius); row <= atY + radius; row += 1) {
        for (let column = Math.floor(atX - radius); column <= atX + radius; column += 1) {
          if (Math.hypot(column + 0.5 - atX, row + 0.5 - atY) <= radius) {
            cells[row * width + column] = 1;
          }
        }
      }
    }
  });
}

/** Grows the squares that hold `value` by `reach` in both directions. */
function spread(grid: Grid, reach: number, value: 0 | 1): Grid {
  const { width, height } = grid;
  const pass = (cells: Uint8Array, count: number, length: number, at: (line: number, step: number) => number) => {
    const next = cells.slice();
    for (let line = 0; line < count; line += 1) {
      let last = -Infinity;
      for (let step = 0; step < length; step += 1) {
        last = cells[at(line, step)] === value ? step : last;
        if (step - last <= reach) {
          next[at(line, step)] = value;
        }
      }
      last = Infinity;
      for (let step = length - 1; step >= 0; step -= 1) {
        last = cells[at(line, step)] === value ? step : last;
        if (last - step <= reach) {
          next[at(line, step)] = value;
        }
      }
    }
    return next;
  };
  const across = pass(grid.cells, height, width, (line, step) => line * width + step);
  return { width, height, cells: pass(across, width, height, (line, step) => step * width + line) };
}

function fillHoles({ width, height, cells }: Grid) {
  const outside = new Uint8Array(cells.length);
  const open = [0];
  outside[0] = 1;
  while (open.length > 0) {
    const at = open.pop()!;
    const column = at % width;
    for (const [next, inside] of [
      [at - 1, column > 0],
      [at + 1, column < width - 1],
      [at - width, at >= width],
      [at + width, at < width * (height - 1)],
    ] as const) {
      if (inside && !cells[next] && !outside[next]) {
        outside[next] = 1;
        open.push(next);
      }
    }
  }
  outside.forEach((value, at) => {
    cells[at] = value ? 0 : 1;
  });
}

/** Walks around every filled part with the part on its left. */
function trace({ width, height, cells }: Grid): Point[][] {
  const filled = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && cells[y * width + x] === 1;
  const edges = new Map<string, Point[]>();
  const add = (from: Point, to: Point) => {
    const key = from.join();
    edges.set(key, [...(edges.get(key) ?? []), to]);
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!filled(x, y)) {
        continue;
      }
      if (!filled(x, y - 1)) add([x, y], [x + 1, y]);
      if (!filled(x + 1, y)) add([x + 1, y], [x + 1, y + 1]);
      if (!filled(x, y + 1)) add([x + 1, y + 1], [x, y + 1]);
      if (!filled(x - 1, y)) add([x, y + 1], [x, y]);
    }
  }
  const loops: Point[][] = [];
  for (const start of edges.keys()) {
    const loop: Point[] = [];
    let at = start;
    for (let next = edges.get(at)?.pop(); next; next = edges.get(at)?.pop()) {
      loop.push(at.split(",").map(Number) as Point);
      at = next.join();
    }
    if (loop.length > 0) {
      loops.push(loop);
    }
  }
  return loops;
}

export function area(loop: Outline): number {
  const twice = loop.reduce((sum, [x, y], at) => {
    const [nextX, nextY] = loop[(at + 1) % loop.length];
    return sum + x * nextY - nextX * y;
  }, 0);
  return Math.abs(twice) / 2;
}

/** Drops corners that stray from a straight line by less than the tolerance. */
function simplify(loop: Point[]): Point[] {
  const middle = loop.reduce((best, point, at) => (apart(point, loop[0]) > apart(loop[best], loop[0]) ? at : best), 0);
  return [...thin(loop.slice(0, middle + 1)), ...thin([...loop.slice(middle), loop[0]])];
}

/** The last point is left to the piece that follows. */
function thin(line: Point[]): Point[] {
  const [first, last] = [line[0], line[line.length - 1]];
  const length = apart(first, last) || 1;
  let [worst, at] = [TOLERANCE_MM, -1];
  for (let step = 1; step < line.length - 1; step += 1) {
    const [x, y] = line[step];
    const off = Math.abs((last[0] - first[0]) * (first[1] - y) - (first[0] - x) * (last[1] - first[1])) / length;
    if (off > worst) {
      [worst, at] = [off, step];
    }
  }
  return at < 0 ? [first] : [...thin(line.slice(0, at + 1)), ...thin(line.slice(at))];
}

const apart = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** A `level` side keeps its y and an `upright` one its x. That kept value is `at`. */
type Side = { kind: "level" | "upright" | "slanted"; at: number; from: Point; to: Point };

const across = { level: "upright", upright: "level" } as const;

function sideOf(from: Point, to: Point): Side {
  const slope = Math.atan2(Math.abs(to[1] - from[1]), Math.abs(to[0] - from[0]));
  if (slope < STRAIGHTEN) {
    return { kind: "level", at: (from[1] + to[1]) / 2, from, to };
  }
  if (slope > Math.PI / 2 - STRAIGHTEN) {
    return { kind: "upright", at: (from[0] + to[0]) / 2, from, to };
  }
  return { kind: "slanted", at: 0, from, to };
}

const sidesOf = (loop: Point[]) => loop.map((from, at) => sideOf(from, loop[(at + 1) % loop.length]));

const along = ({ kind, from, to }: Side) => {
  const axis = kind === "level" ? 0 : 1;
  return kind === "slanted" ? apart(from, to) : Math.abs(to[axis] - from[axis]);
};

/** Makes the sides alternate between level and upright, without the small jogs of a wobbly drive. */
function settle(loop: Side[]): Side[] {
  let sides = loop;
  for (let round = 0; round < loop.length * 4 && sides.length > 4; round += 1) {
    const next = settleOnce(sides);
    if (!next) {
      return sides;
    }
    sides = next;
  }
  return sides;
}

function settleOnce(sides: Side[]): Side[] | null {
  for (let at = 0; at < sides.length; at += 1) {
    const turned = [...sides.slice(at), ...sides.slice(0, at)];
    const [side, next, ...rest] = turned;
    const before = turned[turned.length - 1];
    if (side.kind === "slanted") {
      if (along(side) > DIAGONAL_MM || before.kind === "slanted" || next.kind === "slanted") {
        continue;
      }
      if (before.kind !== next.kind) {
        return turned.slice(1);
      }
      const kind = across[before.kind];
      const axis = kind === "level" ? 1 : 0;
      return [{ ...side, kind, at: (side.from[axis] + side.to[axis]) / 2 }, ...turned.slice(1)];
    }
    if (side.kind === next.kind) {
      const step = Math.abs(side.at - next.at);
      if (step < JOG_MM) {
        const longer = along(side) >= along(next) ? side : next;
        return [{ ...side, at: longer.at, to: next.to }, ...rest];
      }
      const kind = across[side.kind];
      const between = { kind, at: side.to[kind === "level" ? 1 : 0], from: side.to, to: next.from };
      return [side, between, next, ...rest];
    }
    const isStep = before.kind === next.kind && before.kind !== "slanted";
    if (isStep && Math.abs(before.at - next.at) < JOG_MM) {
      return turned.slice(1);
    }
  }
  return null;
}

/** Moves every wall to the outer edge of the strip that was driven along it. */
function snug(sides: Side[], isDriven: (x: number, y: number) => boolean): Side[] {
  return sides.map((side, at) => {
    const before = sides[(at + sides.length - 1) % sides.length];
    const next = sides[(at + 1) % sides.length];
    if (side.kind === "slanted" || before.kind === "slanted" || next.kind === "slanted") {
      return side;
    }
    const outwards = Math.sign(next.at - before.at) * (side.kind === "level" ? -1 : 1);
    const [start, end] = [Math.min(before.at, next.at), Math.max(before.at, next.at)];
    const edges: number[] = [];
    let looked = 0;
    for (let step = start + CELL_MM; step < end; step += CELL_MM) {
      looked += 1;
      for (let out = SNUG_CELLS; out >= -SNUG_CELLS; out -= 1) {
        const place = side.at + outwards * out * CELL_MM;
        if (side.kind === "level" ? isDriven(step, place) : isDriven(place, step)) {
          edges.push(out);
          break;
        }
      }
    }
    if (edges.length < looked / 5 || edges.length === 0) {
      return side;
    }
    edges.sort((a, b) => a - b);
    const edge = edges[Math.floor((edges.length - 1) * 0.9)];
    return { ...side, at: side.at + outwards * (edge + 0.5) * CELL_MM };
  });
}

/** The base stands in front of a wall, not in it. */
function leaveRoom(sides: Side[], opens: number): Side[] {
  const isLevel = Math.abs(Math.sin(opens)) > Math.SQRT1_2;
  const behind = -Math.sign(isLevel ? Math.sin(opens) : Math.cos(opens));
  return sides.map((side, at) => {
    const ends = [sides[(at + sides.length - 1) % sides.length].at, sides[(at + 1) % sides.length].at];
    const faces = side.kind === (isLevel ? "level" : "upright") && Math.min(...ends) < 0 && Math.max(...ends) > 0;
    const away = side.at * behind;
    return faces && away > -JOG_MM && away < BEHIND_BASE_MM ? { ...side, at: behind * BEHIND_BASE_MM } : side;
  });
}

function cornersOf(sides: Side[]): Point[] {
  return sides.map((side, at) => {
    const next = sides[(at + 1) % sides.length];
    const upright = [side, next].find(({ kind }) => kind === "upright");
    const level = [side, next].find(({ kind }) => kind === "level");
    const [x, y] = side.kind === "slanted" ? side.to : next.from;
    return [upright?.at ?? x, level?.at ?? y];
  });
}
