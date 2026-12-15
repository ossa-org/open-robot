import { expect, it } from "vitest";
import { drawBlueprint, scaleBar, type Blueprint, type Sheet } from "./blueprint";
import { UNIT_MM } from "./floorGeometry";
import { fakePen } from "./testing/pen";

const PER_MM = 0.1;
const sheet: Sheet = {
  width: 900,
  height: 700,
  place: ([x, z]) => [100 + x * UNIT_MM * PER_MM, 600 + z * UNIT_MM * PER_MM],
  under: ([left, top]) => [(left - 100) / PER_MM, (600 - top) / PER_MM],
  perMm: PER_MM,
  ink: "black",
  paper: "white",
  font: "500 10px sans-serif",
};
const plan: Blueprint = {
  home: {
    outlines: [[[0, 0], [6_000, 0], [6_000, 2_000], [4_000, 2_000], [4_000, 4_000], [0, 4_000]]],
    partitions: [[[3_000, 0], [3_000, 1_500]]],
  },
  thresholds: [[[3_000, 1_500], [3_000, 2_400]]],
  obstacles: [[[500, 500], [900, 500], [900, 900], [500, 900]]],
  angle: 0,
  walls: true,
  paths: [[200, 200, 1_000, 200, 1_000, 1_000]],
  base: { x: 300, y: 300, heading: 0 },
  robot: { x: 2_000, y: 2_000, heading: 1 },
} as unknown as Blueprint;
const words = (pen: ReturnType<typeof fakePen>) => pen.of("fillText").map(([text]) => text);

it("writes the length of the outer walls beside them", () => {
  const pen = fakePen();
  drawBlueprint(pen.context, plan, sheet);
  expect(words(pen)).toEqual(expect.arrayContaining([expect.stringMatching(/^6[.,]00$/), expect.stringMatching(/^4[.,]00$/)]));
  expect(pen.of("save")).toHaveLength(pen.of("restore").length);
  expect(pen.context.globalAlpha).toBe(1);
});

it("draws a broken line only where a door is", () => {
  const pen = fakePen();
  drawBlueprint(pen.context, plan, sheet);
  expect(pen.of("setLineDash").filter(([dash]) => (dash as number[]).length > 0)).toHaveLength(1);
});

it("leaves the walls and their lengths out when nobody wants them", () => {
  const pen = fakePen();
  drawBlueprint(pen.context, { ...plan, walls: false, robot: null }, sheet);
  expect(words(pen)).toEqual([]);
  expect(pen.of("arc")).toEqual([]);
});

it("leaves out a length that does not fit", () => {
  const pen = fakePen();
  drawBlueprint(pen.context, plan, { ...sheet, perMm: 0.004, place: ([x, z]) => [x * UNIT_MM * 0.004, z * UNIT_MM * 0.004] });
  expect(words(pen)).toEqual([]);
});

it("draws the robot large enough to be seen, and turns letters the right way up", () => {
  const pen = fakePen();
  drawBlueprint(pen.context, plan, { ...sheet, perMm: 0.01 });
  expect(pen.of("arc")[0][2]).toBe(8);
  for (const [slope] of pen.of("rotate")) {
    expect(Math.abs(slope as number)).toBeLessThanOrEqual(Math.PI / 2 + 0.01);
  }
});

it("picks a round length for the scale", () => {
  const { length, pixels } = scaleBar(PER_MM, 96);
  expect(pixels).toBeLessThanOrEqual(96);
  expect(pixels).toBeCloseTo(length * PER_MM);
});
