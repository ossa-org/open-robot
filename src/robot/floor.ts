import {
  BufferGeometry,
  CanvasTexture,
  Color,
  DataTexture,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LinearFilter,
  LinearSRGBColorSpace,
  Mesh,
  PlaneGeometry,
  RedFormat,
  RGBAFormat,
  ShaderMaterial,
  type Texture,
  Vector2,
  Vector4,
} from "three";
import { smoothPath, toScene, UNIT_MM, type Bounds } from "../floorGeometry";
import type { Obstacle } from "../obstacles";
import type { Home, Outline } from "../outline";
import { blur, countPasses } from "../passes";
import type { Threshold } from "../rooms";
import type { Pose, Run } from "../types";

/** What the floor is painted from. `counted` is the run that is shown, as far as it is painted. */
export type FloorPlan = {
  counted: Run[];
  home: Home;
  thresholds: Threshold[];
  obstacles: Obstacle[];
  bounds: Bounds;
  walls: boolean;
  driving: boolean;
};

/** What changes from one picture of the floor to the next while the plan stays the same. */
export type FloorLight = {
  dark: boolean;
  heat: string[];
  heated: boolean;
  robot: Pose | null;
  lane: number[][];
};

export type Floor = {
  group: Group;
  ground: Mesh<PlaneGeometry, ShaderMaterial>;
  walls: Mesh<BufferGeometry, ShaderMaterial>;
  canvas: HTMLCanvasElement;
  rings: Ring[];
  plan: FloorPlan | null;
};

/** The longest drive that is drawn live. Painting is slow, so it waits until this much is new. */
export const LANE_POINTS = 12;

type Spot = [number, number];

const ROBOT_WIDTH = 2;
const LINE_WIDTH = 0.15;
const DETAIL = 24;
const SHADE_DETAIL = 8;
const MAX_PIXELS = 2048;
const MARGIN = 5;
const JUMP = 9;
const FRESH = 45;
const WALL_HEIGHT = 1;
const WALL_WIDTH = 0.7;
const INNER_WIDTH = 0.55;
const BLOCK_HEIGHT = 0.5;
const BLOCK_EDGE = 0.1;
const BLOCK_CORNER = 0.45;
const CORNER_STEPS = 6;
const SHADOW: Spot = [0.55, 0.8];
const COUNT_STEPS = 40;
const THRESHOLD_WIDTH = 0.22;
const THRESHOLD_DASH = [0.7, 0.7];
const HEAT = [0, 1, 2, 3];

const VERTEX = `
varying vec2 spot;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  spot = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FRAGMENT = `
#define LANE_SPOTS ${LANE_POINTS + 1}
uniform sampler2D driven;
uniform sampler2D passes;
uniform sampler2D home;
uniform vec4 frame;
uniform vec3 ink;
uniform vec3 heat[4];
uniform float heated;
uniform vec2 lane[LANE_SPOTS];
uniform float following;
uniform float dark;
varying vec2 spot;

float toLane(vec2 at) {
  float nearest = 1000.0;
  for (int step = 1; step < LANE_SPOTS; step += 1) {
    vec2 from = lane[step - 1];
    vec2 way = lane[step] - from;
    float along = clamp(dot(at - from, way) / max(dot(way, way), 0.0001), 0.0, 1.0);
    nearest = min(nearest, length(at - from - way * along));
  }
  return nearest;
}

vec4 over(vec4 below, vec3 color, float alpha) {
  float total = alpha + below.a * (1.0 - alpha);
  return vec4((color * alpha + below.rgb * below.a * (1.0 - alpha)) / max(total, 0.0001), total);
}

void main() {
  float soft = max(length(fwidth(spot)) * 0.7, 0.001);
  vec2 uv = (spot - frame.xy) / frame.zw;
  vec3 found = texture2D(driven, uv).rgb;
  vec3 house = texture2D(home, uv).rgb;
  if (following > 0.0) {
    float near = toLane(spot);
    found.g = max(found.g, house.r * (1.0 - smoothstep(1.0 - soft, 1.0 + soft, near)));
    found.b = max(found.b, 1.0 - smoothstep(0.075 - soft, 0.075 + soft, near));
  }
  float strip = smoothstep(0.0, 0.4, found.g);
  float line = smoothstep(0.0, 0.4, found.b);
  float hot = smoothstep(0.4, 1.0, found.b);
  float count = clamp(texture2D(passes, uv).r * ${(255 / COUNT_STEPS).toFixed(3)}, 1.0, 4.0);

  vec4 color = vec4(ink, house.r * mix(0.045, 0.07, dark));
  vec3 warm = mix(heat[0], heat[1], clamp(count - 1.0, 0.0, 1.0));
  warm = mix(warm, heat[2], clamp(count - 2.0, 0.0, 1.0));
  warm = mix(warm, heat[3], clamp(count - 3.0, 0.0, 1.0));
  color = over(color, warm, strip * 0.9 * heated);
  color = over(color, ink, house.b * 0.55);
  color = over(color, ink, line * mix(0.18, 0.95, hot));
  color = over(color, vec3(0.0), house.g * mix(0.2, 0.5, dark));
  gl_FragColor = color;
}`;

const WALL_VERTEX = `
attribute float tone;
varying float shade;
void main() {
  shade = tone;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const WALL_FRAGMENT = `
uniform vec3 ink;
uniform vec3 paper;
uniform float dark;
varying float shade;
void main() {
  float strength = shade > 2.5 ? mix(0.24, 0.3, dark) : shade > 1.0 ? mix(0.78, 0.6, dark) : mix(0.16 + 0.2 * (1.0 - shade), 0.12 + 0.16 * shade, dark);
  gl_FragColor = vec4(mix(paper, ink, strength), 1.0);
}`;

/**
 * The home as an architect's model: a plain floor and low walls cut level, with the cut filled in
 * as on a plan. One run is laid over it as a heatmap, hotter the more often the robot passed.
 * The line it is driving is bright at first and cools down. The newest part of it is drawn live.
 */
export function buildFloor(): Floor {
  const uniforms = {
    driven: { value: null },
    passes: { value: null },
    home: { value: null },
    frame: { value: new Vector4() },
    ink: { value: new Color() },
    heat: { value: HEAT.map(() => new Color()) },
    lane: { value: Array.from({ length: LANE_POINTS + 1 }, () => new Vector2()) },
    heated: { value: 1 },
    following: { value: 0 },
    dark: { value: 0 },
  };
  const ground = new Mesh(
    new PlaneGeometry(1, 1),
    new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      uniforms,
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.renderOrder = -2;
  const walls = buildWalls();
  const group = new Group();
  group.add(ground, walls);
  return { group, ground, walls, canvas: document.createElement("canvas"), rings: [], plan: null };
}

/** Paints what changed since the last plan and leaves the rest as it is. */
export function paintFloor(floor: Floor, plan: FloorPlan) {
  const before = floor.plan;
  const { uniforms } = floor.ground.material;
  const { minX, minY, maxX, maxY } = plan.bounds;
  const isSameFrame =
    before !== null &&
    before.bounds.minX === minX &&
    before.bounds.minY === minY &&
    before.bounds.maxX === maxX &&
    before.bounds.maxY === maxY;
  const frame: Vector4 = uniforms.frame.value;
  if (!isSameFrame) {
    const [left, back] = toScene(minX, maxY);
    const [right, front] = toScene(maxX, minY);
    frame.set(left - MARGIN, back - MARGIN, right - left + MARGIN * 2, front - back + MARGIN * 2);
    floor.ground.scale.set(frame.z, frame.w, 1);
    floor.ground.position.set(frame.x + frame.z / 2, 0, frame.y + frame.w / 2);
  }
  if (!isSameFrame || before.home !== plan.home || before.thresholds !== plan.thresholds || before.obstacles !== plan.obstacles || before.walls !== plan.walls) {
    floor.rings = plan.home.outlines.map(ringOf);
    const bars = plan.home.partitions.map(barOf);
    const blocks = plan.walls ? plan.obstacles.map(blockOf) : [];
    replace(uniforms.home, paintHome(frame, floor.rings, bars, blocks, plan.walls ? plan.thresholds : [], plan.walls));
    raiseWalls(floor.walls, plan.walls ? floor.rings : [], plan.walls ? bars : [], blocks);
  }
  replace(uniforms.driven, paintDrives(floor.canvas, frame, plan.counted, plan.driving, floor.rings));
  replace(uniforms.passes, paintPasses(plan.counted, plan.bounds));
  floor.plan = plan;
}

function replace(uniform: { value: Texture | null }, texture: Texture) {
  uniform.value?.dispose();
  uniform.value = texture;
}

/** The inner and the outer edge of a wall, with the corners kept sharp. */
type Ring = { inner: Spot[]; outer: Spot[] };

export function ringOf(outline: Outline): Ring {
  const inner = outline.map(([x, y]) => toScene(x, y));
  const outer = inner.map((corner, at): Spot => {
    const before = outwards(inner[(at + inner.length - 1) % inner.length], corner);
    const after = outwards(corner, inner[(at + 1) % inner.length]);
    const sum = [before[0] + after[0], before[1] + after[1]];
    const reach = WALL_WIDTH / Math.max(0.3, (sum[0] ** 2 + sum[1] ** 2) / 2);
    return [corner[0] + sum[0] * reach, corner[1] + sum[1] * reach];
  });
  return { inner, outer };
}

/** The four corners of an inner wall, seen from above. */
export function barOf([from, to]: Home["partitions"][number]): Spot[] {
  const [start, end] = [toScene(...from), toScene(...to)];
  const [x, z] = outwards(start, end).map((part) => (part * INNER_WIDTH) / 2);
  return [
    [start[0] - x, start[1] - z],
    [end[0] - x, end[1] - z],
    [end[0] + x, end[1] + z],
    [start[0] + x, start[1] + z],
  ];
}

/** The edge of an obstacle seen from above, with round corners, at the floor and on top. */
type Block = { low: Spot[]; high: Spot[] };

function blockOf(obstacle: Obstacle): Block {
  const corners = obstacle.map(([x, y]) => toScene(x, y));
  const sides = corners.map((from, at) => Math.hypot(corners[(at + 1) % 4][0] - from[0], corners[(at + 1) % 4][1] - from[1]));
  const radius = Math.min(BLOCK_CORNER, ...sides.map((side) => side / 2.5));
  const rounded = (inset: number) =>
    corners.flatMap((corner, at): Spot[] => {
      const before = outwards(corners[(at + corners.length - 1) % corners.length], corner);
      const after = outwards(corner, corners[(at + 1) % corners.length]);
      const middle: Spot = [corner[0] - (before[0] + after[0]) * radius, corner[1] - (before[1] + after[1]) * radius];
      return Array.from({ length: CORNER_STEPS + 1 }, (_, step) => {
        const turn = (step / CORNER_STEPS) * (Math.PI / 2);
        const [a, b] = [Math.cos(turn) * (radius - inset), Math.sin(turn) * (radius - inset)];
        return [middle[0] + before[0] * a + after[0] * b, middle[1] + before[1] * a + after[1] * b];
      });
    });
  return { low: rounded(0), high: rounded(Math.min(BLOCK_EDGE, radius / 2)) };
}

/** An outline has the floor on its left on the map, so the other side is outside. */
function outwards(from: Spot, to: Spot): Spot {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  return [-(to[1] - from[1]) / length, (to[0] - from[0]) / length];
}

function surface(canvas: HTMLCanvasElement, frame: Vector4, detail: number, isRead: boolean) {
  const scale = Math.min(detail, MAX_PIXELS / Math.max(frame.z, frame.w));
  canvas.width = Math.ceil(frame.z * scale);
  canvas.height = Math.ceil(frame.w * scale);
  const context = canvas.getContext("2d", { willReadFrequently: isRead })!;
  const clear = () => {
    context.resetTransform();
    context.fillStyle = "#000";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(canvas.width / frame.z, 0, 0, canvas.height / frame.w, 0, 0);
    context.translate(-frame.x, -frame.y);
    context.fillStyle = "#fff";
  };
  clear();
  return { canvas, context, clear };
}

function outline(context: CanvasRenderingContext2D, spots: Spot[]) {
  spots.forEach((spot, at) => (at === 0 ? context.moveTo(...spot) : context.lineTo(...spot)));
  context.closePath();
}

/** Red is the floor of the home, green the soft shadow of its walls, blue where rooms meet. */
function paintHome(frame: Vector4, rings: Ring[], bars: Spot[][], blocks: Block[], thresholds: Threshold[], standing: boolean): DataTexture {
  const { canvas, context, clear } = surface(document.createElement("canvas"), frame, SHADE_DETAIL, true);
  const { width, height } = canvas;
  const read = () => {
    const { data } = context.getImageData(0, 0, width, height);
    return Uint8Array.from({ length: width * height }, (_, at) => data[at * 4]);
  };
  for (const { inner, outer } of rings) {
    context.beginPath();
    outline(context, standing ? outer : inner);
    context.fill();
  }
  const floor = read();
  clear();
  const edges = standing ? [...rings.flatMap(({ inner, outer }) => [inner, outer]), ...bars] : [];
  const cast = (edge: Spot[], share: number) => {
    edge.forEach(([x, z], at) => {
      const [toX, toZ] = edge[(at + 1) % edge.length];
      context.beginPath();
      outline(context, [
        [x, z],
        [toX, toZ],
        [toX + SHADOW[0] * share, toZ + SHADOW[1] * share],
        [x + SHADOW[0] * share, z + SHADOW[1] * share],
      ]);
      context.fill();
    });
  };
  edges.forEach((edge) => cast(edge, 1));
  for (const { low } of blocks) {
    cast(low, BLOCK_HEIGHT);
    context.beginPath();
    outline(context, low);
    context.fill();
  }
  for (const { inner, outer } of standing ? rings : []) {
    context.beginPath();
    outline(context, inner);
    outline(context, outer);
    context.fill("evenodd");
  }
  const shade = blur(read(), width, height, Math.max(1, Math.round((width / frame.z) * 0.22)));
  clear();
  context.strokeStyle = "#fff";
  context.lineWidth = THRESHOLD_WIDTH;
  context.setLineDash(THRESHOLD_DASH);
  for (const [from, to] of thresholds) {
    context.beginPath();
    context.moveTo(...toScene(...from));
    context.lineTo(...toScene(...to));
    context.stroke();
  }
  const edge = read();
  const pixels = new Uint8Array(width * height * 4);
  floor.forEach((value, at) => pixels.set([value, shade[at], edge[at], 255], at * 4));
  return finish(new DataTexture(pixels, width, height, RGBAFormat));
}

function finish(texture: DataTexture): DataTexture {
  texture.unpackAlignment = 1;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Green is the strip and blue the line along its middle, which is stronger where fresh. */
function paintDrives(
  canvas: HTMLCanvasElement,
  frame: Vector4,
  counted: Run[],
  driving: boolean,
  rings: Ring[],
): CanvasTexture {
  const { context } = surface(canvas, frame, DETAIL, false);
  if (rings.length > 0) {
    context.beginPath();
    rings.forEach(({ inner }) => outline(context, inner));
    context.clip();
  }
  context.globalCompositeOperation = "lighten";
  context.lineCap = "round";
  context.lineJoin = "round";
  const stroke = (points: [number, number][], color: string, width: number) => {
    context.strokeStyle = color;
    context.lineWidth = width;
    context.beginPath();
    context.moveTo(...points[0]);
    points.forEach((point) => context.lineTo(...point));
    context.stroke();
  };

  const paths = counted
    .flatMap((run) => run.segments)
    .filter((segment) => segment.length >= 2)
    .map((segment) => smoothPath(segment).map(([x, y]) => toScene(x, y)));
  for (const path of paths) {
    stroke(path, "rgb(0 102 0)", ROBOT_WIDTH);
    if (driving) {
      stroke(path, "rgb(0 0 102)", LINE_WIDTH);
    }
  }
  if (driving) {
    let travelled = 0;
    for (const path of paths.reverse()) {
      for (let at = path.length - 1; at > 0 && travelled < FRESH; at -= 1) {
        const piece = [path[at], path[at - 1]];
        const level = Math.round(102 + 153 * (1 - travelled / FRESH));
        stroke(piece, `rgb(0 0 ${level})`, LINE_WIDTH);
        travelled += Math.hypot(piece[0][0] - piece[1][0], piece[0][1] - piece[1][1]);
      }
    }
  }
  const texture = new CanvasTexture(canvas);
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  return texture;
}

function paintPasses(runs: Run[], bounds: Bounds): DataTexture {
  const margin = MARGIN * UNIT_MM;
  const { columns, rows, counts } = countPasses(runs, {
    minX: bounds.minX - margin,
    minY: bounds.minY - margin,
    maxX: bounds.maxX + margin,
    maxY: bounds.maxY + margin,
  });
  const stepped = counts.map((count) => Math.min(count, 5) * COUNT_STEPS);
  return finish(new DataTexture(blur(stepped, columns, rows, 2), columns, rows, RedFormat));
}

/** Sides carry how much light they get, from 0 to 1. The cut on top carries 2, the top of an obstacle 3. */
function raiseWalls(walls: Floor["walls"], rings: Ring[], bars: Spot[][], blocks: Block[]) {
  const positions: number[] = [];
  const tones: number[] = [];
  const quad = (tone: number, ...[a, b, c, d]: [number, number, number][]) => {
    positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    tones.push(tone, tone, tone, tone, tone, tone);
  };
  const high = ([x, z]: Spot): [number, number, number] => [x, WALL_HEIGHT, z];
  const low = ([x, z]: Spot): [number, number, number] => [x, 0, z];
  const sun = Math.hypot(...SHADOW);
  for (const { inner, outer } of rings) {
    inner.forEach((from, at) => {
      const next = (at + 1) % inner.length;
      const [x, z] = outwards(from, inner[next]);
      const lit = (x * SHADOW[0] + z * SHADOW[1]) / sun;
      quad(2, high(from), high(inner[next]), high(outer[next]), high(outer[at]));
      quad(0.5 + lit / 2, low(from), low(inner[next]), high(inner[next]), high(from));
      quad(0.5 - lit / 2, low(outer[at]), low(outer[next]), high(outer[next]), high(outer[at]));
    });
  }
  for (const bar of bars) {
    const [a, b, c, d] = bar;
    quad(2, high(a), high(b), high(c), high(d));
    bar.forEach((from, at) => {
      const to = bar[(at + 1) % bar.length];
      const [x, z] = outwards(from, to);
      quad(0.5 - (x * SHADOW[0] + z * SHADOW[1]) / sun / 2, low(from), low(to), high(to), high(from));
    });
  }
  for (const { low: foot, high: top } of blocks) {
    const lift = ([x, z]: Spot, height: number): [number, number, number] => [x, height, z];
    const middle: Spot = [0, 1].map((axis) => top.reduce((sum, spot) => sum + spot[axis], 0) / top.length) as Spot;
    foot.forEach((from, at) => {
      const next = (at + 1) % foot.length;
      const [x, z] = outwards(from, foot[next]);
      const light = 0.5 - (x * SHADOW[0] + z * SHADOW[1]) / sun / 2;
      const brim = BLOCK_HEIGHT - BLOCK_EDGE;
      quad(light, lift(from, 0), lift(foot[next], 0), lift(foot[next], brim), lift(from, brim));
      quad((light + 1) / 2, lift(from, brim), lift(foot[next], brim), lift(top[next], BLOCK_HEIGHT), lift(top[at], BLOCK_HEIGHT));
      quad(3, lift(top[at], BLOCK_HEIGHT), lift(top[next], BLOCK_HEIGHT), lift(middle, BLOCK_HEIGHT), lift(middle, BLOCK_HEIGHT));
    });
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("tone", new Float32BufferAttribute(tones, 1));
  walls.geometry.dispose();
  walls.geometry = geometry;
  walls.visible = positions.length > 0;
}

function buildWalls(): Floor["walls"] {
  const walls = new Mesh(
    new BufferGeometry(),
    new ShaderMaterial({
      vertexShader: WALL_VERTEX,
      fragmentShader: WALL_FRAGMENT,
      side: DoubleSide,
      uniforms: { ink: { value: new Color() }, paper: { value: new Color() }, dark: { value: 0 } },
    }),
  );
  walls.frustumCulled = false;
  walls.visible = false;
  return walls;
}

export function lightFloor({ ground, walls }: Floor, light: FloorLight) {
  const { uniforms } = ground.material;
  const { robot, dark } = light;
  uniforms.ink.value.setStyle(dark ? "#ffffff" : "#000000", LinearSRGBColorSpace);
  HEAT.forEach((at) => uniforms.heat.value[at].setStyle(light.heat[at], LinearSRGBColorSpace));
  uniforms.dark.value = dark ? 1 : 0;
  uniforms.heated.value = light.heated ? 1 : 0;
  walls.material.uniforms.ink.value.copy(uniforms.ink.value);
  walls.material.uniforms.paper.value.setStyle(dark ? "#1e1e1e" : "#ffffff", LinearSRGBColorSpace);
  walls.material.uniforms.dark.value = uniforms.dark.value;
  const spots = light.lane.map(([x, y]) => toScene(x, y));
  const last = spots.at(-1);
  const here = robot ? toScene(robot.x, robot.y) : null;
  const end = last && here && Math.hypot(here[0] - last[0], here[1] - last[1]) < JUMP ? here : last;
  uniforms.following.value = end ? 1 : 0;
  if (end) {
    uniforms.lane.value.forEach((spot: Vector2, at: number) => spot.set(...(spots[at] ?? end)));
  }
}

export function disposeFloor({ ground, walls }: Floor) {
  const { driven, passes, home } = ground.material.uniforms;
  for (const texture of [driven, passes, home]) {
    texture.value?.dispose();
  }
  for (const mesh of [ground, walls]) {
    mesh.material.dispose();
    mesh.geometry.dispose();
  }
}
