import type { Home } from "./outline";
import type { Run } from "./types";

type Point = [number, number];

/** Something on the floor that the robot drives around, as its corners in map mm. */
export type Obstacle = Point[];

type Grid = { left: number; low: number; columns: number; rows: number };

const CELL_MM = 40;
const ROBOT_MM = 170;
const CORE_MM = 90;
const NARROWEST_CELLS = 5;
const SMALLEST_M2 = 0.05;
const LARGEST_M2 = 4;
const RING_CELLS = 13;
const RING_SHARE = 0.8;
const GONE_SHARE = 0.25;
const WALL_MM = 100;
const LOST_MM = 180;
const RECENT_RUNS = 30;
const INSIDE_MM = 60;
const THROUGH_MM = 200;
const SAMPLE_MM = 40;
const UPRIGHT_SHARE = 1.2;
const TURNS = 18;

/**
 * What stands free in the home: small places the robot drove all the way around. Such things get
 * moved, so each place goes by the last drive that was there. A later drive over it takes it away,
 * and one that went around something new adds that. A drive that maps stays along the walls, so it
 * adds nothing.
 * `angle` is the way the walls run.
 */
export function obstaclesOf({ outlines, partitions }: Home, runs: Run[], angle: number): Obstacle[] {
  const spots = outlines.flat();
  if (spots.length === 0) {
    return [];
  }
  const left = Math.min(...spots.map(([x]) => x)) - CELL_MM * 2;
  const low = Math.min(...spots.map(([, y]) => y)) - CELL_MM * 2;
  const grid: Grid = {
    left,
    low,
    columns: Math.ceil((Math.max(...spots.map(([x]) => x)) - left) / CELL_MM) + 2,
    rows: Math.ceil((Math.max(...spots.map(([, y]) => y)) - low) / CELL_MM) + 2,
  };
  const inside = insideOf(grid, outlines);
  const solid = new Uint8Array(inside.length);
  partitions.forEach((wall) => stamp(grid, solid, wall.flat(), WALL_MM));
  const isFloor = (at: number) => inside[at] === 1 && solid[at] === 0;

  const since = new Uint8Array(inside.length);
  const taken = new Uint8Array(inside.length);
  const found: number[][] = [];
  for (const run of [...runs].sort((a, b) => b.startedAt - a.startedAt).slice(0, RECENT_RUNS)) {
    if (run.kind === "clean") {
      const driven = new Uint8Array(inside.length);
      const lost = new Uint8Array(inside.length);
      gapsOf(run).forEach((gap) => stamp(grid, lost, gap, LOST_MM));
      run.segments.forEach((segment) => stamp(grid, driven, segment, ROBOT_MM));
      for (const hole of holesIn(grid, driven, isFloor)) {
        const over = hole.filter((at) => since[at] === 1).length;
        if (over < hole.length * GONE_SHARE && !hole.some((at) => taken[at] === 1 || lost[at] === 1)) {
          found.push(hole);
          hole.forEach((at) => {
            taken[at] = 1;
          });
        }
      }
    }
    run.segments.forEach((segment) => stamp(grid, since, segment, CORE_MM));
  }
  return found.map((hole) => boxAround(hole.map((at) => placeOf(grid, at)), angle));
}

/** Which of the obstacles the drive under way went through, so they are not there any more. */
export function drivenThrough(obstacles: Obstacle[], drive: Run[]): number[] {
  const paths = drive.flatMap((run) => run.segments);
  return obstacles.flatMap((obstacle, index) => {
    let inside = 0;
    for (const path of paths) {
      for (let at = 2; at < path.length; at += 2) {
        const [fromX, fromY, toX, toY] = path.slice(at - 2, at + 2);
        const length = Math.hypot(toX - fromX, toY - fromY);
        const steps = Math.max(1, Math.ceil(length / SAMPLE_MM));
        for (let step = 1; step <= steps; step += 1) {
          const spot: Point = [fromX + ((toX - fromX) * step) / steps, fromY + ((toY - fromY) * step) / steps];
          inside += isDeepIn(obstacle, spot) ? length / steps : 0;
        }
      }
    }
    return inside > THROUGH_MM ? [index] : [];
  });
}

/** The corners of an obstacle go around with its inside on the left. */
const isDeepIn = (obstacle: Obstacle, [x, y]: Point) =>
  obstacle.every(([fromX, fromY], at) => {
    const [toX, toY] = obstacle[(at + 1) % obstacle.length];
    const length = Math.hypot(toX - fromX, toY - fromY) || 1;
    return ((toX - fromX) * (y - fromY) - (toY - fromY) * (x - fromX)) / length > INSIDE_MM;
  });

/** From where the robot lost its place to where it found it again. It may have driven anywhere between. */
const gapsOf = ({ segments }: Run): number[][] =>
  segments.slice(1).map((segment, at) => [...segments[at].slice(-2), ...segment.slice(0, 2)]);

const placeOf = ({ left, low, columns }: Grid, at: number): Point => [
  ((at % columns) + 0.5) * CELL_MM + left,
  (Math.floor(at / columns) + 0.5) * CELL_MM + low,
];

function insideOf(grid: Grid, outlines: Point[][]): Uint8Array {
  const inside = new Uint8Array(grid.columns * grid.rows);
  for (let row = 0; row < grid.rows; row += 1) {
    const y = (row + 0.5) * CELL_MM + grid.low;
    for (const outline of outlines) {
      const crossings = outline
        .flatMap(([fromX, fromY], at) => {
          const [toX, toY] = outline[(at + 1) % outline.length];
          return fromY > y === toY > y ? [] : [fromX + ((y - fromY) / (toY - fromY)) * (toX - fromX)];
        })
        .sort((a, b) => a - b)
        .map((x) => Math.round((x - grid.left) / CELL_MM));
      for (let at = 0; at + 1 < crossings.length; at += 2) {
        inside.fill(1, row * grid.columns + crossings[at], row * grid.columns + crossings[at + 1]);
      }
    }
  }
  return inside;
}

/** Marks everything within `reach` of a path, which is a list of x and y. */
function stamp({ left, low, columns, rows }: Grid, marks: Uint8Array, path: number[], reach: number) {
  for (let at = 0; at < path.length; at += 2) {
    const [toX, toY] = [path[at], path[at + 1]];
    const [fromX, fromY] = at === 0 ? [toX, toY] : [path[at - 2], path[at - 1]];
    const steps = Math.max(1, Math.ceil(Math.hypot(toX - fromX, toY - fromY) / CELL_MM));
    for (let step = 1; step <= steps; step += 1) {
      const x = (fromX + ((toX - fromX) * step) / steps - left) / CELL_MM;
      const y = (fromY + ((toY - fromY) * step) / steps - low) / CELL_MM;
      const radius = reach / CELL_MM;
      for (let row = Math.max(0, Math.floor(y - radius)); row <= Math.min(rows - 1, y + radius); row += 1) {
        for (let column = Math.max(0, Math.floor(x - radius)); column <= Math.min(columns - 1, x + radius); column += 1) {
          if (Math.hypot(column + 0.5 - x, row + 0.5 - y) <= radius) {
            marks[row * columns + column] = 1;
          }
        }
      }
    }
  }
}

/**
 * The places one drive left out although it went all the way around them. It has to have worked on
 * the floor around, because a drive that only passes by on both sides says nothing about the middle.
 */
function holesIn({ columns }: Grid, driven: Uint8Array, isFloor: (at: number) => boolean): number[][] {
  const around = (at: number) => [at - 1, at + 1, at - columns, at + columns];
  const seen = new Uint8Array(driven.length);
  const holes: number[][] = [];
  driven.forEach((_, start) => {
    if (seen[start] === 1 || driven[start] === 1 || !isFloor(start)) {
      return;
    }
    const hole = [start];
    seen[start] = 1;
    let isFree = true;
    for (let next = 0; next < hole.length; next += 1) {
      for (const beside of around(hole[next])) {
        if (driven[beside] === 1) {
          continue;
        }
        if (!isFloor(beside)) {
          isFree = false;
        } else if (seen[beside] === 0) {
          seen[beside] = 1;
          hole.push(beside);
        }
      }
    }
    const size = (hole.length * CELL_MM ** 2) / 1e6;
    if (isFree && size >= SMALLEST_M2 && size <= LARGEST_M2 && isWide(hole, columns)) {
      holes.push(hole);
    }
  });
  return holes.filter((hole) => {
    const ring = new Set(hole);
    let edge = hole;
    let [floor, worked] = [0, 0];
    for (let step = 0; step < RING_CELLS; step += 1) {
      edge = edge.flatMap(around).filter((at) => isFloor(at) && !ring.has(at) && ring.add(at));
      floor += edge.length;
      worked += edge.filter((at) => driven[at] === 1).length;
    }
    return worked >= floor * RING_SHARE;
  });
}

/** Whether a square fits in. What is left between two lanes is long and thin. */
function isWide(hole: number[], columns: number): boolean {
  const cells = new Set(hole);
  const steps = Array.from({ length: NARROWEST_CELLS }, (_, step) => step);
  return hole.some((at) => steps.every((down) => steps.every((over) => cells.has(at + down * columns + over))));
}

/** The smallest box around a place, along the walls unless a turned one fits much better. */
function boxAround(cells: Point[], angle: number): Obstacle {
  const boxes = Array.from({ length: TURNS }, (_, at) => {
    const turn = angle + (at * Math.PI) / 2 / TURNS;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const along = cells.map(([x, y]) => x * cos + y * sin).sort((a, b) => a - b);
    const over = cells.map(([x, y]) => y * cos - x * sin).sort((a, b) => a - b);
    const trim = Math.floor(cells.length * 0.02);
    const [from, to] = [along[trim] - CELL_MM / 2, along[along.length - 1 - trim] + CELL_MM / 2];
    const [low, high] = [over[trim] - CELL_MM / 2, over[over.length - 1 - trim] + CELL_MM / 2];
    const corners = ([[from, low], [to, low], [to, high], [from, high]] as Point[]).map(
      ([x, y]): Point => [x * cos - y * sin, x * sin + y * cos],
    );
    return { corners, size: (to - from) * (high - low) };
  });
  const best = boxes.reduce((least, box) => (box.size < least.size ? box : least));
  return boxes[0].size <= best.size * UPRIGHT_SHARE ? boxes[0].corners : best.corners;
}
