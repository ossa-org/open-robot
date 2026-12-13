import type { Home, Outline } from "./outline";
import { bordersOf, openBorder, territories, UNTOLD, workOf, type Grid } from "./territories";
import { standing } from "./standing";
import type { Run } from "./types";
import { isSameWall } from "./walls";

type Point = [number, number];
/** A line across a door or a narrow passage, where one room ends and the next begins. */
export type Threshold = [Point, Point];
/** A part of the home behind doors. `middle` is a place well inside it, for a label.
 * `next` are the places in the list of the rooms it opens to. */
export type Room = { area: number; middle: Point; cells: Point[]; next: number[] };
/** The rooms, and the home with the inner walls that stand between them. */
export type Rooms = { rooms: Room[]; thresholds: Threshold[]; home: Home };
/** What is known besides the walls: where the robot drove, and what a person drew or put together. */
export type Hints = {
  runs?: Run[];
  dividers?: Threshold[];
  joins?: Threshold[];
  walls?: Threshold[];
  gone?: Threshold[];
  numbers?: { number: number }[];
};

const DOOR_MM = 1_400;
const WIDEST_MM = 2_500;
const CUT_MM = 3_000;
const ROBOT_MM = 170;
const STEP_MM = 50;
/** The cosine of the most a wall may turn and still be the same wall. */
const GOES_ON = Math.cos(Math.PI / 6);
const CELL_MM = 100;
const SMALLEST_MM2 = 2_000_000;
const SKIP_MM = 60;
const TOUCH_MM = 200;
const MEETS_MM = 450;
const BESIDE_CELLS = 1.6;
const BESIDE_JOGS = [BESIDE_CELLS, 3, 4.5];
const NOWHERE = 0;
const THRESHOLD = -1;
const DRAWN = -2;
const OPEN = -3;
const SMALLEST_DRAWN_MM2 = 300_000;

/**
 * Divides the floor into rooms. A wall with a free end is carried on in its own direction, and so
 * are the walls at a corner that points into the home. Where another wall is no further than a door
 * is wide, the line between them is a threshold. An opening wider than a door counts when the wall
 * beside it is longer still. Two such ends close together make a door too. `runs` tell where a wall
 * may stand that was not seen. What lies between all of these is a room. One too small to be a room
 * belongs to the neighbour it opens to the widest. `dividers` are lines a person drew through an open
 * space. Each is carried on both ways to the next wall, so it still fits when the walls are corrected. `joins` are pairs of
 * places that belong to one room whatever lies between them.
 *
 * Drives to single rooms tell more than any of this, because the robot keeps to the room it cleans.
 * Where there are such drives the rooms follow them, and the inner walls stand between the rooms.
 * `walls` a person drew stay, and those on a line in `gone` do not come back. `numbers` are the
 * rooms the robot knows: their borders count once it has cleaned every one of them.
 */
export function divideRooms(home: Home, walls: number, hints: Hints = {}): Rooms {
  const { runs = [], dividers = [], joins = [] } = hints;
  const turn = (by: number) => ([x, y]: Point): Point => [
    x * Math.cos(by) - y * Math.sin(by),
    x * Math.sin(by) + y * Math.cos(by),
  ];
  const outlines = home.outlines.map((outline) => outline.map(turn(-walls)));
  const turned = ([from, to]: Threshold): Threshold => [turn(-walls)(from), turn(-walls)(to)];
  const sides = outlines.flatMap(sidesOf);
  const drives = runs.flatMap((run) => run.segments.flatMap(legsOf)).map(turned);
  const byHand = (hints.walls ?? []).map(turned);
  const linesOf = (bars: Threshold[]): Lines => {
    const doors = shortestFirst([
      ...bars.flatMap((bar) => ends(bar, [...sides, ...bars.filter((other) => other !== bar)])),
      ...outlines.flatMap((outline) => corners(outline, [...sides, ...bars])),
      ...jambs(bars, outlines, sides),
    ]);
    return {
      outlines,
      bars,
      found: shortestFirst([...doors, ...(drives.length > 0 ? hidden({ bars, outlines, sides, drives, doors }) : [])]),
      drawn: shortestFirst(dividers.map((line) => acrossRoom(turned(line), [...sides, ...bars]))),
      joins: joins.map(turned),
    };
  };
  const all = home.partitions.map(turned);
  const first = settle(linesOf(all));
  const bars = standing(all, first.thresholds, sides, all.filter((bar) => isOneOf(bar, byHand)));
  const lines = linesOf(bars);
  const guessed = bars.length === all.length ? first : settle(lines);
  const turnedRuns = runs.map((run) => ({
    ...run,
    segments: run.segments.map((segment) => pairsOf(segment).flatMap(turn(-walls))),
  }));
  const told = tellApart(lines, guessed.rooms, {
    runs: turnedRuns,
    walls: byHand,
    gone: (hints.gone ?? []).map(turned),
    numbers: hints.numbers ?? [],
  });
  const { rooms, thresholds } = told ?? guessed;
  return {
    home:
      told || bars.length < all.length
        ? { ...home, partitions: (told?.bars ?? bars).map(([from, to]) => [turn(walls)(from), turn(walls)(to)]) }
        : home,
    rooms: rooms.map((room) => ({
      ...room,
      middle: turn(walls)(room.middle),
      cells: room.cells.map(turn(walls)),
    })),
    thresholds: thresholds.map(([from, to]) => [turn(walls)(from), turn(walls)(to)]),
  };
}

const isOneOf = (line: Threshold, others: Threshold[]) =>
  others.some((other) => lengthOf([line[0], other[0]]) + lengthOf([line[1], other[1]]) < 1);

const pairsOf = (segment: number[]): Point[] =>
  Array.from({ length: segment.length / 2 }, (_, at) => [segment[at * 2], segment[at * 2 + 1]]);

type Told = { runs: Run[]; walls: Threshold[]; gone: Threshold[]; numbers: { number: number }[] };

/**
 * The rooms as the drives to single rooms tell them. With a drive missing for one of the known
 * rooms there is no telling whose floor the rest is, so then there is no answer.
 */
function tellApart(lines: Lines, guessed: Room[], told: Told): (Settled & { bars: Threshold[] }) | null {
  const { runs, walls, gone, numbers } = told;
  const { outlines, bars, drawn, joins } = lines;
  const work = workOf(runs);
  const isMissing = numbers.some(({ number }) => work.every(({ room }) => room !== number));
  if (work.length === 0 || isMissing || outlines.length === 0) {
    return null;
  }
  const grid = gridOf(outlines);
  const floor = floorOf(grid, outlines);
  const byHand = bars.filter((bar) => isOneOf(bar, walls));
  const blocked = new Set([...byHand, ...drawn].flatMap((line) => cellsOn(line, grid)));
  const zones = territories(
    grid,
    (at) => floor[at] === 1,
    (at) => blocked.has(at),
    work,
    guessed.map(({ cells }) => cells),
  );
  const drives = runs.flatMap((run) => run.segments.map(pairsOf));
  const borders = bordersOf(zones, grid);
  const sides = outlines.flatMap(sidesOf);
  const parts = borders
    .filter((border) => !byHand.some((wall) => isSameWall(border, wall)))
    .map((border) => meetWalls(border, [...sides, ...byHand, ...borders.filter((other) => other !== border)]))
    .map((border) =>
      gone.some((wall) => isSameWall(border, wall)) ? { walls: [], openings: [border] } : openBorder(border, drives),
    );
  const untold = bars.filter((bar) => {
    const [one, other] = sidesAt(bar).map((place) => zones[grid.at(place)] ?? 0);
    return !byHand.includes(bar) && one >= UNTOLD && one === other;
  });
  const openings = parts.flatMap((part) => part.openings);
  const settled = settle({ outlines, bars: [...byHand, ...untold], found: openings, drawn, joins }, zones);
  const between = parts.flatMap((part) => part.walls).filter(settled.isBetween);
  return { ...settled, bars: standing([...byHand, ...untold, ...between], settled.thresholds, sides, byHand) };
}

/** The places on both sides of the middle of a line. */
function sidesAt(line: Threshold, cells = BESIDE_CELLS): Point[] {
  const [wayX, wayY] = wayOf(line);
  const [x, y] = [(line[0][0] + line[1][0]) / 2, (line[0][1] + line[1][1]) / 2];
  return [-1, 1].map((side) => [x - wayY * side * CELL_MM * cells, y + wayX * side * CELL_MM * cells]);
}

/** A line whose ends go on to a wall that is close. */
function meetWalls([from, to]: Threshold, walls: Threshold[]): Threshold {
  const [wayX, wayY] = wayOf([from, to]);
  const extend = (end: Point, way: Point): Point => {
    const line = walls.some((wall) => distance(end, wall) < SKIP_MM) ? null : reach(end, way, walls, 0);
    return line && lengthOf(line) <= MEETS_MM ? line[1] : end;
  };
  return [extend(from, [-wayX, -wayY]), extend(to, [wayX, wayY])];
}

const sidesOf = (outline: Outline): Threshold[] =>
  outline.map((from, at) => [from, outline[(at + 1) % outline.length]]);

const lengthOf = ([from, to]: Threshold) => Math.hypot(to[0] - from[0], to[1] - from[1]);

function shortestFirst(lines: (Threshold | null)[]): Threshold[] {
  return lines.filter((line) => line !== null).sort((a, b) => lengthOf(a) - lengthOf(b));
}

function wayOf([from, to]: Threshold): Point {
  const length = lengthOf([from, to]) || 1;
  return [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
}

/** Both ways an inner wall could go on. An end that already touches a wall goes nowhere. */
function ends(bar: Threshold, walls: Threshold[]): (Threshold | null)[] {
  const [wayX, wayY] = wayOf(bar);
  const ways: [Point, Point][] = [
    [bar[1], [wayX, wayY]],
    [bar[0], [-wayX, -wayY]],
  ];
  return ways
    .filter(([end]) => walls.every((wall) => distance(end, wall) > TOUCH_MM))
    .map(([end, way]) => reach(end, way, walls, lengthOf(bar)));
}

/** The floor is on the left of an outline, so a turn to the right points into the home. */
function innerCorners(outline: Outline): { corner: Point; before: Threshold; after: Threshold }[] {
  return outline.flatMap((corner, at) => {
    const before: Threshold = [outline[(at + outline.length - 1) % outline.length], corner];
    const after: Threshold = [corner, outline[(at + 1) % outline.length]];
    const [a, b] = [wayOf(before), wayOf(after)];
    return a[0] * b[1] - a[1] * b[0] < -0.1 ? [{ corner, before, after }] : [];
  });
}

function corners(outline: Outline, walls: Threshold[]): (Threshold | null)[] {
  return innerCorners(outline).flatMap(({ corner, before, after }) => {
    const back = wayOf(after);
    return [
      reach(corner, wayOf(before), walls, lengthOf(before)),
      reach(corner, [-back[0], -back[1]], walls, lengthOf(after)),
    ];
  });
}

/**
 * The two sides of a door: ends of walls and inner corners close together. The outer side of a
 * corner between two inner walls is one too. An end that meets a wall any other way is not. A line
 * that is the shortest for neither of its ends only passes by a door.
 */
function jambs(bars: Threshold[], outlines: Outline[], sides: Threshold[]): Threshold[] {
  const isPost = (end: Point, bar: Threshold) =>
    sides.every((side) => distance(end, side) > TOUCH_MM) &&
    bars.every((other) => other === bar || distance(end, other) > TOUCH_MM || isAtEnd(end, other));
  const posts = [
    ...bars.flatMap((bar) => bar.filter((end) => isPost(end, bar)).map((spot) => ({ spot, bar }))),
    ...outlines.flatMap(innerCorners).map(({ corner }) => ({ spot: corner, bar: null })),
  ];
  const doors = posts.flatMap((from, at) =>
    posts
      .slice(at + 1)
      .filter((to) => from.bar !== to.bar)
      .map((to): Threshold => [from.spot, to.spot])
      .filter((line) => lengthOf(line) > TOUCH_MM && lengthOf(line) <= DOOR_MM),
  );
  const isNearest = (spot: Point, line: Threshold) =>
    doors.every((other) => !other.includes(spot) || lengthOf(other) >= lengthOf(line));
  return doors.filter((line) => line.some((spot) => isNearest(spot, line)));
}

/** A line through the middle of the given one, from wall to wall. */
function acrossRoom(line: Threshold, walls: Threshold[]): Threshold | null {
  const middle: Point = [(line[0][0] + line[1][0]) / 2, (line[0][1] + line[1][1]) / 2];
  const [wayX, wayY] = wayOf(line);
  const [back, on] = [[-wayX, -wayY] as Point, [wayX, wayY] as Point].map((way) =>
    reach(middle, way, walls, Infinity, Infinity),
  );
  return back && on && lengthOf(line) > 0 ? [back[1], on[1]] : null;
}

const isAtEnd = (spot: Point, wall: Threshold) => wall.some((end) => lengthOf([spot, end]) <= TOUCH_MM);

/**
 * Walls the robot gave no proof of. A wall does not end in the open, so one with nothing close
 * ahead goes on to a corner, or turns and runs to the next wall. Of the ways the robot crossed no
 * wider than a door, it takes the one that was crossed the least.
 */
function hidden({ bars, outlines, sides, drives, doors }: Record<"bars" | "sides" | "drives" | "doors", Threshold[]> & {
  outlines: Outline[];
}): Threshold[] {
  const spots = outlines.flatMap(innerCorners).map(({ corner }) => corner);
  return bars.flatMap((bar) => {
    const others = [...sides, ...bars.filter((other) => other !== bar)];
    return bar.flatMap((end, at) => {
      const [wayX, wayY] = wayOf(at === 1 ? bar : [bar[1], bar[0]]);
      const isFree = others.every((wall) => distance(end, wall) > TOUCH_MM);
      const goesOn = (line: Threshold) => {
        const [x, y] = wayOf(line);
        return x * wayX + y * wayY > GOES_ON;
      };
      const hasDoor = doors.some(
        ([from, to]) => (from === end && goesOn([from, to])) || (to === end && goesOn([to, from])),
      );
      if (!isFree || hasDoor) {
        return [];
      }
      const onwards = spots
        .map((spot): Threshold => [end, spot])
        .filter(goesOn);
      const turned = ([[-wayY, wayX], [wayY, -wayX]] as Point[]).map((way) => reach(end, way, others, CUT_MM, CUT_MM));
      return [...onwards, ...turned]
        .filter((line) => line !== null)
        .filter((line) => lengthOf(line) <= CUT_MM)
        .map((line) => ({ line, open: openOf(line, drives) }))
        .filter(({ line, open }) => open <= DOOR_MM && open <= lengthOf(line) / 2)
        .sort((a, b) => a.open / lengthOf(a.line) - b.open / lengthOf(b.line))
        .slice(0, 1)
        .map(({ line }) => line);
    });
  });
}

const legsOf = (segment: number[]): Threshold[] =>
  Array.from({ length: Math.max(0, segment.length / 2 - 1) }, (_, at) => [
    [segment[at * 2], segment[at * 2 + 1]],
    [segment[at * 2 + 2], segment[at * 2 + 3]],
  ]);

/** How much of a line the robot drove over, in millimetres. */
function openOf(line: Threshold, drives: Threshold[]): number {
  const [[fromX, fromY], [wayX, wayY]] = [line[0], wayOf(line)];
  let open = 0;
  for (let at = 0; at < lengthOf(line); at += STEP_MM) {
    const spot: Point = [fromX + wayX * at, fromY + wayY * at];
    open += drives.some((leg) => distance(spot, leg) < ROBOT_MM) ? STEP_MM : 0;
  }
  return open;
}

function distance([x, y]: Point, [from, to]: Threshold): number {
  const [wayX, wayY] = wayOf([from, to]);
  const along = Math.min(lengthOf([from, to]), Math.max(0, (x - from[0]) * wayX + (y - from[1]) * wayY));
  return Math.hypot(x - from[0] - wayX * along, y - from[1] - wayY * along);
}

/** The line from here to the next wall, unless that is too far for a wall this long. */
function reach(from: Point, [wayX, wayY]: Point, walls: Threshold[], length: number, widest = WIDEST_MM): Threshold | null {
  let nearest = Infinity;
  for (const [[startX, startY], [endX, endY]] of walls) {
    const [overX, overY] = [endX - startX, endY - startY];
    const cross = wayX * overY - wayY * overX;
    if (Math.abs(cross) < 1e-6) {
      continue;
    }
    const [toX, toY] = [startX - from[0], startY - from[1]];
    const along = (toX * overY - toY * overX) / cross;
    const share = (toX * wayY - toY * wayX) / cross;
    if (along > -SKIP_MM && share >= -0.001 && share <= 1.001) {
      nearest = Math.min(nearest, along > SKIP_MM ? along : Infinity);
    }
  }
  return nearest < Infinity && nearest <= Math.max(DOOR_MM, Math.min(length, widest))
    ? [from, [from[0] + wayX * nearest, from[1] + wayY * nearest]]
    : null;
}

type Lines = { outlines: Outline[]; bars: Threshold[]; found: Threshold[]; drawn: Threshold[]; joins: Threshold[] };

type Settled = { rooms: Room[]; thresholds: Threshold[]; isBetween: (line: Threshold) => boolean };

function gridOf(outlines: Outline[]): Grid {
  const spots = outlines.flat();
  const left = Math.min(...spots.map(([x]) => x)) - CELL_MM;
  const low = Math.min(...spots.map(([, y]) => y)) - CELL_MM;
  const width = Math.ceil((Math.max(...spots.map(([x]) => x)) - left) / CELL_MM) + 1;
  const height = Math.ceil((Math.max(...spots.map(([, y]) => y)) - low) / CELL_MM) + 1;
  return {
    width,
    height,
    cell: CELL_MM,
    placeOf: (at) => [((at % width) + 0.5) * CELL_MM + left, (Math.floor(at / width) + 0.5) * CELL_MM + low],
    at: ([x, y]) => Math.floor((y - low) / CELL_MM) * width + Math.floor((x - left) / CELL_MM),
  };
}

const floorOf = ({ width, height, placeOf }: Grid, outlines: Outline[]) =>
  new Uint8Array(width * height).map((_, at) => (outlines.some((outline) => holds(outline, placeOf(at))) ? 1 : 0));

/** The squares a line goes through, without a gap at their corners. */
function cellsOn([from, to]: Threshold, { width, cell, at: cellAt }: Grid): number[] {
  const cells: number[] = [];
  const steps = Math.max(1, Math.ceil(lengthOf([from, to]) / (cell / 4)));
  let last = -1;
  for (let step = 0; step <= steps; step += 1) {
    const at = cellAt([from[0] + ((to[0] - from[0]) * step) / steps, from[1] + ((to[1] - from[1]) * step) / steps]);
    const column = at % width;
    if (last >= 0 && last % width !== column && Math.floor(last / width) !== Math.floor(at / width)) {
      cells.push(last + (column - (last % width)));
    }
    cells.push(at);
    last = at;
  }
  return cells;
}

/**
 * Fills the floor between the lines. With `zones` it is divided by them instead, and the lines that
 * were found are only drawn.
 */
function settle({ outlines, bars, found, drawn, joins }: Lines, zones: Int32Array | null = null): Settled {
  if (outlines.flat().length === 0) {
    return { rooms: [], thresholds: [], isBetween: () => false };
  }
  const grid = gridOf(outlines);
  const { width, placeOf } = grid;
  const marks = Int32Array.from(floorOf(grid, outlines), (isFloor) => (isFloor === 1 ? OPEN : NOWHERE));
  const draw = (line: Threshold, mark: number) =>
    cellsOn(line, grid).forEach((at) => {
      if (marks[at] === OPEN) {
        marks[at] = mark;
      }
    });
  bars.forEach((bar) => draw(bar, NOWHERE));
  drawn.forEach((line) => draw(line, DRAWN));
  if (!zones) {
    found.forEach((line) => draw(line, THRESHOLD));
  }
  const smallest = zones ? SMALLEST_DRAWN_MM2 : SMALLEST_MM2;

  const around = (at: number) => [at - 1, at + 1, at - width, at + width];
  let count = 0;
  const sizes = [0];
  for (let from = 0; from < marks.length; from += 1) {
    if (marks[from] !== OPEN) {
      continue;
    }
    count += 1;
    const open = [from];
    marks[from] = count;
    let size = 0;
    while (open.length > 0) {
      const at = open.pop()!;
      size += 1;
      for (const next of around(at)) {
        if (marks[next] === OPEN && (!zones || zones[next] === zones[at])) {
          marks[next] = count;
          open.push(next);
        }
      }
    }
    sizes.push(size);
  }

  const owner = sizes.map((_, at) => at);
  const own = (mark: number): number => (owner[mark] === mark ? mark : own(owner[mark]));
  const shared = (lines: number[]) => {
    const widths = new Map<string, number>();
    marks.forEach((mark, at) => {
      if (lines.includes(mark)) {
        const rooms = [...new Set(around(at).map((next) => marks[next]).filter((next) => next > 0).map(own))];
        rooms.forEach((a) => rooms.forEach((b) => a < b && widths.set(`${a},${b}`, (widths.get(`${a},${b}`) ?? 0) + 1)));
      }
    });
    return [...widths].map(([key, wide]) => ({ pair: key.split(",").map(Number), wide }));
  };
  for (let round = 0; round < count; round += 1) {
    const small = [...owner.keys()]
      .filter((at) => at > 0 && owner[at] === at && sizes[at] * CELL_MM ** 2 < smallest)
      .sort((a, b) => sizes[a] - sizes[b]);
    const links = shared([THRESHOLD]);
    const join = small
      .map((at) => links.filter(({ pair }) => pair.includes(at)).sort((a, b) => b.wide - a.wide)[0])
      .find((link) => link !== undefined);
    if (!join) {
      break;
    }
    const [a, b] = join.pair;
    const [into, from] = sizes[a] >= sizes[b] ? [a, b] : [b, a];
    owner[from] = into;
    sizes[into] += sizes[from];
  }
  const markAt = (place: Point) => marks[grid.at(place)] ?? NOWHERE;
  for (const [a, b] of joins.map((places) => places.map(markAt))) {
    if (a > 0 && b > 0 && own(a) !== own(b)) {
      owner[own(b)] = own(a);
    }
  }

  const isLine = (mark: number) => mark === THRESHOLD || mark === DRAWN;
  const byHand = new Set(shared([DRAWN]).flatMap(({ pair }) => pair));
  const links = [...shared([THRESHOLD, DRAWN]), ...(zones ? touching(marks, width, own) : [])];
  const cells = new Map<number, number[]>();
  marks.forEach((mark, at) => {
    const near = isLine(mark) ? around(at).map((next) => marks[next]).find((next) => next > 0) : mark;
    if (near !== undefined && near > 0) {
      const room = cells.get(own(near)) ?? [];
      room.push(at);
      cells.set(own(near), room);
    }
  });
  const kept = [...cells]
    .filter(([mark, all]) => all.length * CELL_MM ** 2 >= (byHand.has(mark) ? SMALLEST_DRAWN_MM2 : smallest))
    .sort(([, a], [, b]) => b.length - a.length);
  const rooms = kept.map(([mark, all]): Room => ({
    area: all.length * CELL_MM ** 2,
    middle: placeOf(deepest(all, width)),
    cells: all.map(placeOf),
    next: links
      .filter(({ pair }) => pair.includes(mark))
      .map(({ pair }) => kept.findIndex(([other]) => other === pair[pair[0] === mark ? 1 : 0]))
      .filter((at) => at >= 0),
  }));
  const isBetween = (line: Threshold) =>
    (zones ? BESIDE_JOGS : [BESIDE_CELLS]).some((cells) => {
      const beside = sidesAt(line, cells).map(markAt);
      return beside.every((mark) => mark > 0) && own(beside[0]) !== own(beside[1]);
    });
  return { rooms, thresholds: [...drawn, ...found].filter(isBetween), isBetween };
}

/** Rooms that lie side by side without a line between them. */
function touching(marks: Int32Array, width: number, own: (mark: number) => number): { pair: number[]; wide: number }[] {
  const widths = new Map<string, number>();
  marks.forEach((mark, at) => {
    for (const next of [marks[at + 1] ?? NOWHERE, marks[at + width] ?? NOWHERE]) {
      if (mark > 0 && next > 0 && own(mark) !== own(next)) {
        const key = [own(mark), own(next)].sort((a, b) => a - b).join(",");
        widths.set(key, (widths.get(key) ?? 0) + 1);
      }
    }
  });
  return [...widths].map(([key, wide]) => ({ pair: key.split(",").map(Number), wide }));
}

function holds(outline: Outline, [x, y]: Point): boolean {
  return outline.reduce((inside, [fromX, fromY], at) => {
    const [toX, toY] = outline[(at + 1) % outline.length];
    const isCrossed = fromY > y !== toY > y && x < fromX + ((y - fromY) / (toY - fromY)) * (toX - fromX);
    return isCrossed ? !inside : inside;
  }, false);
}

/** The middle of what is left last when the room is peeled from its edge inwards. */
function deepest(cells: number[], width: number): number {
  let left = new Set(cells);
  for (;;) {
    const inner = [...left].filter((at) => [at - 1, at + 1, at - width, at + width].every((next) => left.has(next)));
    if (inner.length === 0) {
      const all = [...left].map((at) => ({ at, x: at % width, y: Math.floor(at / width) }));
      const x = all.reduce((sum, cell) => sum + cell.x, 0) / all.length;
      const y = all.reduce((sum, cell) => sum + cell.y, 0) / all.length;
      const off = (cell: { x: number; y: number }) => Math.hypot(cell.x - x, cell.y - y);
      return all.reduce((best, cell) => (off(cell) < off(best) ? cell : best)).at;
    }
    left = new Set(inner);
  }
}
