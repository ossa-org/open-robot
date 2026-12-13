import { describe, expect, it } from "vitest";
import { KINDS, makeHome, type Conditions } from "./homes";
import { judge } from "./judge";
import { obstaclesOf } from "../src/obstacles";

const HOMES_OF_A_KIND = 6;
const steady: Conditions = { furniture: false, cleaned: false, wobble: 24, lost: 0 };

/** How many rooms, and how many whole homes, have to be found for each kind of drive. */
const EXPECTED: [string, Conditions, { rooms: number; homes: number }][] = [
  ["an empty home that was mapped", steady, { rooms: 0.9, homes: 0.8 }],
  ["a furnished home that was mapped", { ...steady, furniture: true }, { rooms: 0.85, homes: 0.65 }],
  ["a furnished home that was cleaned too", { ...steady, furniture: true, cleaned: true }, { rooms: 0.85, homes: 0.65 }],
  [
    "a robot that loses its place, after a clean",
    { furniture: true, cleaned: true, wobble: 60, lost: 0.01 },
    { rooms: 0.75, homes: 0.45 },
  ],
  [
    "a robot that loses its place while mapping",
    { furniture: true, cleaned: false, wobble: 60, lost: 0.01 },
    { rooms: 0.65, homes: 0.3 },
  ],
  [
    "a robot that loses its place, after it cleaned every room by itself",
    { furniture: true, cleaned: false, visited: true, wobble: 60, lost: 0.01 },
    { rooms: 0.94, homes: 0.8 },
  ],
];

describe("rooms of made-up homes", () => {
  it.each(EXPECTED)("are found in %s", (_, conditions, expected) => {
    const verdicts = KINDS.flatMap((kind) =>
      Array.from({ length: HOMES_OF_A_KIND }, (_, at) => judge(makeHome(5_000 + at * 17, kind, conditions))),
    );
    const rooms = verdicts.reduce((sum, verdict) => sum + verdict.rooms, 0);
    const right = verdicts.reduce((sum, verdict) => sum + verdict.right, 0);
    const whole = verdicts.filter(({ isRight }) => isRight).length;
    expect(right / rooms).toBeGreaterThan(expected.rooms);
    expect(whole / verdicts.length).toBeGreaterThan(expected.homes);
  }, 60_000);

  it("have the tables that stand in them and hardly anything else", () => {
    const middle = (corners: [number, number][]) =>
      [0, 1].map((axis) => corners.reduce((sum, corner) => sum + corner[axis], 0) / corners.length);
    let [tables, right, wrong] = [0, 0, 0];
    for (const kind of KINDS) {
      for (let at = 0; at < HOMES_OF_A_KIND; at += 1) {
        const home = makeHome(5_000 + at * 17, kind, { ...steady, furniture: true, cleaned: true });
        const { plan, found } = judge(home);
        const places = obstaclesOf(found.home, home.runs, plan.walls).map(middle);
        const isAt = (thing: [number, number][]) => {
          const [x, y] = middle(thing);
          return places.some(([overX, overY]) => Math.hypot(overX - x, overY - y) < 250);
        };
        const free = home.things.filter(([from, to, far]) => {
          const sides = [Math.hypot(to[0] - from[0], to[1] - from[1]), Math.hypot(far[0] - to[0], far[1] - to[1])];
          return Math.round(sides[0]) === 800 && Math.round(sides[1]) === 600;
        });
        tables += free.length;
        right += free.filter(isAt).length;
        wrong += places.length - home.things.filter(isAt).length;
      }
    }
    expect(tables).toBeGreaterThan(20);
    expect(right / tables).toBeGreaterThan(0.95);
    expect(wrong).toBeLessThan(tables * 0.15);
  }, 60_000);

  it("are the same for the same seed", () => {
    expect(makeHome(7, "flat", steady)).toEqual(makeHome(7, "flat", steady));
  });
});
