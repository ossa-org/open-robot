import { expect, it } from "vitest";
import type { Threshold } from "./rooms";
import { standing } from "./standing";

const SIDES: Threshold[] = [
  [[0, 0], [8_000, 0]],
  [[8_000, 0], [8_000, 5_000]],
  [[8_000, 5_000], [0, 5_000]],
  [[0, 5_000], [0, 0]],
];
const STUB: Threshold = [[3_000, 0], [3_000, 2_000]];

it("keeps a wall that starts at another one", () => {
  const branch: Threshold = [[3_000, 1_900], [4_500, 1_900]];
  expect(standing([STUB, branch], [], SIDES)).toEqual([STUB, branch]);
});

it("takes away walls that hold on to nothing, also when they hold on to each other", () => {
  const alone: Threshold = [[5_000, 2_000], [5_000, 3_000]];
  const corner: Threshold = [[5_000, 3_000], [6_000, 3_000]];
  expect(standing([STUB, alone, corner], [], SIDES)).toEqual([STUB]);
});

it("takes away a bar that only crosses a wall", () => {
  expect(standing([STUB, [[2_300, 1_000], [3_700, 1_000]]], [], SIDES)).toEqual([STUB]);
});

it("keeps a wall between two doors, but not one behind a single door", () => {
  const between: Threshold = [[3_000, 2_900], [3_000, 4_100]];
  const doors: Threshold[] = [[[3_000, 2_000], [3_000, 2_900]], [[3_000, 4_100], [3_000, 5_000]]];
  expect(standing([STUB, between], doors, SIDES)).toEqual([STUB, between]);
  expect(standing([STUB, between], doors.slice(0, 1), SIDES)).toEqual([STUB]);
});

it("keeps one of two walls side by side", () => {
  expect(standing([[[3_200, 0], [3_200, 1_500]], STUB], [], SIDES)).toEqual([STUB]);
});

it("keeps whatever a person drew", () => {
  const drawn: Threshold = [[5_000, 2_000], [5_000, 3_000]];
  expect(standing([drawn], [], SIDES, [drawn])).toEqual([drawn]);
});
