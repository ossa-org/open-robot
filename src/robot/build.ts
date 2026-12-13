import {
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  PlaneGeometry,
  SRGBColorSpace,
  TorusGeometry,
  type BufferGeometry,
  type Material,
} from "three";
import type { Look, Paint } from "./looks";
import { band, box, circle, frontBand, slab, type Outline } from "./shapes";

const DECK = 0.5;

export type RobotModel = {
  group: Group;
  light: MeshBasicMaterial;
  shadow: Mesh;
  scale: number;
};

/** Builds a robot one unit in radius, standing on y = 0 with its front at negative z. */
export function buildRobot(look: Look): RobotModel {
  const group = new Group();
  const add = (geometry: BufferGeometry, material: Material) => {
    const mesh = new Mesh(geometry, material);
    group.add(mesh);
    return mesh;
  };
  const outline = OUTLINES[look.outline];
  const bodyPaint = material(look.body);
  const bumperPaint = material(look.bumper);
  const dark = material({ color: "#0c0d0e", finish: "gloss" });

  add(slab(scaled(outline, 0.9), 0, 0.1, 0.01), dark);
  add(slab(scaled(outline, 0.97), 0.06, DECK, 0.05), bodyPaint);
  add(slab(frontBand(outline, 0.07, 0.02), 0.09, DECK + 0.012, 0.025), bumperPaint);
  add(slab(scaled(outline, 0.9), DECK - 0.02, DECK + 0.02, 0.016), material(look.lid));
  add(slab(circle(0.06, 0, -0.93), DECK, DECK + 0.09, 0.025), dark);

  const deck = DECK + 0.02;
  const { plate, button } = look;
  add(slab(plateOutline(plate), deck - 0.01, deck + 0.016, 0.012), material(plate.paint));

  const top = deck + 0.016;
  add(slab(circle(button.radius, button.x, button.z), top, top + 0.02, 0.012), material(button.paint));
  if (button.sides) {
    for (const side of [-1, 1]) {
      const x = button.x + side * (button.radius + 0.12);
      add(slab(circle(0.032, x, button.z), top, top + 0.01, 0.005), material(button.paint));
    }
  }
  if (look.camera === "top") {
    add(slab(circle(0.085, 0, 0.3), top, top + 0.025, 0.02), material({ color: "#1d2530", finish: "gloss" }));
  }
  if (look.camera === "front") {
    const eye = add(new TorusGeometry(0.045, 0.02, 16, 48), dark);
    eye.position.set(0, 0.3, -1.0);
  }

  const light = new MeshBasicMaterial({ toneMapped: false });
  const ring = add(new TorusGeometry(button.radius + 0.028, 0.013, 16, 96), light);
  ring.rotation.x = Math.PI / 2;
  ring.position.set(button.x, top + 0.006, button.z);

  const shadow = new Mesh(
    new PlaneGeometry(2.9, 2.9),
    new MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -0.01;
  group.add(shadow);
  return { group, light, shadow, scale: look.outline === "round" ? 1 : 0.9 };
}

const OUTLINES: Record<Look["outline"], Outline> = {
  round: circle(1),
  d: box(0.95, -0.95, 1, 0.16, 0.95),
  square: box(0.95, -0.95, 0.95, 0.34, 0.34),
};

function scaled(outline: Outline, scale: number): Outline {
  return outline.map((point) => point.clone().multiplyScalar(scale));
}

function plateOutline(plate: Look["plate"]): Outline {
  switch (plate.shape) {
    case "trench":
      return box(plate.radius, -0.84, plate.z + plate.radius, 0.06, plate.radius);
    case "band":
      return band(plate.radius, plate.radius * 0.66);
    default:
      return circle(plate.radius, 0, plate.z);
  }
}

function material({ color, finish }: Paint): Material {
  switch (finish) {
    case "gloss":
      return new MeshPhysicalMaterial({ color, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08 });
    case "metal":
      return new MeshPhysicalMaterial({ color, metalness: 0.75, roughness: 0.34, map: brushedTexture() });
    case "woven":
      return new MeshPhysicalMaterial({ color, roughness: 0.85, map: wovenTexture() });
    default:
      return new MeshPhysicalMaterial({ color, roughness: 0.46, clearcoat: 0.25, clearcoatRoughness: 0.5 });
  }
}

function texture(size: number, draw: (context: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  draw(canvas.getContext("2d")!);
  const result = new CanvasTexture(canvas);
  result.colorSpace = SRGBColorSpace;
  result.anisotropy = 8;
  return result;
}

function brushedTexture(): CanvasTexture {
  return texture(512, (context) => {
    const sheen = context.createConicGradient(0.5, 256, 256);
    ["#fff", "#a6a6a6", "#f2f2f2", "#9b9b9b", "#fff", "#a6a6a6", "#f2f2f2", "#9b9b9b", "#fff"].forEach(
      (color, index) => sheen.addColorStop(index / 8, color),
    );
    context.fillStyle = sheen;
    context.fillRect(0, 0, 512, 512);
  });
}

function wovenTexture(): CanvasTexture {
  return texture(512, (context) => {
    for (let y = 0; y < 512; y += 4) {
      for (let x = 0; x < 512; x += 4) {
        const shade = 190 + ((x * 31 + y * 17 + ((x * y) % 97) * 5) % 65);
        context.fillStyle = `rgb(${shade} ${shade} ${shade})`;
        context.fillRect(x, y, 4, 4);
      }
    }
  });
}

export function shadowTexture(): CanvasTexture {
  return texture(256, (context) => {
    const fade = context.createRadialGradient(128, 128, 56, 128, 128, 100);
    fade.addColorStop(0, "rgb(0 0 0 / 0.42)");
    fade.addColorStop(0.4, "rgb(0 0 0 / 0.16)");
    fade.addColorStop(1, "rgb(0 0 0 / 0)");
    context.fillStyle = fade;
    context.fillRect(0, 0, 256, 256);
  });
}
