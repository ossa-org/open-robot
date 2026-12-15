import { describe, expect, it } from "vitest";
import type { Run } from "../types";
import { areaOf, cleaningsOf, squareMetres, weekOf, weekText, whenText } from "./cleanings";

const TODAY = new Date(2026, 11, 14, 12);
const began = (day: number, hour: number) => new Date(2026, 11, day, hour, 20).getTime() / 1000;
const lane = [0, 0, 10_000, 0];
const run = (id: string, startedAt: number, change: Partial<Run> = {}): Run => ({
  id,
  kind: "clean",
  mapId: null,
  startedAt,
  segments: [lane],
  ...change,
});

describe("the cleaned floor", () => {
  it("is as wide as the brushes and is not counted twice", () => {
    const once = areaOf(run("a", 0));
    expect(once).toBeGreaterThan(2.4);
    expect(once).toBeLessThan(3.2);
    expect(areaOf(run("a", 0, { segments: [lane, [10_000, 0, 0, 0]] }))).toBeCloseTo(once, 1);
    expect(areaOf(run("a", 0, { segments: [[]] }))).toBe(0);
  });

  it("leaves out mapping, a start that led nowhere and the drive that goes on", () => {
    const live = run("now", began(14, 11));
    const runs = [
      run("old", began(10, 8)),
      run("map", began(11, 8), { kind: "mapping" }),
      run("short", began(12, 8), { segments: [[0, 0, 200, 0]] }),
      run("new", began(13, 18)),
      live,
    ];
    expect(cleaningsOf(runs, live, true).map(({ id }) => id)).toEqual(["new", "old"]);
  });

  it("is over when the robot is back, with whatever is known of it", () => {
    const last = run("last", began(14, 9));
    const [cleaned] = cleaningsOf([], last, false);
    expect(cleaned).toMatchObject({ id: "last", area: areaOf(last) });
    const longer = run("last", began(14, 9), { segments: [lane, [0, 1000, 10_000, 1000]] });
    expect(cleaningsOf([longer], last, false)).toMatchObject([{ id: "last", area: areaOf(longer) }]);
    expect(cleaningsOf([last], longer, false)).toMatchObject([{ id: "last", area: areaOf(longer) }]);
  });
});

describe("a week", () => {
  it("has seven days up to today, and nothing older", () => {
    const cleaned = [began(14, 9), began(13, 9), began(13, 18), began(8, 1), began(7, 23)].map((at, index) => run(`${index}`, at));
    const { days, area, times } = weekOf(cleaningsOf(cleaned, null, false), TODAY);
    expect(days.map(({ date }) => date.getDate())).toEqual([8, 9, 10, 11, 12, 13, 14]);
    expect(days.map((day) => day.area > 0)).toEqual([true, false, false, false, false, true, true]);
    expect(days[5].area).toBeCloseTo(days[6].area * 2);
    expect(times).toBe(4);
    expect(area).toBeCloseTo(days[6].area * 4);
    expect(weekText()).toContain("7");
  });
});

it("says when it was the way people do", () => {
  const text = (day: number) => whenText(new Date(began(day, 18) * 1000), TODAY);
  expect(text(14)).toMatch(/^Today /);
  expect(text(13)).toMatch(/^Yesterday /);
  expect(text(3)).toMatch(/3/);
  expect(squareMetres(45.6)).toBe("46 m²");
});
