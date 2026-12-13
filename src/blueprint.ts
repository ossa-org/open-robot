import { toScene, type Bounds } from "./floorGeometry";
import type { Obstacle } from "./obstacles";
import type { Home } from "./outline";
import { barOf, ringOf } from "./robot/floor";
import type { Threshold } from "./rooms";
import type { Pose } from "./types";

type Point = [number, number];
type Spot = [number, number];

/** What the drawing shows. Everything is in map millimetres, and `angle` is the way the walls run. */
export type Blueprint = {
  home: Home;
  thresholds: Threshold[];
  obstacles: Obstacle[];
  angle: number;
  walls: boolean;
  paths: number[][];
  base: Pose;
  robot: Pose | null;
};

/** The sheet it is drawn on, in pixels. `place` finds a place of the scene, the floor in robot radii. */
export type Sheet = {
  width: number;
  height: number;
  place: (spot: Spot) => Spot;
  under: (pixel: Spot) => Point;
  perMm: number;
  ink: string;
  paper: string;
  font: string;
};

const GRID_STEPS = [100, 500, 1_000, 5_000];
const CLOSEST_LINES = 14;
const DIMENSION_OFF = 24;
const DIMENSION_ROW = 20;
const TICK = 4;
const WALL_MM = 120;
const ROBOT_MM = 170;
const SMALLEST_ROBOT = 8;
const BASE_MM: Point = [140, 180];
const STRAIGHT = 0.95;

export const metres = (length: number) =>
  (length / 1_000).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** A side of the home that has a measure: how far out it lies, and from where to where it runs. */
export type Span = { out: number; from: number; to: number };
/** The four ways a wall can face, each with its measures in order. */
export type Dimensions = { faces: Span[][]; box: { left: number; right: number; low: number; high: number } };

const turn = ([x, y]: Point, by: number): Point => [
  x * Math.cos(by) - y * Math.sin(by),
  x * Math.sin(by) + y * Math.cos(by),
];

/**
 * The lengths of the outer walls, sorted by the way they face: right, up, left and down along the
 * walls. Where one wall hides another from outside, the outer one is measured.
 */
export function dimensionsOf({ outlines }: Home, angle: number): Dimensions {
  const turned = outlines.map((outline) => outline.map((point) => turn(point, -angle)));
  const all = turned.flat();
  const faces: Span[][] = [[], [], [], []];
  for (const outline of turned) {
    outline.forEach((from, at) => {
      const to = outline[(at + 1) % outline.length];
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
      const out: Point = [(to[1] - from[1]) / length, (from[0] - to[0]) / length];
      const face = [out[0], out[1], -out[0], -out[1]].findIndex((share) => share > STRAIGHT);
      if (face >= 0) {
        const axis = face % 2 === 0 ? 0 : 1;
        const along = [from[1 - axis], to[1 - axis]];
        faces[face].push({
          out: from[axis] * (face < 2 ? 1 : -1),
          from: Math.min(...along),
          to: Math.max(...along),
        });
      }
    });
  }
  return {
    faces: faces.map(seenFromOutside),
    box: {
      left: Math.min(...all.map(([x]) => x)),
      right: Math.max(...all.map(([x]) => x)),
      low: Math.min(...all.map(([, y]) => y)),
      high: Math.max(...all.map(([, y]) => y)),
    },
  };
}

function seenFromOutside(spans: Span[]): Span[] {
  const kept: Span[] = [];
  for (const span of [...spans].sort((a, b) => b.out - a.out)) {
    if (kept.every(({ from, to }) => span.to <= from + 1 || span.from >= to - 1)) {
      kept.push(span);
    }
  }
  return kept.sort((a, b) => a.from - b.from);
}

/**
 * Draws the home as a plan on paper: a grid, walls filled in, doors as broken lines, and the
 * length of every outer wall. Lines and letters keep their size at any distance.
 */
export function drawBlueprint(context: CanvasRenderingContext2D, plan: Blueprint, sheet: Sheet) {
  context.save();
  context.fillStyle = sheet.paper;
  context.fillRect(0, 0, sheet.width, sheet.height);
  context.strokeStyle = sheet.ink;
  context.fillStyle = sheet.ink;
  drawGrid(context, plan.angle, sheet);
  drawPaths(context, plan.paths, sheet);
  if (plan.walls && plan.home.outlines.length > 0) {
    drawObstacles(context, plan.obstacles, sheet);
    drawDoors(context, plan.thresholds, sheet);
    drawWalls(context, plan.home, sheet);
    drawDimensions(context, plan, sheet);
  }
  drawBase(context, plan.base, sheet);
  if (plan.robot) {
    drawRobot(context, plan.robot, sheet);
  }
  context.restore();
}

const at = (sheet: Sheet, [x, y]: Point): Spot => sheet.place(toScene(x, y));

/** Runs `paint` with some of the ink, on top of how strong the whole drawing is. */
function faintly(context: CanvasRenderingContext2D, share: number, paint: () => void) {
  const before = context.globalAlpha;
  context.globalAlpha = before * share;
  paint();
  context.globalAlpha = before;
}

function line(context: CanvasRenderingContext2D, spots: Spot[], width: number, dash: number[] = []) {
  context.lineWidth = width;
  context.setLineDash(dash);
  context.beginPath();
  spots.forEach((spot, index) => (index === 0 ? context.moveTo(...spot) : context.lineTo(...spot)));
  context.stroke();
  context.setLineDash([]);
}

/** The area on the sheet in map places along the walls. */
function shownArea(angle: number, { width, height, under }: Sheet): Bounds {
  const corners = ([[0, 0], [width, 0], [width, height], [0, height]] as Spot[]).map((corner) =>
    turn(under(corner), -angle),
  );
  return {
    minX: Math.min(...corners.map(([x]) => x)),
    maxX: Math.max(...corners.map(([x]) => x)),
    minY: Math.min(...corners.map(([, y]) => y)),
    maxY: Math.max(...corners.map(([, y]) => y)),
  };
}

function drawGrid(context: CanvasRenderingContext2D, angle: number, sheet: Sheet) {
  const { minX, maxX, minY, maxY } = shownArea(angle, sheet);
  const first = GRID_STEPS.findIndex((step) => step * sheet.perMm >= CLOSEST_LINES);
  const steps = first < 0 ? GRID_STEPS.slice(-1) : GRID_STEPS.slice(first, first + 2);
  steps.forEach((step, level) =>
    faintly(context, level === 0 ? 0.06 : 0.1, () => {
      for (let x = Math.ceil(minX / step) * step; x <= maxX; x += step) {
        line(context, [at(sheet, turn([x, minY], angle)), at(sheet, turn([x, maxY], angle))], 1);
      }
      for (let y = Math.ceil(minY / step) * step; y <= maxY; y += step) {
        line(context, [at(sheet, turn([minX, y], angle)), at(sheet, turn([maxX, y], angle))], 1);
      }
    }),
  );
}

function drawPaths(context: CanvasRenderingContext2D, paths: number[][], sheet: Sheet) {
  context.lineJoin = "round";
  faintly(context, 0.32, () => {
    for (const path of paths) {
      const spots = Array.from({ length: path.length / 2 }, (_, index) =>
        at(sheet, [path[index * 2], path[index * 2 + 1]]),
      );
      line(context, spots, 1);
    }
  });
  context.lineJoin = "miter";
}

function trace(context: CanvasRenderingContext2D, spots: Spot[]) {
  spots.forEach((spot, index) => (index === 0 ? context.moveTo(...spot) : context.lineTo(...spot)));
  context.closePath();
}

function drawWalls(context: CanvasRenderingContext2D, home: Home, sheet: Sheet) {
  context.beginPath();
  for (const { inner, outer } of home.outlines.map(ringOf)) {
    trace(context, inner.map(sheet.place));
    trace(context, outer.map(sheet.place));
  }
  context.fill("evenodd");
  for (const bar of home.partitions.map(barOf)) {
    context.beginPath();
    trace(context, bar.map(sheet.place));
    context.fill();
  }
}

/** Things that can be moved are thin lines, so they do not look like walls. */
function drawObstacles(context: CanvasRenderingContext2D, obstacles: Obstacle[], sheet: Sheet) {
  for (const obstacle of obstacles) {
    const spots = obstacle.map((corner) => at(sheet, corner));
    const side = Math.min(...spots.map(([x, y], index) => Math.hypot(spots[(index + 1) % 4][0] - x, spots[(index + 1) % 4][1] - y)));
    const [first, last] = [spots[0], spots[spots.length - 1]];
    context.beginPath();
    context.moveTo((first[0] + last[0]) / 2, (first[1] + last[1]) / 2);
    spots.forEach((spot, index) => context.arcTo(...spot, ...spots[(index + 1) % spots.length], side / 6));
    context.closePath();
    faintly(context, 0.07, () => context.fill());
    context.lineWidth = 1;
    faintly(context, 0.6, () => context.stroke());
  }
}

/** A short line across each side of an opening, and a broken one between them. */
function drawDoors(context: CanvasRenderingContext2D, thresholds: Threshold[], sheet: Sheet) {
  for (const threshold of thresholds) {
    const [from, to] = threshold.map((end) => at(sheet, end));
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const half = (WALL_MM / 2) * sheet.perMm;
    const [overX, overY] = [(-(to[1] - from[1]) / length) * half, ((to[0] - from[0]) / length) * half];
    faintly(context, 0.6, () => {
      line(context, [from, to], 1, [5, 4]);
      for (const [x, y] of [from, to]) {
        line(context, [[x - overX, y - overY], [x + overX, y + overY]], 1);
      }
    });
  }
}

function drawDimensions(context: CanvasRenderingContext2D, { home, angle }: Blueprint, sheet: Sheet) {
  const { faces, box } = dimensionsOf(home, angle);
  const edges = [box.right, box.high, box.left, box.low];
  context.font = sheet.font;
  context.textAlign = "center";
  context.textBaseline = "middle";
  faces.forEach((spans, face) => {
    const sign = face < 2 ? 1 : -1;
    const row = (index: number) =>
      edges[face] + sign * (WALL_MM + (DIMENSION_OFF + DIMENSION_ROW * index) / sheet.perMm);
    const spot = (along: number, out: number) =>
      at(sheet, turn(face % 2 === 0 ? [out, along] : [along, out], angle));
    for (const { from, to, out } of spans) {
      for (const end of [from, to]) {
        faintly(context, 0.22, () => line(context, [spot(end, out * sign + sign * WALL_MM), spot(end, row(0))], 1));
      }
      measure(context, spot(from, row(0)), spot(to, row(0)), metres(to - from), sheet);
    }
    if (spans.length > 1 && face > 0 && face < 3) {
      const [from, to] = [spans[0].from, spans[spans.length - 1].to];
      measure(context, spot(from, row(1)), spot(to, row(1)), metres(to - from), sheet);
    }
  });
}

/** A line with a slanted tick at both ends and its length in the middle, left out where it does not fit. */
function measure(context: CanvasRenderingContext2D, from: Spot, to: Spot, text: string, { paper, ink }: Sheet) {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  faintly(context, 0.55, () => {
    line(context, [from, to], 1);
    for (const [x, y] of [from, to]) {
      line(context, [[x - TICK, y + TICK], [x + TICK, y - TICK]], 1.5);
    }
  });
  const room = context.measureText(text).width + 10;
  if (room + TICK * 2 > length) {
    return;
  }
  const slope = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const upright = slope > Math.PI / 2 - 0.01 ? slope - Math.PI : slope <= -Math.PI / 2 - 0.01 ? slope + Math.PI : slope;
  context.save();
  context.translate((from[0] + to[0]) / 2, (from[1] + to[1]) / 2);
  context.rotate(upright);
  context.fillStyle = paper;
  context.fillRect(-room / 2, -7, room, 14);
  context.fillStyle = ink;
  faintly(context, 0.75, () => context.fillText(text, 0, 0.5));
  context.restore();
}

/** The base opens the way its heading points, with its back to the wall. */
function drawBase(context: CanvasRenderingContext2D, { x, y, heading }: Pose, sheet: Sheet) {
  const [deep, wide] = BASE_MM;
  const corners = ([[-ROBOT_MM - deep, -wide], [-ROBOT_MM, -wide], [-ROBOT_MM, wide], [-ROBOT_MM - deep, wide]] as Point[])
    .map((corner) => turn(corner, heading))
    .map(([overX, overY]) => at(sheet, [x + overX, y + overY]));
  filled(context, () => trace(context, corners), sheet);
  faintly(context, 0.6, () => line(context, [corners[0], corners[2]], 1));
}

function drawRobot(context: CanvasRenderingContext2D, { x, y, heading }: Pose, sheet: Sheet) {
  const [left, top] = at(sheet, [x, y]);
  const radius = Math.max(SMALLEST_ROBOT, ROBOT_MM * sheet.perMm);
  const [aheadX, aheadY] = at(sheet, [x + Math.cos(heading) * ROBOT_MM, y + Math.sin(heading) * ROBOT_MM]);
  const ahead = Math.hypot(aheadX - left, aheadY - top) || 1;
  filled(context, () => context.arc(left, top, radius, 0, Math.PI * 2), sheet);
  line(context, [[left, top], [left + ((aheadX - left) / ahead) * radius, top + ((aheadY - top) / ahead) * radius]], 1.5);
}

function filled(context: CanvasRenderingContext2D, shape: () => void, { paper, ink }: Sheet) {
  context.beginPath();
  shape();
  context.fillStyle = paper;
  context.fill();
  context.lineWidth = 1.5;
  context.stroke();
  context.fillStyle = ink;
}

/** The longest round length that fits into a bar of this many pixels. */
export function scaleBar(perMm: number, widest: number): { length: number; pixels: number } {
  const fitting = [10_000, 5_000, 2_000, 1_000, 500, 200, 100].find((length) => length * perMm <= widest) ?? 100;
  return { length: fitting, pixels: fitting * perMm };
}
