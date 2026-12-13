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
  RGFormat,
  ShaderMaterial,
  Vector2,
  Vector4,
} from "three";
import { smoothPath, toScene, UNIT_MM, type Bounds } from "../floorGeometry";
import type { Home, Outline } from "../outline";
import { blur, countPasses } from "../passes";
import type { Pose, Run } from "../types";

/** What the floor is built from. `counted` is the run that is shown. */
export type FloorPlan = {
  counted: Run[];
  home: Home;
  bounds: Bounds;
  walls: boolean;
  driving: boolean;
  live: boolean;
};

/** What changes from one picture of the floor to the next while the plan stays the same. */
export type FloorLight = { dark: boolean; heat: string[];
  heated: boolean; robot: Pose | null };

export type Floor = {
  group: Group;
  ground: Mesh<PlaneGeometry, ShaderMaterial>;
  walls: Mesh<BufferGeometry, ShaderMaterial>;
  tail: [number, number] | null;
};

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
const SHADOW: Spot = [0.55, 0.8];
const COUNT_STEPS = 40;
const HEAT = [0, 1, 2, 3];

const VERTEX = `
varying vec2 spot;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  spot = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FRAGMENT = `
uniform sampler2D driven;
uniform sampler2D passes;
uniform sampler2D home;
uniform vec4 frame;
uniform vec3 ink;
uniform vec3 heat[4];
uniform float heated;
uniform vec2 tail;
uniform vec2 robot;
uniform float following;
uniform float dark;
varying vec2 spot;

float toTail(vec2 at) {
  vec2 lane = robot - tail;
  float along = clamp(dot(at - tail, lane) / max(dot(lane, lane), 0.0001), 0.0, 1.0);
  return length(at - tail - lane * along);
}

vec4 over(vec4 below, vec3 color, float alpha) {
  float total = alpha + below.a * (1.0 - alpha);
  return vec4((color * alpha + below.rgb * below.a * (1.0 - alpha)) / max(total, 0.0001), total);
}

void main() {
  float soft = max(length(fwidth(spot)) * 0.7, 0.001);
  vec2 uv = (spot - frame.xy) / frame.zw;
  vec3 found = texture2D(driven, uv).rgb;
  vec2 house = texture2D(home, uv).rg;
  float near = toTail(spot);
  found.g = max(found.g, following * (1.0 - smoothstep(1.0 - soft, 1.0 + soft, near)));
  found.b = max(found.b, following * (1.0 - smoothstep(0.075 - soft, 0.075 + soft, near)));
  float strip = smoothstep(0.0, 0.4, found.g);
  float line = smoothstep(0.0, 0.4, found.b);
  float hot = smoothstep(0.4, 1.0, found.b);
  float count = clamp(texture2D(passes, uv).r * ${(255 / COUNT_STEPS).toFixed(3)}, 1.0, 4.0);

  vec4 color = vec4(ink, house.r * mix(0.045, 0.07, dark));
  vec3 warm = mix(heat[0], heat[1], clamp(count - 1.0, 0.0, 1.0));
  warm = mix(warm, heat[2], clamp(count - 2.0, 0.0, 1.0));
  warm = mix(warm, heat[3], clamp(count - 3.0, 0.0, 1.0));
  color = over(color, warm, strip * 0.9 * heated);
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
  float strength = shade > 1.0 ? mix(0.78, 0.6, dark) : mix(0.16 + 0.2 * (1.0 - shade), 0.12 + 0.16 * shade, dark);
  gl_FragColor = vec4(mix(paper, ink, strength), 1.0);
}`;

/**
 * The home as an architect's model: a plain floor and low walls cut level, with the cut filled in
 * as on a plan. One run is laid over it as a heatmap, hotter the more often the robot passed.
 * The line it is driving is bright at first and cools down. The step the robot is making right
 * now is drawn live, from `tail`.
 */
export function buildFloor(plan: FloorPlan): Floor {
  const { counted, home, bounds, driving, live } = plan;
  const [left, back] = toScene(bounds.minX, bounds.maxY);
  const [right, front] = toScene(bounds.maxX, bounds.minY);
  const frame = new Vector4(
    left - MARGIN,
    back - MARGIN,
    right - left + MARGIN * 2,
    front - back + MARGIN * 2,
  );
  const tail = live ? tailOf(counted) : null;
  const rings = home.outlines.map(ringOf);
  const bars = home.partitions.map(barOf);
  const ground = new Mesh(
    new PlaneGeometry(frame.z, frame.w),
    new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      uniforms: {
        driven: { value: paintDrives(frame, counted, tail !== null, driving, rings) },
        passes: { value: paintPasses(counted, bounds) },
        home: { value: paintHome(frame, rings, bars, plan.walls) },
        frame: { value: frame },
        ink: { value: new Color() },
        heat: { value: HEAT.map(() => new Color()) },
        tail: { value: new Vector2() },
        robot: { value: new Vector2() },
        heated: { value: 1 },
        following: { value: 0 },
        dark: { value: 0 },
      },
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(frame.x + frame.z / 2, 0, frame.y + frame.w / 2);
  ground.renderOrder = -2;
  const walls = plan.walls ? buildWalls(rings, bars) : buildWalls([], []);
  const group = new Group();
  group.add(ground, walls);
  return { group, ground, walls, tail };
}

/** The inner and the outer edge of a wall, with the corners kept sharp. */
type Ring = { inner: Spot[]; outer: Spot[] };

function ringOf(outline: Outline): Ring {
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
function barOf([from, to]: Home["partitions"][number]): Spot[] {
  const [start, end] = [toScene(...from), toScene(...to)];
  const [x, z] = outwards(start, end).map((part) => (part * INNER_WIDTH) / 2);
  return [
    [start[0] - x, start[1] - z],
    [end[0] - x, end[1] - z],
    [end[0] + x, end[1] + z],
    [start[0] + x, start[1] + z],
  ];
}

/** An outline has the floor on its left on the map, so the other side is outside. */
function outwards(from: Spot, to: Spot): Spot {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
  return [-(to[1] - from[1]) / length, (to[0] - from[0]) / length];
}

function surface(frame: Vector4, detail: number) {
  const scale = Math.min(detail, MAX_PIXELS / Math.max(frame.z, frame.w));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(frame.z * scale);
  canvas.height = Math.ceil(frame.w * scale);
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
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

/** Red is the floor of the home. Green is the soft shadow of its walls. */
function paintHome(frame: Vector4, rings: Ring[], bars: Spot[][], standing: boolean): DataTexture {
  const { canvas, context, clear } = surface(frame, SHADE_DETAIL);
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
  for (const edge of edges) {
    edge.forEach(([x, z], at) => {
      const [toX, toZ] = edge[(at + 1) % edge.length];
      context.beginPath();
      outline(context, [
        [x, z],
        [toX, toZ],
        [toX + SHADOW[0], toZ + SHADOW[1]],
        [x + SHADOW[0], z + SHADOW[1]],
      ]);
      context.fill();
    });
  }
  for (const { inner, outer } of standing ? rings : []) {
    context.beginPath();
    outline(context, inner);
    outline(context, outer);
    context.fill("evenodd");
  }
  const shade = blur(read(), width, height, Math.max(1, Math.round((width / frame.z) * 0.22)));
  const pixels = new Uint8Array(width * height * 2);
  floor.forEach((value, at) => pixels.set([value, shade[at]], at * 2));
  const texture = new DataTexture(pixels, width, height, RGFormat);
  return finish(texture);
}

function finish(texture: DataTexture): DataTexture {
  texture.unpackAlignment = 1;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Green is the strip and blue the line along its middle, which is stronger where fresh. */
function paintDrives(frame: Vector4, counted: Run[], live: boolean, driving: boolean, rings: Ring[]) {
  const { canvas, context } = surface(frame, DETAIL);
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

  const pathOf = (segment: number[]) => smoothPath(segment).map(([x, y]) => toScene(x, y));
  const segments = counted.flatMap((run) => run.segments).filter(isDrawn);
  const paths = segments.map((segment, at) =>
    pathOf(live && at === segments.length - 1 && segment.length > 2 ? segment.slice(0, -2) : segment),
  );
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

/** Sides carry how much light they get, from 0 to 1. The cut on top carries 2. */
function buildWalls(rings: Ring[], bars: Spot[][]): Mesh<BufferGeometry, ShaderMaterial> {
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
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("tone", new Float32BufferAttribute(tones, 1));
  const walls = new Mesh(
    geometry,
    new ShaderMaterial({
      vertexShader: WALL_VERTEX,
      fragmentShader: WALL_FRAGMENT,
      side: DoubleSide,
      uniforms: { ink: { value: new Color() }, paper: { value: new Color() }, dark: { value: 0 } },
    }),
  );
  walls.frustumCulled = false;
  walls.visible = positions.length > 0;
  return walls;
}

export function lightFloor({ ground, walls, tail }: Floor, light: FloorLight) {
  const { uniforms } = ground.material;
  const { robot, dark } = light;
  uniforms.ink.value.setStyle(dark ? "#ffffff" : "#000000", LinearSRGBColorSpace);
  HEAT.forEach((at) => uniforms.heat.value[at].setStyle(light.heat[at], LinearSRGBColorSpace));
  uniforms.dark.value = dark ? 1 : 0;
  uniforms.heated.value = light.heated ? 1 : 0;
  walls.material.uniforms.ink.value.copy(uniforms.ink.value);
  walls.material.uniforms.paper.value.setStyle(dark ? "#1e1e1e" : "#ffffff", LinearSRGBColorSpace);
  walls.material.uniforms.dark.value = uniforms.dark.value;
  uniforms.following.value = 0;
  if (robot) {
    const [x, z] = toScene(robot.x, robot.y);
    uniforms.robot.value.set(x, z);
    if (tail && Math.hypot(x - tail[0], z - tail[1]) < JUMP) {
      uniforms.tail.value.set(...tail);
      uniforms.following.value = 1;
    }
  }
}

export function disposeFloor({ ground, walls }: Floor) {
  ground.material.uniforms.driven.value.dispose();
  ground.material.uniforms.passes.value.dispose();
  ground.material.uniforms.home.value.dispose();
  for (const mesh of [ground, walls]) {
    mesh.material.dispose();
    mesh.geometry.dispose();
  }
}

const isDrawn = (segment: number[]) => segment.length >= 2;

/** The last point the drawing can rely on. The one after it is where the robot is heading. */
function tailOf(runs: Run[]): [number, number] | null {
  const segment = runs.flatMap((run) => run.segments).filter(isDrawn).at(-1);
  if (!segment) {
    return null;
  }
  const at = Math.max(0, segment.length - 4);
  return toScene(segment[at], segment[at + 1]);
}
