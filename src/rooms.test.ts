import { expect, it } from "vitest";
import type { Home } from "./outline";
import { divideRooms } from "./rooms";
import type { Run } from "./types";

const box = (width: number, height: number): Home["outlines"][number] => [
  [0, 0],
  [width, 0],
  [width, height],
  [0, height],
];

const turned = (home: Home, by: number): Home => {
  const turn = ([x, y]: [number, number]): [number, number] => [
    x * Math.cos(by) - y * Math.sin(by),
    x * Math.sin(by) + y * Math.cos(by),
  ];
  return {
    outlines: home.outlines.map((outline) => outline.map(turn)),
    partitions: home.partitions.map(([from, to]) => [turn(from), turn(to)]),
  } as Home;
};

const twoRooms = {
  outlines: [box(8_000, 4_000)],
  partitions: [
    [
      [4_000, 0],
      [4_000, 3_000],
    ],
  ],
} as unknown as Home;

it("keeps a home without inner walls as one room", () => {
  const { rooms, thresholds } = divideRooms({ outlines: [box(5_000, 4_000)], partitions: [] } as unknown as Home, 0);
  expect(rooms).toHaveLength(1);
  expect(thresholds).toEqual([]);
});

it("ends a room at the door in an inner wall", () => {
  const { rooms, thresholds } = divideRooms(twoRooms, 0);
  expect(rooms).toHaveLength(2);
  expect(thresholds).toHaveLength(1);
  rooms.forEach(({ area }) => expect(Math.abs(area / 1e6 - 16)).toBeLessThan(1));
});

it("finds the same rooms in a home that lies at an angle", () => {
  const { rooms } = divideRooms(turned(twoRooms, 0.4), 0.4);
  expect(rooms).toHaveLength(2);
});

it("leaves a wide opening beside a short wall open", () => {
  const home = { ...twoRooms, partitions: [[[4_000, 0], [4_000, 1_000]]] } as unknown as Home;
  expect(divideRooms(home, 0).rooms).toHaveLength(1);
});

it("has no rooms without a floor", () => {
  expect(divideRooms({ outlines: [], partitions: [] } as unknown as Home, 0)).toMatchObject({ rooms: [], thresholds: [] });
});

it("carries a wall on to a corner further away when the robot crossed only a door's width", () => {
  const home = {
    outlines: [[[0, 0], [2_000, 0], [2_000, -3_000], [8_000, -3_000], [8_000, 4_000], [0, 4_000]]],
    partitions: [[[4_300, 500], [8_000, 500]]],
  } as unknown as Home;
  const run = (segments: number[][]): Run => ({ id: "a", kind: "mapping", mapId: null, startedAt: 0, segments });
  const through = run([[3_000, -2_000, 3_000, 3_000]]);
  const everywhere = run([2_200, 2_500, 2_800, 3_100, 3_400, 3_700, 4_000].map((x) => [x, -2_000, x, 3_000]));
  expect(divideRooms(home, 0, { runs: [through] }).rooms).toHaveLength(2);
  expect(divideRooms(home, 0, { runs: [everywhere] }).rooms).toHaveLength(1);
});

it("turns a wall that ends in the open where the robot crossed the least", () => {
  const home = {
    outlines: [[[0, 0], [8_000, 0], [8_000, 5_000], [0, 5_000]]],
    partitions: [[[4_000, 2_500], [8_000, 2_500]]],
  } as unknown as Home;
  const run: Run = {
    id: "a",
    kind: "mapping",
    mapId: null,
    startedAt: 0,
    segments: [[200, 200, 3_700, 200, 3_700, 4_800], [3_700, 1_200, 7_800, 1_200], [3_700, 3_000, 7_800, 3_000], [3_700, 3_600, 7_800, 3_600], [3_700, 4_200, 7_800, 4_200]],
  };
  const { rooms, thresholds } = divideRooms(home, 0, { runs: [run] });
  expect(rooms).toHaveLength(2);
  expect(thresholds).toHaveLength(1);
  expect(thresholds[0].map(([x, y]) => [Math.round(x), Math.round(y)])).toEqual([[4_000, 2_500], [4_000, 0]]);
});

it("divides an open space where a person drew a line, from wall to wall", () => {
  const open = { outlines: [box(5_000, 6_000)], partitions: [] } as unknown as Home;
  const { rooms, thresholds } = divideRooms(open, 0, { dividers: [[[2_000, 2_000], [3_000, 2_000]]] });
  expect(rooms).toHaveLength(2);
  [20, 10].forEach((size, at) => expect(Math.abs(rooms[at].area / 1e6 - size)).toBeLessThan(1));
  expect(thresholds).toEqual([[[0, 2_000], [5_000, 2_000]]]);
});

it("keeps a corner a person cut off, however small it is for a room", () => {
  const open = { outlines: [box(5_000, 4_000)], partitions: [] } as unknown as Home;
  expect(divideRooms(open, 0, { dividers: [[[1_000, 200], [4_000, 200]]] }).rooms).toHaveLength(2);
});

it("puts two rooms together when a person says they are one", () => {
  const { rooms } = divideRooms(twoRooms, 0);
  expect(rooms.map(({ next }) => next)).toEqual([[1], [0]]);
  const joined = divideRooms(twoRooms, 0, { joins: [[rooms[0].middle, rooms[1].middle]] });
  expect(joined.rooms).toHaveLength(1);
  expect(joined.thresholds).toEqual([]);
});
