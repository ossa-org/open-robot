import type { Layout } from "./layout";
import { runsOnMap } from "./model";
import { roomsOfHome } from "./roomsOfHome";
import { obstaclesOf } from "./obstacles";
import type { Room, Run } from "./types";

type MapFileSource = { runs: Run[]; live: Run | null; mapId: string | null; rooms: Room[]; layout: Layout };

/**
 * The map as a file: every stored drive, the walls and rooms estimated from them, and the room
 * numbers the robot named. Names, lines and walls a person added are in it too. Lengths are
 * millimetres from the origin of the robot's map. It holds no robot id, address or password. Maps
 * are numbered instead of named, and times count from the first drive.
 */
export function mapFile({ runs, live, mapId, rooms, layout }: MapFileSource): string {
  const { past, current } = runsOnMap(runs, live, mapId);
  const divided = roomsOfHome(past, current, layout);
  const { plan } = divided;
  const all = [...runs.filter((run) => run.id !== live?.id || run.mapId !== live.mapId), ...(live ? [live] : [])].sort(
    (a, b) => a.startedAt - b.startedAt,
  );
  const maps = [...new Set([mapId, ...all.map((run) => run.mapId)].filter((id) => id !== null))];
  const numberOf = (id: string | null) => (id === null ? null : maps.indexOf(id) + 1);
  return `${JSON.stringify({
    format: "open-robot-map",
    version: 1,
    unit: "mm",
    map: numberOf(mapId),
    wallDirection: plan.walls,
    base: plan.base,
    outlines: plan.home.outlines,
    partitions: plan.home.partitions,
    thresholds: divided.thresholds,
    obstacles: obstaclesOf(plan.home, [...past, ...current], plan.walls),
    rooms: divided.rooms.map((room, at) => ({
      name: divided.names[at],
      numbers: divided.numbers[at],
      squareMetres: room.area / 1e6,
      middle: room.middle,
    })),
    drawn: { dividers: layout.dividers, joins: layout.joins, walls: layout.walls, gone: layout.gone },
    robotRooms: rooms.map(({ id, name }) => ({ number: id, name })),
    runs: all.map((run) => ({
      kind: run.kind,
      room: run.room ?? null,
      map: numberOf(run.mapId),
      secondsAfterFirst: run.startedAt - all[0].startedAt,
      segments: run.segments,
    })),
  })}\n`;
}
