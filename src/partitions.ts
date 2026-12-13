type Point = [number, number];
/** The middle of an inner wall, from one end to the other. */
export type Partition = [Point, Point];

const CELL_MM = 40;
const ROBOT_MM = 170;
const FLANK_CELLS = 8;
const OUTER_CELLS = 10;
const APART_CELLS = 22;
const MEET_CELLS = 8;
const CLOSE_WEIGHT = 3;
const CORNER_CELLS = 7;
const BOTH_SIDES_MM = 700;
const WIDE_GAP_MM = 1_500;
const WALL_CELLS = 10;
const ONE_SIDE_MM = 2_000;
const AT_CORNER_MM = 800;
const PARALLEL = Math.PI / 7;
const STRIP_CELLS = 16;
const HOLD_CELLS = 20;
const LEAVES_LANE_CELLS = 20;
const MOST_WALLS = 30;
const CLEAR_OF_BASE_MM = 600;
const CORRIDOR_MM = 1_000;
const CORRIDOR_PASSES = 3;
const CORRIDOR_CELLS = 4;
const DOOR_CELLS = 28;
const DOOR_POST_CELLS = 10;
const WITH_DOOR_MM = 1_800;
const OTHER_SIDE_CELLS = 25;
const THIN_CELLS = 8;
const POST_MM = 350;
const SLIT_CELLS = 3;
const SAME_LINE_CELLS = 3;

type Plan = {
  width: number;
  height: number;
  driven: Uint8Array;
  /** Bit 1 was driven level, bit 2 upright. */
  ways: Uint8Array;
  /** How many separate drives went along here, level and upright. */
  lanes: { level: Uint8Array; upright: Uint8Array };
  inside: Uint8Array;
  stood: Wall[];
};

/** From a cell up to, but not including, another. */
type Span = [number, number];

type Wall = { level: boolean; line: number; start: number; end: number; score: number; isLoose: boolean; doors?: Span[] };

/**
 * Guesses the inner walls from how the robot drove, in a frame where walls are level or upright.
 * An inner wall is a straight gap that the robot followed on both sides, or for long on one. It
 * holds on to another wall, or lines a corridor the robot had to take again and again: what the robot could drive around is furniture. Where the robot
 * went through, the wall has a door. Walls meet, so one that ends in the open looks for another. A drive along a wall that is already known proves no other. A corner that points into the home is where walls go on.
 */
export function estimatePartitions(paths: Point[][], outlines: Point[][], base: Point = [0, 0]): Partition[] {
  const spots = outlines.flat();
  if (spots.length === 0) {
    return [];
  }
  const left = Math.min(...spots.map(([x]) => x)) - CELL_MM * 2;
  const low = Math.min(...spots.map(([, y]) => y)) - CELL_MM * 2;
  const width = Math.ceil((Math.max(...spots.map(([x]) => x)) - left) / CELL_MM) + 2;
  const height = Math.ceil((Math.max(...spots.map(([, y]) => y)) - low) / CELL_MM) + 2;
  const empty = () => new Uint8Array(width * height);
  const plan: Plan = {
    width,
    height,
    driven: empty(),
    ways: empty(),
    lanes: { level: empty(), upright: empty() },
    inside: empty(),
    stood: [],
  };
  const placed = (line: Point[]) => line.map(([x, y]): Point => [(x - left) / CELL_MM, (y - low) / CELL_MM]);
  const loops = outlines.map(placed);
  loops.forEach((loop) => fill(plan, loop));
  paths.map(placed).forEach((path) => drive(plan, path));
  clearBase(plan, placed([base])[0]);
  const corners = loops.flatMap(innerCorners);

  const alone = standWalls(plan, corners, []).filter(({ isLoose }) => isLoose);
  const walls = meet(plan, standWalls(plan, corners, alone));
  return walls.map(({ level, line, start, end }) =>
    [start, end].map((at): Point => {
      const [x, y] = level ? [at, line + 0.5] : [line + 0.5, at];
      return [x * CELL_MM + left, y * CELL_MM + low];
    }) as Partition,
  );
}

/**
 * Puts up the most certain wall first, then looks again. A wall with a door in it is less certain
 * than one without, so it comes last. The walls in `given` already stand. They
 * have a free end, and a wall that closes it wins over the same wall on the other side of a drive.
 */
function standWalls(empty: Plan, corners: Point[], given: Wall[]): Wall[] {
  const walls = [...given];
  const plan = { ...empty, inside: empty.inside.slice(), stood: walls };
  given.forEach((wall) => block(plan, wall));
  while (walls.length < MOST_WALLS) {
    const best = (found: Wall[]) =>
      found
        .filter((wall) => walls.every((other) => !isNear(wall, other)) && !isBesideWall(plan, wall))
        .reduce<Wall | null>((first, wall) => (first && first.score >= wall.score ? first : wall), null);
    const found = [true, false].map((level) => candidates(plan, corners, given, level));
    const wall = best(found.flatMap(({ whole }) => whole)) ?? best(found.flatMap(({ withDoor }) => withDoor));
    if (!wall) {
      break;
    }
    const parts = splitAtDoors(wall);
    walls.push(...parts);
    parts.forEach((part) => block(plan, part));
  }
  return walls;
}

/** Where a wall can meet another that stands across it, without a step over a drive. */
function reaches(plan: Plan, level: boolean, line: number, from: number, to: number): boolean {
  if (Math.abs(from - to) > MEET_CELLS) {
    return false;
  }
  for (let at = Math.min(from, to); at <= Math.max(from, to); at += 1) {
    if (plan.driven[cellOf(plan, level, line, at)] === 1) {
      return false;
    }
  }
  return true;
}

/** Whether a wall that runs from `start` up to `end` makes a corner with the free end of another. */
function closes(plan: Plan, others: Wall[], level: boolean, line: number, start: number, end: number): boolean {
  return others.some(
    (other) =>
      other.level !== level &&
      [start, end - 1].some((tip) => reaches(plan, level, line, tip, other.line)) &&
      [other.start, other.end - 1].some((tip) => reaches(plan, other.level, other.line, tip, line)),
  );
}

/** Cuts off or fills in the little that is left between two walls that make a corner. */
function meet(plan: Plan, walls: Wall[]): Wall[] {
  return walls.map((wall) => {
    const { level, line, start, end } = wall;
    const meets = (tip: number) =>
      walls.find(
        (other) =>
          other.level !== level &&
          reaches(plan, level, line, tip, other.line) &&
          ((line >= other.start && line < other.end) ||
            [other.start, other.end - 1].some((end) => reaches(plan, other.level, other.line, end, line))),
      )?.line;
    return { ...wall, start: meets(start) ?? start, end: (meets(end - 1) ?? end - 1) + 1 };
  });
}

const cellOf = ({ width }: Plan, level: boolean, line: number, at: number) =>
  level ? line * width + at : at * width + line;

function fill({ width, height, inside }: Plan, loop: Point[]) {
  for (let row = 0; row < height; row += 1) {
    const crossings = loop
      .flatMap(([x, y], at) => {
        const [toX, toY] = loop[(at + 1) % loop.length];
        const middle = row + 0.5;
        return y > middle === toY > middle ? [] : [x + ((middle - y) / (toY - y)) * (toX - x)];
      })
      .sort((a, b) => a - b);
    for (let at = 0; at + 1 < crossings.length; at += 2) {
      inside.fill(1, row * width + Math.round(crossings[at]), row * width + Math.round(crossings[at + 1]));
    }
  }
}

/** Nothing stands right beside the base, or the robot could not reach it. */
function clearBase({ width, height, driven }: Plan, [x, y]: Point) {
  const reach = CLEAR_OF_BASE_MM / CELL_MM;
  for (let row = Math.max(0, Math.floor(y - reach)); row <= Math.min(height - 1, y + reach); row += 1) {
    for (let column = Math.max(0, Math.floor(x - reach)); column <= Math.min(width - 1, x + reach); column += 1) {
      if (Math.hypot(column + 0.5 - x, row + 0.5 - y) <= reach) {
        driven[row * width + column] = 1;
      }
    }
  }
}

function drive({ width, height, driven, ways, lanes }: Plan, path: Point[]) {
  const radius = ROBOT_MM / CELL_MM;
  const seen = { level: new Float32Array(driven.length), upright: new Float32Array(driven.length) };
  let travelled = LEAVES_LANE_CELLS;
  for (let at = 1; at < path.length; at += 1) {
    const [[fromX, fromY], [toX, toY]] = [path[at - 1], path[at]];
    const slope = Math.atan2(Math.abs(toY - fromY), Math.abs(toX - fromX));
    const way = slope < PARALLEL ? 1 : slope > Math.PI / 2 - PARALLEL ? 2 : 0;
    const steps = Math.max(1, Math.ceil(Math.hypot(toX - fromX, toY - fromY)));
    const lane = way === 1 ? "level" : "upright";
    for (let step = 0; step <= steps; step += 1) {
      travelled += 1;
      const [x, y] = [fromX + ((toX - fromX) * step) / steps, fromY + ((toY - fromY) * step) / steps];
      for (let row = Math.max(0, Math.floor(y - radius)); row <= Math.min(height - 1, y + radius); row += 1) {
        for (let column = Math.max(0, Math.floor(x - radius)); column <= Math.min(width - 1, x + radius); column += 1) {
          if (Math.hypot(column + 0.5 - x, row + 0.5 - y) <= radius - 0.3) {
            driven[row * width + column] = 1;
            const cell = row * width + column;
            ways[cell] |= way;
            if (way !== 0) {
              if (seen[lane][cell] === 0 || travelled - seen[lane][cell] > LEAVES_LANE_CELLS) {
                lanes[lane][cell] += 1;
              }
              seen[lane][cell] = travelled;
            }
          }
        }
      }
    }
  }
}

/** The corners at which the outside reaches into the home. The floor is on the left of a loop. */
function innerCorners(loop: Point[]): Point[] {
  return loop.filter(([x, y], at) => {
    const [beforeX, beforeY] = loop[(at + loop.length - 1) % loop.length];
    const [afterX, afterY] = loop[(at + 1) % loop.length];
    return (x - beforeX) * (afterY - y) - (y - beforeY) * (afterX - x) < 0;
  });
}

/** Every straight stretch nobody drove over that looks like a wall. */
function candidates(plan: Plan, corners: Point[], free: Wall[], level: boolean): { whole: Wall[]; withDoor: Wall[] } {
  const { width, height, driven, inside } = plan;
  const [lines, length] = level ? [height, width] : [width, height];
  const whole: Wall[] = [];
  const withDoor: Wall[] = [];
  for (let line = 1; line < lines - 1; line += 1) {
    const stretches: Span[] = [];
    let start = -1;
    for (let at = 0; at <= length; at += 1) {
      const cell = cellOf(plan, level, line, at);
      const open = at < length && inside[cell] === 1 && driven[cell] === 0;
      if (open && start < 0) {
        start = at;
      } else if (!open && start >= 0) {
        const wall = judge(plan, corners, free, level, line, start, at);
        if (wall) {
          whole.push(wall);
        }
        stretches.push([start, at]);
        start = -1;
      }
    }
    withDoor.push(...judgeWithDoors(plan, level, line, stretches));
  }
  return { whole, withDoor };
}

/**
 * A door does not end a wall. Stretches with no more than a door between them are judged as one,
 * where each alone would be too short to tell. The robot has to have followed one side nearly all
 * the way, and to have been on the other side too, or it is furniture in the corner of a room.
 */
function judgeWithDoors(plan: Plan, level: boolean, line: number, stretches: Span[]): Wall[] {
  const [lines, length] = level ? [plan.height, plan.width] : [plan.width, plan.height];
  const isInside = (beside: number, at: number) =>
    beside >= 0 && beside < lines && plan.inside[cellOf(plan, level, beside, at)] === 1;
  const isOutside = (at: number) => at < 0 || at >= length || !isInside(line, at);
  const lookFor = (at: number, side: number, reach: number, grid: Uint8Array, bits: number) => {
    for (let off = 1; off <= reach && isInside(line + off * side, at); off += 1) {
      if (grid[cellOf(plan, level, line + off * side, at)] & bits) {
        return off;
      }
    }
    return 0;
  };
  const rows: Span[][] = [];
  for (const stretch of stretches) {
    const row = rows.at(-1);
    const before = row?.at(-1);
    const isPost = stretch[1] - stretch[0] >= DOOR_POST_CELLS;
    if (!isPost) {
      continue;
    }
    const isDoor = before && stretch[0] - before[1] <= DOOR_CELLS && isInside(line, before[1]);
    if (row && isDoor) {
      row.push(stretch);
    } else {
      rows.push([stretch]);
    }
  }
  return rows.filter((row) => row.length > 1).flatMap((row) => {
    const cells = row.flatMap(([from, to]) => Array.from({ length: to - from }, (_, at) => from + at));
    const [first, last] = [cells[0], cells[cells.length - 1]];
    return [-1, 1].flatMap((side): Wall[] => {
      const offs = cells.map((at) => lookFor(at, side, FLANK_CELLS, plan.ways, level ? 1 : 2));
      const followed = cells.filter((_, at) => offs[at] > 0);
      if (followed.length === 0) {
        return [];
      }
      const [from, to] = [followed[0], followed[followed.length - 1]];
      const holdsStart = isOutside(first - 1) && from - first < HOLD_CELLS;
      const holdsEnd = isOutside(last + 1) && last - to < HOLD_CELLS;
      const [start, end] = [holdsStart ? first : from, (holdsEnd ? last : to) + 1];
      const kept = cells.filter((at) => at >= start && at < end);
      const beyond = kept.filter((at) => lookFor(at, -side, OTHER_SIDE_CELLS, plan.driven, 1) > 0).length;
      const isProof =
        (holdsStart || holdsEnd) &&
        kept.length * CELL_MM >= WITH_DOOR_MM &&
        followed.length >= kept.length * 0.8 &&
        beyond >= kept.length * 0.6;
      const doors = row
        .slice(1)
        .map(([opens], at): Span => [row[at][1], opens])
        .filter(([opens, closes]) => opens > start && closes < end);
      if (!isProof || doors.length === 0) {
        return [];
      }
      const wide = offs.reduce((sum, off) => sum + off, 0) / followed.length;
      const score = followed.length + beyond - wide * CLOSE_WEIGHT;
      return [{ level, line, start, end, score, isLoose: false, doors }];
    });
  });
}

function splitAtDoors({ doors = [], ...wall }: Wall): Wall[] {
  const starts = [wall.start, ...doors.map(([, to]) => to)];
  const ends = [...doors.map(([from]) => from), wall.end];
  return starts.map((start, at) => ({ ...wall, start, end: ends[at] }));
}

function judge(
  plan: Plan,
  corners: Point[],
  free: Wall[],
  level: boolean,
  line: number,
  start: number,
  end: number,
): Wall | null {
  const { inside, ways } = plan;
  const [lines, length] = level ? [plan.height, plan.width] : [plan.width, plan.height];
  const isWall = (at: number) => at < 0 || at >= length || inside[cellOf(plan, level, line, at)] === 0;
  const way = level ? 1 : 2;
  const look = (at: number, side: number) => {
    let driven = 0;
    for (let off = 1; off <= (driven || FLANK_CELLS) + (driven ? STRIP_CELLS : 0); off += 1) {
      const beside = line + off * side;
      if (beside < 0 || beside >= lines || inside[cellOf(plan, level, beside, at)] === 0) {
        return { driven, isProof: false };
      }
      if (!driven && ways[cellOf(plan, level, beside, at)] & way) {
        driven = off;
      }
    }
    return { driven, isProof: driven > 0 };
  };
  const flanks = Array.from({ length: end - start }, (_, at) => {
    const [a, b] = [look(start + at, -1), look(start + at, 1)];
    const isProof = a.isProof || b.isProof;
    return isProof ? [a.driven, b.driven] : [0, 0];
  });
  const isFollowed = ([a, b]: number[]) => a > 0 || b > 0;
  const followed = flanks.findIndex(isFollowed);
  if (followed < 0) {
    return null;
  }
  const trailing = [...flanks].reverse().findIndex(isFollowed);
  const holdsStart = isWall(start - 1) && followed < HOLD_CELLS;
  const holdsEnd = isWall(end) && trailing < HOLD_CELLS;
  const isLoose = !holdsStart && !holdsEnd;
  const first = holdsStart ? 0 : followed;
  const last = flanks.length - (holdsEnd ? 0 : trailing);
  const kept = flanks.slice(first, last);
  const both = kept.filter(([a, b]) => a > 0 && b > 0);
  const one = kept.filter(isFollowed).length;
  const long = kept.length * CELL_MM;
  const atCorner = corners.some(([x, y]) => {
    const [over, down] = level ? [x, y] : [y, x];
    return Math.abs(down - line) < CORNER_CELLS && Math.min(Math.abs(over - start), Math.abs(over - end)) < CORNER_CELLS;
  });
  const gap = both.reduce((sum, [a, b]) => sum + a + b, 0) / Math.max(1, both.length);
  if (both.length >= kept.length * 0.5 && gap < SLIT_CELLS) {
    return null;
  }
  const isBetween = both.length >= kept.length * 0.5 && long >= (gap > WALL_CELLS ? WIDE_GAP_MM : BOTH_SIDES_MM);
  const isFollowedFar = one >= kept.length * 0.6 && long >= ONE_SIDE_MM;
  const goesOn = atCorner && one >= kept.length * 0.5 && long >= AT_CORNER_MM;
  const isThin = both.length >= kept.length * 0.7 && gap <= THIN_CELLS && long >= POST_MM;
  if (isLoose && isThin && isBesideDoor(plan, level, line, start + first, start + last)) {
    return { level, line, start: start + first, end: start + last, score: one + both.length - gap, isLoose: false };
  }
  if (isLoose) {
    const busy = kept.filter((_, index) => isCorridor(plan, level, line, start + first + index)).length;
    if (long < CORRIDOR_MM || busy < kept.length * 0.7 || isIsland(plan, cellOf(plan, level, line, start))) {
      return null;
    }
    return { level, line, start: start + first, end: start + last, score: busy / 2, isLoose };
  }
  const isCorner = closes(plan, free, level, line, start + first, start + last);
  const closesUp = isCorner && one >= kept.length * 0.5 && long >= AT_CORNER_MM;
  if (!(isBetween || isFollowedFar || goesOn || closesUp)) {
    return null;
  }
  const tilt = both.reduce((sum, [a, b]) => sum + Math.abs(a - b), 0) / Math.max(1, both.length);
  const wide = kept.reduce((sum, [a, b]) => sum + Math.max(a, b), 0) / kept.length;
  const score = one + both.length * 2 + (atCorner ? 12 : 0) + (isCorner ? kept.length * 2 : 0) - tilt - wide * CLOSE_WEIGHT;
  return { level, line, start: start + first, end: start + last, score, isLoose };
}

/** Whether a wall that stands goes on here, behind a door. */
function isBesideDoor({ stood }: Plan, level: boolean, line: number, start: number, end: number): boolean {
  return stood.some((wall) => {
    const apart = Math.max(start - wall.end, wall.start - end);
    return wall.level === level && Math.abs(wall.line - line) <= SAME_LINE_CELLS && apart >= 0 && apart <= DOOR_CELLS;
  });
}

/** The robot went along right beside this place again and again. */
function isCorridor(plan: Plan, level: boolean, line: number, at: number): boolean {
  const lines = level ? plan.height : plan.width;
  const lanes = level ? plan.lanes.level : plan.lanes.upright;
  return [-1, 1].some((side) => {
    for (let off = 1; off <= CORRIDOR_CELLS; off += 1) {
      const beside = line + off * side;
      if (beside >= 0 && beside < lines && lanes[cellOf(plan, level, beside, at)] >= CORRIDOR_PASSES) {
        return true;
      }
    }
    return false;
  });
}

/** The robot drove all the way around, so this is a table or a pillar. */
function isIsland({ width, driven, inside }: Plan, from: number): boolean {
  const seen = new Set([from]);
  const open = [from];
  while (open.length > 0) {
    const at = open.pop()!;
    for (const next of [at - 1, at + 1, at - width, at + width]) {
      if (inside[next] === 0) {
        return false;
      }
      if (driven[next] === 0 && !seen.has(next)) {
        seen.add(next);
        open.push(next);
      }
    }
  }
  return true;
}

/** Walls this close leave no room to live in between, so they are one wall seen twice. */
function isNear(wall: Wall, other: Wall): boolean {
  const overlap = Math.min(wall.end, other.end) - Math.max(wall.start, other.start);
  return wall.level === other.level && Math.abs(wall.line - other.line) < APART_CELLS && overlap > 0;
}

function isBesideWall(plan: Plan, { level, line, start, end }: Wall): boolean {
  const lines = level ? plan.height : plan.width;
  let beside = 0;
  for (let at = start; at < end; at += 1) {
    const isOutside = [line - OUTER_CELLS, line + OUTER_CELLS].some(
      (place) => place < 0 || place >= lines || plan.inside[cellOf(plan, level, place, at)] === 0,
    );
    beside += isOutside ? 1 : 0;
  }
  return beside > (end - start) / 2;
}

function block(plan: Plan, { level, line, start, end }: Wall) {
  for (let at = start; at < end; at += 1) {
    plan.inside[cellOf(plan, level, line, at)] = 0;
  }
}
