import { expect, it } from "vitest";
import { blur, CELL_MM, countPasses } from "./passes";
import type { Run } from "./types";

const bounds = { minX: -1000, minY: -1000, maxX: 5000, maxY: 1000 };
const drive = (...segments: number[][]): Run => ({ id: "a", kind: "clean", mapId: null, startedAt: 0, segments });
const at = (run: Run, x: number, y: number) => {
  const { counts, columns } = countPasses([run], bounds);
  return counts[Math.floor((bounds.maxY - y) / CELL_MM) * columns + Math.floor((x - bounds.minX) / CELL_MM)];
};

it("counts a drive there as one pass and the way back as another", () => {
  expect(at(drive([0, 0, 4000, 0]), 2000, 0)).toBe(1);
  expect(at(drive([0, 0, 4000, 0, 0, 0]), 2000, 0)).toBe(2);
  expect(at(drive([0, 0, 4000, 0]), 2000, 500)).toBe(0);
});

it("does not count wriggling on the spot", () => {
  expect(at(drive([0, 0, 50, 0, 0, 0, 50, 0, 0, 0]), 0, 0)).toBe(1);
});

it("softens an edge and leaves an even surface alone", () => {
  expect([...blur(new Uint8Array(25).fill(80), 5, 5, 1)]).toEqual(Array(25).fill(80));
  const edge = blur(Uint8Array.from([0, 0, 0, 90, 90, 90]), 6, 1, 1);
  expect([...edge]).toEqual([...edge].sort((a, b) => a - b));
  expect(edge[2]).toBeGreaterThan(0);
});
