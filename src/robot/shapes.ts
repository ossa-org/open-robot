import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from "three";

/** A closed outline seen from above. The front of the robot is at negative z. */
export type Outline = Vector2[];

const STEPS = 128;

export function circle(radius: number, x = 0, z = 0): Outline {
  return arc(radius, 0, Math.PI * 2, STEPS, x, z).slice(0, -1);
}

function arc(radius: number, from: number, to: number, steps: number, x = 0, z = 0): Outline {
  return Array.from({ length: steps + 1 }, (_, step) => {
    const angle = from + ((to - from) * step) / steps;
    return new Vector2(x + Math.cos(angle) * radius, z + Math.sin(angle) * radius);
  });
}

/** A rectangle with its own corner radius at the front and at the back. */
export function box(
  halfWidth: number,
  front: number,
  back: number,
  frontCorner: number,
  backCorner: number,
): Outline {
  const corners: [number, number, number, number][] = [
    [halfWidth - backCorner, back - backCorner, backCorner, 0],
    [-halfWidth + backCorner, back - backCorner, backCorner, 1],
    [-halfWidth + frontCorner, front + frontCorner, frontCorner, 2],
    [halfWidth - frontCorner, front + frontCorner, frontCorner, 3],
  ];
  return corners.flatMap(([x, z, radius, quarter]) =>
    arc(radius, (quarter * Math.PI) / 2, ((quarter + 1) * Math.PI) / 2, STEPS / 4, x, z),
  );
}

/** The part of a ring along the front, closed into an outline of its own. */
export function frontBand(outline: Outline, thickness: number, until: number): Outline {
  const start = outline.findIndex(
    (point, index) =>
      point.y < until && outline[(index + outline.length - 1) % outline.length].y >= until,
  );
  const outer = [...outline.slice(start), ...outline.slice(0, start)].filter(
    (point) => point.y < until,
  );
  const inner = outer.map((point) => point.clone().multiplyScalar(1 - thickness));
  return [...outer, ...inner.reverse()];
}

/** A disc with its front and back cut straight, such as the handle of the 800 series. */
export function band(radius: number, half: number): Outline {
  return circle(radius).map((point) => new Vector2(point.x, Math.max(-half, Math.min(half, point.y))));
}

function inset(outline: Outline, distance: number): Outline {
  return outline.map((point, index) => {
    const before = outline[(index + outline.length - 1) % outline.length];
    const after = outline[(index + 1) % outline.length];
    const along = after.clone().sub(before).normalize();
    return new Vector2(point.x - along.y * distance, point.y + along.x * distance);
  });
}

/** Raises an outline into a solid with a rounded upper edge. */
export function slab(outline: Outline, bottom: number, top: number, round: number): BufferGeometry {
  const bends = 8;
  const rings: [Outline, number][] = [[outline, bottom]];
  for (let bend = 0; bend <= bends; bend += 1) {
    const angle = (bend / bends) * (Math.PI / 2);
    rings.push([
      inset(outline, round * (1 - Math.cos(angle))),
      top - round + round * Math.sin(angle),
    ]);
  }
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const add = (point: Vector2, y: number) => {
    positions.push(point.x, y, point.y);
    uvs.push(point.x / 2 + 0.5, 0.5 - point.y / 2);
  };
  rings.forEach(([ring, y]) => ring.forEach((point) => add(point, y)));
  const count = outline.length;
  for (let ring = 0; ring < rings.length - 1; ring += 1) {
    for (let step = 0; step < count; step += 1) {
      const next = (step + 1) % count;
      const [a, b] = [ring * count + step, ring * count + next];
      index.push(a, a + count, b, b, a + count, b + count);
    }
  }
  const cap = positions.length / 3;
  const last = rings[rings.length - 1][0];
  last.forEach((point) => add(point, top));
  for (const [a, b, c] of ShapeUtils.triangulateShape(last, [])) {
    index.push(cap + a, cap + c, cap + b);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
