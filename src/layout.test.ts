import { describe, expect, it } from "vitest";
import { divide, join, namesOf, numbersOf, nameRoom, NO_LAYOUT, type Ground, type Layout } from "./layout";
import type { Home } from "./outline";
import { divideRooms } from "./rooms";

const open: Ground = {
  home: { outlines: [[[0, 0], [6_000, 0], [6_000, 8_000], [0, 8_000]]], partitions: [] } as unknown as Home,
  walls: 0,
  runs: [],
};
const roomsOf = (layout: Layout) => divideRooms(open.home, open.walls, layout).rooms;

describe("a layout", () => {
  const cut = divide(NO_LAYOUT, open, [[1_000, 2_000], [5_000, 2_200]])!;

  it("divides a room along the walls when the line is nearly straight", () => {
    expect(cut.dividers).toEqual([[[998, 2_100], [5_002, 2_100]]]);
    expect(roomsOf(cut)).toHaveLength(2);
  });

  it("is left alone by a line that divides nothing", () => {
    expect(divide(NO_LAYOUT, open, [[1_000, 2_000], [1_100, 2_000]])).toBeNull();
    expect(divide(NO_LAYOUT, open, [[9_000, 2_000], [12_000, 2_000]])).toBeNull();
    expect(divide(cut, open, [[1_000, 2_100], [5_000, 2_100]])).toBeNull();
  });

  it("names a room, renames it, and forgets an empty name", () => {
    const [big, small] = roomsOf(cut);
    const named = nameRoom(nameRoom(cut, small, " Kitchen "), big, "Living room");
    expect(namesOf(roomsOf(named), named)).toEqual(["Living room", "Kitchen"]);
    expect(namesOf([small], nameRoom(named, small, "Bar"))).toEqual(["Bar"]);
    expect(nameRoom(named, small, "").names).toHaveLength(1);
  });

  it("gives a name to one room only when a line is drawn close to it", () => {
    const named = { ...cut, names: [{ place: [3_000, 2_150] as [number, number], name: "Kitchen" }] };
    expect(namesOf(roomsOf(named), named).filter((name) => name !== null)).toEqual(["Kitchen"]);
  });

  it("lists every number the robot has in a room", () => {
    const [big, small] = roomsOf(cut);
    const numbers = [{ place: big.middle, number: 9 }, { place: big.cells[0], number: 4 }, { place: small.middle, number: 1 }];
    expect(numbersOf([big, small], { ...cut, numbers })).toEqual([[4, 9], [1]]);
  });

  it("takes a drawn line back when its two rooms are joined, and keeps the name of the first", () => {
    const [big, small] = roomsOf(cut);
    const named = nameRoom(nameRoom(cut, small, "Kitchen"), big, "Living room");
    const joined = join(named, open, small, big);
    expect(joined.dividers).toEqual([]);
    expect(joined.joins).toEqual([]);
    expect(namesOf(roomsOf(joined), joined)).toEqual(["Kitchen"]);
  });
});
