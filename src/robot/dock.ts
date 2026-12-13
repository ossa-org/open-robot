import {
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  PlaneGeometry,
  type BufferGeometry,
  type Material,
} from "three";
import { shadowTexture } from "./build";
import { box, slab } from "./shapes";

/** A base that empties the robot is a tower. A plain one is low. */
export type DockKind = "tower" | "low";

export type DockModel = { group: Group; light: MeshBasicMaterial };

/**
 * Builds a base in robot radii. The robot stands at the origin when it charges, on the ramp,
 * with its front against the housing at negative z. The base opens towards positive z.
 */
export function buildDock(kind: DockKind): DockModel {
  const group = new Group();
  const add = (geometry: BufferGeometry, material: Material) => {
    const mesh = new Mesh(geometry, material);
    group.add(mesh);
    return mesh;
  };
  const shell = new MeshPhysicalMaterial({ color: "#5a5b5e", roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.5 });
  const trim = new MeshPhysicalMaterial({ color: "#2a2b2d", roughness: 0.4, clearcoat: 0.4 });
  const metal = new MeshPhysicalMaterial({ color: "#d8d8d8", metalness: 0.9, roughness: 0.3 });
  const light = new MeshBasicMaterial({ toneMapped: false });

  add(slab(box(0.86, -1.15, 0.5, 0.1, 0.4), 0, 0.07, 0.05), trim);
  for (const side of [-1, 1]) {
    add(slab(box(0.07, -0.16, 0.16, 0.06, 0.06), 0.05, 0.1, 0.02), metal).position.set(side * 0.26, 0, -0.5);
  }

  const tall = kind === "tower";
  const height = tall ? 1.9 : 0.62;
  const back = tall ? -2.15 : -1.62;
  const lid = tall ? 0.3 : 0.1;
  add(slab(box(0.9, back, -1.06, 0.3, 0.2), 0, height - lid - 0.03, 0.02), shell);
  add(slab(box(0.86, back + 0.04, -1.1, 0.28, 0.18), height - lid - 0.06, height - lid + 0.03, 0.01), trim);
  add(slab(box(0.9, back, -1.06, 0.3, 0.2), height - lid, height, 0.09), shell);

  const lamp = add(slab(box(0.16, -0.025, 0.025, 0.024, 0.024), 0, 0.02, 0.01), light);
  lamp.position.set(0, height, -1.3);

  const shadow = new Mesh(
    new PlaneGeometry(3.4, tall ? 4.6 : 3.8),
    new MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.004, (back + 0.5) / 2);
  shadow.renderOrder = -1;
  group.add(shadow);
  return { group, light };
}
