import {
  ACESFilmicToneMapping,
  DirectionalLight,
  NoToneMapping,
  PerspectiveCamera,
  Plane,
  PMREMGenerator,
  Scene,
  type ShaderMaterial,
  type Texture,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { reportProblem } from "../api";
import { buildRobot, type RobotModel } from "./build";
import { buildGhost, frontOf, lightGhost, type Loading } from "./ghost";
import { breath, buildGround, type Ground, layGround } from "./ground";
import { buildDock, type DockKind, type DockModel } from "./dock";
import { type Floor, type FloorLight, lightFloor } from "./floor";
import type { Look } from "./looks";

/** How a robot is lit: the colour around its button, and more light in a dark window. */
export type Lighting = { light: string; dark: boolean };

/** Portraits that show the floor are taken from further back, by this much. */
export const FLOOR_ROOM = 1.9;

export type Portrait = Lighting & {
  pixels: number;
  turn: number;
  ground: Ground | null;
  loading: Loading | null;
};

type Place = { x: number; y: number; z: number; turn: number; scale: number };

export type Landscape = Lighting & {
  floor: Floor;
  floorLight: FloorLight;
  dock: { kind: DockKind; turn: number; scale: number };
  camera: PerspectiveCamera;
  width: number;
  height: number;
  robot: Place | null;
};

type Studio = {
  renderer: WebGLRenderer;
  robots: Map<string, RobotModel>;
  docks: Map<DockKind, DockModel>;
  portrait: Scene;
  landscape: Scene;
  key: DirectionalLight;
  ground: ReturnType<typeof buildGround>;
  ghost: ShaderMaterial;
};

const side = new PerspectiveCamera(24, 1, 0.1, 20);
side.position.set(0, 4.1, 4.9);
side.lookAt(0, 0.14, 0);

const finished = new Plane(new Vector3(0, 0, -1), 0);

let studio: Studio | null | undefined;

function open(): Studio | null {
  try {
    const renderer = new WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(1);
    const room = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.03).texture;
    const key = new DirectionalLight("#ffffff", 1.5);
    return {
      renderer,
      robots: new Map(),
      docks: new Map(),
      portrait: lit(room),
      landscape: lit(room),
      key,
      ground: buildGround(),
      ghost: buildGhost(),
    };
  } catch (error) {
    reportProblem(error);
    return null;
  }
}

function lit(room: Texture): Scene {
  const scene = new Scene();
  scene.environment = room;
  return scene;
}

function enter(look: Look, scene: Scene, lighting: Lighting): RobotModel {
  const { robots, key } = studio!;
  let robot = robots.get(look.id);
  if (!robot) {
    robot = buildRobot(look);
    robots.set(look.id, robot);
  }
  for (const other of robots.values()) {
    other.group.removeFromParent();
  }
  scene.add(robot.group, key);
  scene.environmentIntensity = lighting.dark ? 0.6 : 0.36;
  robot.light.color.set(lighting.light);
  return robot;
}

/**
 * Takes a picture of a robot. The canvas is shared, so copy from it before the next shot.
 * Returns `null` where the system has no WebGL.
 */
export function photograph(look: Look, shot: Portrait): HTMLCanvasElement | null {
  studio = studio === undefined ? open() : studio;
  if (!studio) {
    return null;
  }
  const { renderer, portrait, key, ground, ghost } = studio;
  const robot = enter(look, portrait, shot);
  key.position.set(0, 5, -1.5);
  robot.shadow.visible = true;
  robot.group.position.set(0, 0, 0);
  robot.group.rotation.y = shot.turn;
  robot.group.scale.setScalar(robot.scale);
  if (shot.ground) {
    robot.light.color.multiplyScalar(1 - shot.ground.asleep * 0.8 * (1 - breath(shot.ground.clock)));
    layGround(ground, shot.ground, shot.dark);
    robot.group.add(ground);
  }
  side.zoom = shot.ground ? 1 / FLOOR_ROOM : 1;
  side.updateProjectionMatrix();
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.setSize(shot.pixels, shot.pixels, false);
  const loading = shot.loading && shot.loading.shown < 1 ? shot.loading : null;
  if (loading) {
    finished.constant = frontOf(loading);
    renderer.clippingPlanes = [finished];
  }
  renderer.render(portrait, side);
  renderer.clippingPlanes = [];
  ground.removeFromParent();
  if (loading) {
    lightGhost(ghost, loading, shot.dark);
    robot.shadow.visible = false;
    portrait.overrideMaterial = ghost;
    renderer.autoClear = false;
    renderer.render(portrait, side);
    renderer.autoClear = true;
    portrait.overrideMaterial = null;
  }
  return renderer.domElement;
}

/** Takes a picture of the floor with the robot on it, under the same rules. */
export function photographFloor(look: Look, shot: Landscape): HTMLCanvasElement | null {
  studio = studio === undefined ? open() : studio;
  if (!studio) {
    return null;
  }
  const { renderer, landscape, key, docks } = studio;
  const robot = enter(look, landscape, shot);
  landscape.environmentIntensity = shot.dark ? 1.2 : 0.36;
  key.position.set(0, 5, 2);
  robot.shadow.visible = true;
  robot.group.visible = shot.robot !== null;
  if (shot.robot) {
    robot.group.position.set(shot.robot.x, shot.robot.y, shot.robot.z);
    robot.group.rotation.y = shot.robot.turn;
    robot.group.scale.setScalar(robot.scale * shot.robot.scale);
  }
  let dock = docks.get(shot.dock.kind);
  if (!dock) {
    dock = buildDock(shot.dock.kind);
    docks.set(shot.dock.kind, dock);
  }
  dock.light.color.set(shot.light);
  dock.group.rotation.y = shot.dock.turn;
  dock.group.scale.setScalar(shot.dock.scale);
  lightFloor(shot.floor, shot.floorLight);
  landscape.add(shot.floor.group, dock.group);
  renderer.toneMapping = NoToneMapping;
  renderer.setSize(shot.width, shot.height, false);
  renderer.render(landscape, shot.camera);
  shot.floor.group.removeFromParent();
  dock.group.removeFromParent();
  robot.group.visible = true;
  return renderer.domElement;
}
