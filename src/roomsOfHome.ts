import { namesOf, numbersOf, type Layout } from "./layout";
import { keepSurvey, type Plan } from "./plan";
import { divideRooms, type Rooms } from "./rooms";
import type { Run } from "./types";
import { homeWith } from "./walls";

/** The rooms of a map with what is known about them. The lists go by the same order. */
export type KnownRooms = Rooms & { plan: Plan; names: (string | null)[]; numbers: number[][] };

/** Estimates the rooms from all the drives at once, for when the map itself is not open. */
export function roomsOfHome(past: Run[], current: Run[], layout: Layout): KnownRooms {
  const { plan } = keepSurvey(null, { past, current, driving: false, now: 0 });
  const home = homeWith(plan.home, layout);
  const divided = divideRooms(home, plan.walls, { runs: [...past, ...current], ...layout });
  return {
    ...divided,
    plan: { ...plan, home: divided.home },
    names: namesOf(divided.rooms, layout),
    numbers: numbersOf(divided.rooms, layout),
  };
}

/** The names a person gave to the rooms that have a number of the robot. */
export function labelsOf({ names, numbers }: KnownRooms): Layout["labels"] {
  return numbers.flatMap((all, at) => {
    const name = names[at];
    return name ? all.map((number) => ({ number, name })) : [];
  });
}
