import { PerspectiveCamera, Vector3 } from "three";
import type { Pose, Run } from "./types";

export type Bounds = { minX: number; minY: number; maxX: number; maxY: number };
export type Size = { width: number; height: number };
export type Inset = { top: number; bottom: number; side: number };
export type Angle = { turn: number; tilt: number };

/** Robots are drawn one unit in radius, so the floor is measured in robot radii. */
export const UNIT_MM = 170;

const MIN_SPAN_MM = 3000;
const FIT_STEPS = 24;
const FIELD_OF_VIEW = 28;
/** Air around the floor, so that a wall or the base is not cut off. */
const EDGE = 1.6;
const NEAREST = 4;
const FARTHEST = 2000;

/** Covers every run, the robot and the dock, which is always the origin. */
export function floorBounds(runs: Run[], pose: Pose | null): Bounds {
  const bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  const include = (x: number, y: number) => {
    bounds.minX = Math.min(bounds.minX, x);
    bounds.maxX = Math.max(bounds.maxX, x);
    bounds.minY = Math.min(bounds.minY, y);
    bounds.maxY = Math.max(bounds.maxY, y);
  };
  for (const run of runs) {
    for (const segment of run.segments) {
      for (let index = 0; index < segment.length; index += 2) {
        include(segment[index], segment[index + 1]);
      }
    }
  }
  if (pose) {
    include(pose.x, pose.y);
  }
  return bounds;
}

export const boxOf = ({ minX, minY, maxX, maxY }: Bounds): Point[] => [
  [minX, minY],
  [maxX, minY],
  [maxX, maxY],
  [minX, maxY],
];

const AT_DOCK_MM = 300;
const CLEAR_OF_DOCK_MM = 450;
const BASE_REACH_MM = 530;
const BASE_SIDE_MM = 200;
const BLOCKED_MM = 400;

/**
 * The heading in which the base opens. It stands with its back to a wall, so it is square to the
 * walls. Of the four ways left, the robot never drove where the base is, and it leaves forwards.
 */
export function dockHeading(runs: Run[], bounds: Bounds, walls: number): number {
  const leaves = wayOut(runs) ?? middleOf(bounds);
  const fit = (heading: number) =>
    Math.cos(heading - leaves) - Math.min(3, drivenBehind(runs, heading) / BLOCKED_MM);
  return [0, 1, 2, 3]
    .map((quarter) => walls + (quarter * Math.PI) / 2)
    .reduce((best, heading) => (fit(heading) > fit(best) ? heading : best));
}

function wayOut(runs: Run[]): number | null {
  for (const { segments } of [...runs].reverse()) {
    for (const segment of [...segments].reverse()) {
      const points = Array.from({ length: segment.length / 2 }, (_, at) => [segment[at * 2], segment[at * 2 + 1]]);
      for (const way of [[...points].reverse(), points]) {
        const clear = way.find(([x, y]) => Math.hypot(x, y) > CLEAR_OF_DOCK_MM);
        if (clear && Math.hypot(way[0][0], way[0][1]) < AT_DOCK_MM) {
          return Math.atan2(clear[1], clear[0]);
        }
      }
    }
  }
  return null;
}

function middleOf(bounds: Bounds): number {
  const x = bounds.minX + bounds.maxX;
  const y = bounds.minY + bounds.maxY;
  return Math.hypot(x, y) > AT_DOCK_MM ? Math.atan2(y, x) : -Math.PI / 2;
}

/** How far the robot drove, in millimetres, where a base with this heading would stand. */
function drivenBehind(runs: Run[], heading: number): number {
  let driven = 0;
  for (const segment of runs.flatMap((run) => run.segments)) {
    for (let at = 2; at < segment.length; at += 2) {
      const [fromX, fromY, x, y] = segment.slice(at - 2, at + 2);
      const length = Math.hypot(x - fromX, y - fromY);
      const steps = Math.max(1, Math.ceil(length / 40));
      for (let step = 0; step < steps; step += 1) {
        const [overX, overY] = [fromX + ((x - fromX) * step) / steps, fromY + ((y - fromY) * step) / steps];
        const behind = -(overX * Math.cos(heading) + overY * Math.sin(heading));
        const beside = Math.abs(overY * Math.cos(heading) - overX * Math.sin(heading));
        if (behind > UNIT_MM && behind < BASE_REACH_MM && beside < BASE_SIDE_MM) {
          driven += length / steps;
        }
      }
    }
  }
  return driven;
}

type Point = [number, number];
const ROUNDING_MM = 120;
const BEND_STEPS = 4;

/** A path as a person would draw it. A robot turns on the spot, so a bend is rounded a little. */
export function smoothPath(segment: number[]): Point[] {
  const points: Point[] = [[segment[0], segment[1]]];
  for (let at = 2; at < segment.length - 2; at += 2) {
    const corner: Point = [segment[at], segment[at + 1]];
    const towards = (x: number, y: number): Point => {
      const length = Math.hypot(x - corner[0], y - corner[1]);
      const share = length === 0 ? 0 : Math.min(0.5, ROUNDING_MM / length);
      return [corner[0] + (x - corner[0]) * share, corner[1] + (y - corner[1]) * share];
    };
    const from = towards(segment[at - 2], segment[at - 1]);
    const to = towards(segment[at + 2], segment[at + 3]);
    for (let step = 0; step <= BEND_STEPS; step += 1) {
      const share = step / BEND_STEPS;
      const mix = (axis: 0 | 1) =>
        from[axis] * (1 - share) ** 2 + corner[axis] * 2 * share * (1 - share) + to[axis] * share ** 2;
      points.push([mix(0), mix(1)]);
    }
  }
  points.push([segment[segment.length - 2], segment[segment.length - 1]]);
  return points;
}

/** The map has y pointing away from the viewer, the scene has z pointing towards them. */
export function toScene(x: number, y: number): [number, number] {
  return [x / UNIT_MM, -y / UNIT_MM];
}

/** Where the camera looks, in scene units, and from how far away. */
export type Eye = Angle & { x: number; z: number; distance: number };

/** Stands a camera so that the point it looks at is in the middle between toolbar and controls. */
export function standCamera(size: Size, inset: Inset, eye: Eye): PerspectiveCamera {
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, size.width / size.height, 1, FARTHEST);
  camera.setViewOffset(
    size.width,
    size.height,
    0,
    (inset.bottom - inset.top) / 2,
    size.width,
    size.height,
  );
  const center = new Vector3(eye.x, 0, eye.z);
  const away = new Vector3(
    Math.sin(eye.turn) * Math.cos(eye.tilt),
    Math.sin(eye.tilt),
    Math.cos(eye.turn) * Math.cos(eye.tilt),
  );
  camera.position.copy(center).addScaledVector(away, eye.distance);
  camera.lookAt(center);
  camera.near = eye.distance / 20;
  camera.far = eye.distance * 6;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  return camera;
}

/** The floor as the camera has to fit it: a box that is square to the walls. */
export type Extent = { turn: number; x: number; z: number; halfX: number; halfZ: number };

export function extentOf(points: Point[], turn: number): Extent {
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const placed = points.map(([x, y]) => toScene(x, y));
  const over = placed.map(([x, z]) => x * cos - z * sin);
  const down = placed.map(([x, z]) => x * sin + z * cos);
  const [left, right] = [Math.min(...over), Math.max(...over)];
  const [back, front] = [Math.min(...down), Math.max(...down)];
  const [middleX, middleZ] = [(left + right) / 2, (back + front) / 2];
  return {
    turn,
    x: middleX * cos + middleZ * sin,
    z: middleZ * cos - middleX * sin,
    halfX: Math.max(right - left, MIN_SPAN_MM / UNIT_MM) / 2 + EDGE,
    halfZ: Math.max(front - back, MIN_SPAN_MM / UNIT_MM) / 2 + EDGE,
  };
}

/** The view that shows the whole floor between the toolbar and the controls. */
export function wholeFloor(extent: Extent, size: Size, inset: Inset, angle: Angle): Eye {
  const { x, z, halfX, halfZ } = extent;
  const [cos, sin] = [Math.cos(extent.turn), Math.sin(extent.turn)];
  const corners = [-halfX, halfX].flatMap((over) =>
    [-halfZ, halfZ].map((down) => new Vector3(x + over * cos + down * sin, 0, z + down * cos - over * sin)),
  );
  const fits = (distance: number) => {
    const camera = standCamera(size, inset, { ...angle, x, z, distance });
    return corners.every((corner) => {
      const [left, top] = onScreen(camera, size, corner);
      return (
        left >= inset.side &&
        left <= size.width - inset.side &&
        top >= inset.top &&
        top <= size.height - inset.bottom
      );
    });
  };
  let near = NEAREST + Math.hypot(halfX, halfZ);
  let far = FARTHEST;
  for (let step = 0; step < FIT_STEPS; step += 1) {
    const middle = (near + far) / 2;
    if (fits(middle)) {
      far = middle;
    } else {
      near = middle;
    }
  }
  return { ...angle, x, z, distance: far };
}

/** How many pixels a robot radius takes in the middle of the picture. */
export function pixelsPerUnit(size: Size, distance: number): number {
  return size.height / (2 * Math.tan((FIELD_OF_VIEW * Math.PI) / 360) * distance);
}

/** The place on the floor under a pixel, or `null` above the horizon. */
export function floorUnder(
  camera: PerspectiveCamera,
  size: Size,
  left: number,
  top: number,
): [number, number] | null {
  const through = new Vector3((left / size.width) * 2 - 1, 1 - (top / size.height) * 2, 0.5)
    .unproject(camera)
    .sub(camera.position);
  if (through.y >= -0.001) {
    return null;
  }
  const { x, y, z } = camera.position;
  const reach = -y / through.y;
  return [x + through.x * reach, z + through.z * reach];
}

/** Comes closer or moves away while the given place stays where it is in the picture. */
export function zoomAt(eye: Eye, [x, z]: [number, number], distance: number): Eye {
  const share = distance / eye.distance;
  return { ...eye, x: x + (eye.x - x) * share, z: z + (eye.z - z) * share, distance };
}

export function onScreen(camera: PerspectiveCamera, size: Size, point: Vector3): [number, number] {
  const { x, y } = point.clone().project(camera);
  return [((x + 1) / 2) * size.width, ((1 - y) / 2) * size.height];
}

const JUMP_MM = 1500;

/** The pose between two reports. A jump is not a drive, so the robot is put down at the new place. */
export function glide(from: Pose, to: Pose, share: number): Pose {
  if (share >= 1 || Math.hypot(to.x - from.x, to.y - from.y) > JUMP_MM) {
    return to;
  }
  const turn = to.heading - from.heading;
  const shortest = Math.atan2(Math.sin(turn), Math.cos(turn));
  return {
    x: from.x + (to.x - from.x) * share,
    y: from.y + (to.y - from.y) * share,
    heading: from.heading + shortest * share,
  };
}
