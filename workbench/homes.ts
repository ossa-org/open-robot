import type { Run } from "../src/types";

/** Made-up homes with known rooms, and the drives a robot would report in them. */

type Point = [number, number];
type Box = { x: number; y: number; width: number; height: number };
type Door = { x: number; y: number; isUpright: boolean; width: number };

export const KINDS = ["studio", "flat", "corridor", "open plan", "corner"] as const;
export type Kind = (typeof KINDS)[number];

/** `visited` adds a drive to every single room. `lost` is how often the robot loses its position, and `wobble` how far off it is, in mm. */
export type Conditions = { furniture: boolean; cleaned: boolean; visited?: boolean; wobble: number; lost: number };

/** A room can be made of several boxes that are open to each other. `things` is the furniture. All of it is in map mm. */
export type MadeUpHome = { kind: Kind; rooms: Point[][][]; things: Point[][]; runs: Run[] };

const WALL_MM = 120;
const CELL_MM = 50;
const ROBOT_MM = 175;
const NARROWEST_MM = 1_700;
const LANE_MM = 300;
const REPORT_MM = 180;

type Random = () => number;

/** The same seed always gives the same numbers. */
function randomFrom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

type Layout = { rooms: Box[][]; doors: Door[] };

const between = (random: Random, low: number, high: number) => low + random() * (high - low);

/** Splits a box again and again. Every split is a wall with one door. */
function split(random: Random, box: Box, doors: Door[], largest: number): Box[] {
  const isWide = box.width > box.height;
  const length = isWide ? box.width : box.height;
  const breadth = isWide ? box.height : box.width;
  if (length < NARROWEST_MM * 2 + WALL_MM || (box.width * box.height) / 1e6 < largest) {
    return [box];
  }
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const cut = between(random, NARROWEST_MM, length - NARROWEST_MM);
    const at = (isWide ? box.x : box.y) + cut;
    const isInDoor = doors.some((door) => {
      const [along, beside] = isWide ? [door.x, door.y] : [door.y, door.x];
      const start = isWide ? box.y : box.x;
      return door.isUpright !== isWide && Math.abs(along - at) < 700 && beside > start - 300 && beside < start + breadth + 300;
    });
    if (isInDoor) {
      continue;
    }
    const width = between(random, 750, 950);
    const place = (isWide ? box.y : box.x) + between(random, width / 2 + 150, breadth - width / 2 - 150);
    doors.push(isWide ? { x: at, y: place, isUpright: true, width } : { x: place, y: at, isUpright: false, width });
    const [near, far] = [cut - WALL_MM / 2, length - cut - WALL_MM / 2];
    const parts: Box[] = isWide
      ? [{ ...box, width: near }, { ...box, x: at + WALL_MM / 2, width: far }]
      : [{ ...box, height: near }, { ...box, y: at + WALL_MM / 2, height: far }];
    return parts.flatMap((part) => split(random, part, doors, largest));
  }
  return [box];
}

/** Rooms on both sides of a corridor, each with a door to it. */
function corridor(random: Random): Layout {
  const [width, breadth] = [between(random, 8_000, 12_000), between(random, 1_100, 1_500)];
  const doors: Door[] = [];
  const rooms: Box[][] = [[{ x: 0, y: 0, width, height: breadth }]];
  for (const side of [-1, 1]) {
    const depth = between(random, 2_600, 4_200);
    const count = 2 + Math.floor(random() * 2);
    let start = 0;
    for (let room = 0; room < count; room += 1) {
      const left = count - room;
      const share = (width - start - WALL_MM * (left - 1)) / left;
      const size = left === 1 ? width - start : share * between(random, 0.75, 1.2);
      const y = side > 0 ? breadth + WALL_MM : -WALL_MM - depth;
      rooms.push([{ x: start, y, width: size, height: depth }]);
      const door = between(random, 750, 950);
      doors.push({
        x: start + between(random, door / 2 + 150, size - door / 2 - 150),
        y: side > 0 ? breadth + WALL_MM / 2 : -WALL_MM / 2,
        isUpright: false,
        width: door,
      });
      start += size + WALL_MM;
    }
  }
  return { rooms, doors };
}

function layOut(random: Random, kind: Kind): Layout {
  if (kind === "corridor") {
    return corridor(random);
  }
  const doors: Door[] = [];
  if (kind === "studio") {
    const [width, height] = [between(random, 3_500, 6_500), between(random, 3_000, 5_000)];
    return { rooms: [[{ x: 0, y: 0, width, height }]], doors };
  }
  const whole = { x: 0, y: 0, width: between(random, 6_500, 11_500), height: between(random, 5_000, 9_000) };
  const rooms = split(random, whole, doors, between(random, 12, 22)).map((box) => [box]);
  if (kind === "open plan") {
    const opened = doors.findIndex((door) => roomsAt(rooms, door).every((at) => at >= 0));
    if (opened >= 0) {
      const door = doors.splice(opened, 1)[0];
      const [from, to] = roomsAt(rooms, door);
      const link = opening(rooms[from][0], rooms[to][0], door.isUpright);
      rooms[from] = [...rooms[from], link, ...rooms[to]];
      rooms.splice(to, 1);
    }
  }
  if (kind === "corner") {
    const spare = rooms.findIndex(([{ x, y }], at) => {
      const isCorner = x === 0 && y === 0;
      return isCorner && rooms.length > 3 && doors.filter((door) => roomsAt(rooms, door).includes(at)).length === 1;
    });
    if (spare >= 0) {
      doors.splice(doors.findIndex((door) => roomsAt(rooms, door).includes(spare)), 1);
      rooms.splice(spare, 1);
    }
  }
  return { rooms, doors };
}

/** Where the wall between two boxes was, as wide as both of them are there. */
function opening(a: Box, b: Box, isUpright: boolean): Box {
  if (isUpright) {
    const [low, high] = [Math.max(a.y, b.y), Math.min(a.y + a.height, b.y + b.height)];
    const x = Math.min(a.x + a.width, b.x + b.width);
    return { x: x - 1, y: low, width: WALL_MM + 2, height: high - low };
  }
  const [left, right] = [Math.max(a.x, b.x), Math.min(a.x + a.width, b.x + b.width)];
  const y = Math.min(a.y + a.height, b.y + b.height);
  return { x: left, y: y - 1, width: right - left, height: WALL_MM + 2 };
}

const isIn = ({ x, y, width, height }: Box, [atX, atY]: Point) =>
  atX >= x && atX <= x + width && atY >= y && atY <= y + height;

/** The rooms on the two sides of a door. */
function roomsAt(rooms: Box[][], { x, y, isUpright }: Door): number[] {
  const sides: Point[] = isUpright ? [[x - 200, y], [x + 200, y]] : [[x, y - 200], [x, y + 200]];
  return sides.map((side) => rooms.findIndex((room) => room.some((box) => isIn(box, side))));
}

/** A cupboard against a wall and a table in the middle. Nothing stands in front of a door. */
function furnish(random: Random, { rooms, doors }: Layout): Box[] {
  return rooms.flatMap((room) => {
    const { x, y, width, height } = room[0];
    const things: Box[] = [];
    if (random() < 0.8) {
      const [long, deep] = [between(random, 600, 1_700), between(random, 350, 650)];
      const isLevel = random() < 0.5;
      const size = isLevel ? { width: long, height: deep } : { width: deep, height: long };
      const [spareX, spareY] = [Math.max(0, width - size.width), Math.max(0, height - size.height)];
      const isFar = random() < 0.5;
      things.push({
        x: x + (isLevel ? random() * spareX : isFar ? spareX : 0),
        y: y + (isLevel ? (isFar ? spareY : 0) : random() * spareY),
        ...size,
      });
    }
    if (width > 2_800 && height > 2_800 && random() < 0.6) {
      things.push({ x: x + width / 2 - 400, y: y + height / 2 - 300, width: 800, height: 600 });
    }
    return things.filter((thing) =>
      doors.every((door) => {
        const grown = { x: thing.x - 750, y: thing.y - 750, width: thing.width + 1_500, height: thing.height + 1_500 };
        return !isIn(grown, [door.x, door.y]);
      }),
    );
  });
}

/** Where the middle of the robot can be. */
class Ground {
  readonly columns: number;
  readonly rows: number;
  readonly free: Uint8Array;
  private readonly left: number;
  private readonly low: number;

  constructor({ rooms, doors }: Layout, things: Box[]) {
    const passages = doors.map(({ x, y, isUpright, width }): Box => {
      const [over, up] = isUpright ? [WALL_MM + 2, width] : [width, WALL_MM + 2];
      return { x: x - over / 2, y: y - up / 2, width: over, height: up };
    });
    const open = [...rooms.flat(), ...passages];
    this.left = Math.min(...open.map(({ x }) => x)) - CELL_MM * 3;
    this.low = Math.min(...open.map(({ y }) => y)) - CELL_MM * 3;
    this.columns = Math.ceil((Math.max(...open.map(({ x, width }) => x + width)) - this.left) / CELL_MM) + 3;
    this.rows = Math.ceil((Math.max(...open.map(({ y, height }) => y + height)) - this.low) / CELL_MM) + 3;
    const count = this.columns * this.rows;
    const solid = Uint8Array.from({ length: count }, (_, at) => {
      const spot = this.placeOf(at);
      return open.some((box) => isIn(box, spot)) && !things.some((thing) => isIn(thing, spot)) ? 0 : 1;
    });
    const reach = Math.ceil(ROBOT_MM / CELL_MM);
    const disc: Point[] = [];
    for (let row = -reach; row <= reach; row += 1) {
      for (let column = -reach; column <= reach; column += 1) {
        if (Math.hypot(row, column) * CELL_MM < ROBOT_MM) {
          disc.push([column, row]);
        }
      }
    }
    this.free = Uint8Array.from({ length: count }, (_, at) =>
      solid[at] === 0 && disc.every(([column, row]) => solid[at + row * this.columns + column] === 0) ? 1 : 0,
    );
  }

  placeOf(at: number): Point {
    return [((at % this.columns) + 0.5) * CELL_MM + this.left, (Math.floor(at / this.columns) + 0.5) * CELL_MM + this.low];
  }

  around(at: number): number[] {
    return [at - 1, at + 1, at - this.columns, at + this.columns];
  }

  /** The shortest way from one place to the nearest that fits, or nothing when there is none. */
  wayTo(from: number, fits: (at: number) => boolean): number[] {
    const before = new Map([[from, from]]);
    const open = [from];
    for (let next = 0; next < open.length; next += 1) {
      const at = open[next];
      if (fits(at)) {
        const way = [at];
        while (way[0] !== from) {
          way.unshift(before.get(way[0])!);
        }
        return way;
      }
      for (const beside of this.around(at)) {
        if (this.free[beside] === 1 && !before.has(beside)) {
          before.set(beside, at);
          open.push(beside);
        }
      }
    }
    return [];
  }

  /** The places with a wall or furniture beside them. */
  edge(): Set<number> {
    const edge = new Set<number>();
    this.free.forEach((free, at) => {
      const near = [...this.around(at), at - this.columns - 1, at - this.columns + 1, at + this.columns - 1, at + this.columns + 1];
      if (free === 1 && near.some((beside) => this.free[beside] === 0)) {
        edge.add(at);
      }
    });
    return edge;
  }
}

/** Along every wall and around every table, as a robot does that maps. */
function followWalls(ground: Ground, start: number): number[] {
  const left = ground.edge();
  const path = [start];
  while (left.size > 0) {
    const way = ground.wayTo(path[path.length - 1], (at) => left.has(at));
    if (way.length === 0) {
      break;
    }
    path.push(...way.slice(1));
    left.delete(way[way.length - 1]);
  }
  return path;
}

/** Back and forth through every room. */
function sweep(ground: Ground, rooms: Box[][], start: number): number[] {
  const path = [start];
  for (const box of rooms.flat()) {
    const lanes: number[][] = [];
    for (let row = 0; row < ground.rows; row += Math.round(LANE_MM / CELL_MM)) {
      let lane: number[] = [];
      for (let column = 0; column < ground.columns; column += 1) {
        const at = row * ground.columns + column;
        if (ground.free[at] === 1 && isIn(box, ground.placeOf(at))) {
          lane.push(at);
        } else if (lane.length > 0) {
          lanes.push(lane);
          lane = [];
        }
      }
    }
    for (const lane of lanes) {
      const ends = new Set([lane[0], lane[lane.length - 1]]);
      const way = ground.wayTo(path[path.length - 1], (at) => ends.has(at));
      if (way.length > 0) {
        path.push(...way.slice(1), ...(way[way.length - 1] === lane[0] ? lane : [...lane].reverse()).slice(1));
      }
    }
  }
  return path;
}

/** What the robot reports of a drive: a point now and then, a little off, with gaps. */
function report(random: Random, ground: Ground, path: number[], { wobble, lost }: Conditions): Point[][] {
  const parts: Point[][] = [[]];
  let [offX, offY] = [0, 0];
  const step = Math.round(REPORT_MM / CELL_MM);
  for (let at = 0; at < path.length; at += step) {
    if (random() < lost) {
      at += Math.round(between(random, 1_000, 4_000) / CELL_MM);
      parts.push([]);
      continue;
    }
    offX = offX * 0.8 + (random() - 0.5) * wobble;
    offY = offY * 0.8 + (random() - 0.5) * wobble;
    const [x, y] = ground.placeOf(path[at]);
    parts[parts.length - 1].push([x + offX, y + offY]);
  }
  return parts.filter((part) => part.length > 1);
}

/** A home, and the mapping run through it. A cleaning run follows when it is `cleaned`. */
export function makeHome(seed: number, kind: Kind, conditions: Conditions): MadeUpHome {
  const random = randomFrom(seed);
  const layout = layOut(random, kind);
  const things = conditions.furniture ? furnish(random, layout) : [];
  const ground = new Ground(layout, things);
  const start = [...ground.edge()][0];
  const turn = (random() - 0.5) * 1.4;
  const [originX, originY] = ground.placeOf(start);
  const onMap = ([x, y]: Point): Point => [
    (x - originX) * Math.cos(turn) - (y - originY) * Math.sin(turn),
    (x - originX) * Math.sin(turn) + (y - originY) * Math.cos(turn),
  ];
  const runOf = (id: string, kindOfRun: Run["kind"], path: number[], startedAt: number): Run => ({
    id,
    kind: kindOfRun,
    mapId: "home",
    startedAt,
    segments: report(random, ground, path, conditions).map((part) => part.flatMap(onMap)),
  });
  const mapping = runOf("mapping", "mapping", followWalls(ground, start), 1);
  const visit = (room: Box[], at: number): Run => {
    const path = sweep(ground, [room], start);
    const home = ground.wayTo(path[path.length - 1], (place) => place === start);
    return { ...runOf(`visit ${at}`, "clean", [...path, ...home.slice(1)], at + 3), room: at * 2 + 1 };
  };
  const cornersOf = ({ x, y, width, height }: Box) =>
    ([[x, y], [x + width, y], [x + width, y + height], [x, y + height]] as Point[]).map(onMap);
  return {
    kind,
    rooms: layout.rooms.map((room) => room.map(cornersOf)),
    things: things.map(cornersOf),
    runs: [
      ...(conditions.visited ? layout.rooms.map(visit) : []),
      ...(conditions.cleaned ? [runOf("clean", "clean", sweep(ground, layout.rooms, start), 2)] : []),
      mapping,
    ],
  };
}
