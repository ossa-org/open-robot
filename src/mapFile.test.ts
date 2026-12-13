import { expect, it } from "vitest";
import { NO_LAYOUT } from "./layout";
import { mapFile } from "./mapFile";
import type { Run } from "./types";

const around = [0, 0, 5_000, 0, 5_000, 4_000, 0, 4_000, 0, 0];
const run = (id: string, mapId: string | null, startedAt: number): Run => ({
  id,
  kind: "mapping",
  mapId,
  startedAt,
  segments: [around],
});

it("holds the drives and the walls, and nothing that names the robot or its map", () => {
  const text = mapFile({
    runs: [run("mission-b", "secret-home", 1_700_000_500), run("mission-a", "secret-draft", 1_700_000_000)],
    live: null,
    mapId: "secret-home",
    rooms: [{ id: "4", name: "Kitchen" }],
    layout: { ...NO_LAYOUT, names: [{ place: [2_000, 2_000], name: "Studio" }] },
  });
  const file = JSON.parse(text);
  expect(file.runs.map(({ map, secondsAfterFirst }: { map: number; secondsAfterFirst: number }) => [map, secondsAfterFirst])).toEqual([
    [2, 0],
    [1, 500],
  ]);
  expect(file.runs[0].segments).toEqual([around]);
  expect(file.outlines).toHaveLength(1);
  expect(file.rooms.map(({ name }: { name: string }) => name)).toEqual(["Studio"]);
  expect(file.robotRooms).toEqual([{ number: "4", name: "Kitchen" }]);
  expect(text).not.toMatch(/secret|mission|1700000/);
});

it("is empty but valid before the first drive", () => {
  const file = JSON.parse(mapFile({ runs: [], live: null, mapId: null, rooms: [], layout: NO_LAYOUT }));
  expect([file.runs, file.outlines, file.rooms]).toEqual([[], [], []]);
});
