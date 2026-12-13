import type { Threshold } from "./rooms";
import { isSameWall, lengthOf } from "./walls";

type Point = [number, number];

const TOUCH_MM = 250;

function distance([x, y]: Point, [from, to]: Threshold): number {
  const length = lengthOf([from, to]) || 1;
  const [wayX, wayY] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
  const along = Math.min(length, Math.max(0, (x - from[0]) * wayX + (y - from[1]) * wayY));
  return Math.hypot(x - from[0] - wayX * along, y - from[1] - wayY * along);
}

const touches = (end: Point, line: Threshold) => distance(end, line) < TOUCH_MM;

/**
 * The inner walls that hold on to the home. A wall starts at another one, or stands between two
 * doors, and from each of them there is a way along walls and doors to the outer walls `sides`.
 * Of two walls side by side only the longer one is real. The walls in `kept` are never in doubt.
 */
export function standing(walls: Threshold[], doors: Threshold[], sides: Threshold[], kept: Threshold[] = []): Threshold[] {
  const single = [...walls]
    .sort((a, b) => Number(kept.includes(b)) - Number(kept.includes(a)) || lengthOf(b) - lengthOf(a))
    .reduce<Threshold[]>(
      (all, wall) => (!kept.includes(wall) && all.some((other) => isSameWall(wall, other)) ? all : [...all, wall]),
      [],
    );
  let left = walls.filter((wall) => single.includes(wall));
  for (;;) {
    const all = [...sides, ...left];
    const whole = doors.filter((door) => door.every((end) => all.some((wall) => touches(end, wall))));
    const held = left.filter((wall) => {
      const ends = wall.map((end) => ({
        wall: all.some((other) => other !== wall && touches(end, other)),
        door: whole.some((door) => door.some((post) => lengthOf([post, end]) < TOUCH_MM)),
      }));
      return kept.includes(wall) || ends.some((end) => end.wall) || ends.every((end) => end.door);
    });
    const next = reachable(held, whole, sides, kept);
    if (next.length === left.length) {
      return next;
    }
    left = next;
  }
}

function reachable(walls: Threshold[], doors: Threshold[], sides: Threshold[], kept: Threshold[]): Threshold[] {
  const meet = (a: Threshold, b: Threshold) => a.some((end) => touches(end, b)) || b.some((end) => touches(end, a));
  const found = new Set<Threshold>([...sides, ...kept]);
  for (const line of found) {
    for (const other of [...walls, ...doors]) {
      if (!found.has(other) && meet(line, other)) {
        found.add(other);
      }
    }
  }
  return walls.filter((wall) => found.has(wall));
}
