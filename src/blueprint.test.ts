import { describe, expect, it } from "vitest";
import { dimensionsOf, scaleBar } from "./blueprint";
import type { Outline } from "./outline";

const home = (outline: Outline) => ({ outlines: [outline], partitions: [] });
const corner: Outline = [[0, 0], [6_000, 0], [6_000, 3_000], [4_000, 3_000], [4_000, 5_000], [0, 5_000]];
const lengths = (outline: Outline, angle = 0) =>
  dimensionsOf(home(outline), angle).faces.map((spans) => spans.map(({ from, to }) => Math.round(to - from)));

describe("the lengths on a plan", () => {
  it("stand beside the walls that face each way", () => {
    expect(lengths(corner)).toEqual([[3_000, 2_000], [4_000, 2_000], [5_000], [6_000]]);
  });

  it("follow walls that run at an angle to the map", () => {
    const turned = corner.map(([x, y]): [number, number] => [x * 0.8 - y * 0.6, x * 0.6 + y * 0.8]);
    expect(lengths(turned, Math.atan2(0.6, 0.8))).toEqual(lengths(corner));
  });

  it("leave out a wall that stands behind another one", () => {
    const notch: Outline = [[0, 0], [2_000, 0], [2_000, 1_000], [1_000, 1_000], [1_000, 2_000], [3_000, 2_000], [3_000, 4_000], [0, 4_000]];
    expect(lengths(notch)[3]).toEqual([2_000]);
  });
});

it("a scale bar has a round length that fits", () => {
  expect(scaleBar(0.05, 96)).toEqual({ length: 1_000, pixels: 50 });
  expect(scaleBar(0.5, 96)).toEqual({ length: 100, pixels: 50 });
});
