import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FloorMap } from "./FloorMap";
import type { Eye } from "./floorGeometry";
import { NO_LAYOUT } from "./layout";
import type { Run } from "./types";

const seen = vi.hoisted(() => [] as Eye[]);

vi.mock("#host", () => ({ host: {} }));
vi.mock("./robot/studio", () => ({ photographFloor: () => null, develop: () => undefined }));
vi.mock("./robot/floor", () => ({
  buildFloor: () => ({ plan: null }),
  paintFloor: () => undefined,
  disposeFloor: () => undefined,
  LANE_POINTS: 40,
}));
vi.mock("./floorGeometry", async (original) => {
  const real = await original<typeof import("./floorGeometry")>();
  return {
    ...real,
    standCamera: (...given: Parameters<typeof real.standCamera>) => {
      seen.push(given[2]);
      return real.standCamera(...given);
    },
  };
});

const ROOM = [0, 0, 4000, 0, 4000, 3000, 0, 3000, 0, 300];
const LEANING = [0, 0, 3700, 1400, 2600, 4200, -1100, 2800, 0, 300, 5200, 2100, 7800, 3200];
const mapping = (segment: number[]): Run => ({ id: "now", kind: "mapping", mapId: null, startedAt: 2, segments: [segment] });
const floor = (segment: number[]) => (
  <FloorMap
    past={[]}
    current={[mapping(segment)]}
    pose={{ x: segment.at(-2) ?? 0, y: segment.at(-1) ?? 0, heading: 0 }}
    docked={false}
    mood="busy"
    motion="scanning"
    look={{} as never}
    empties={false}
    layout={NO_LAYOUT}
    onLayout={() => undefined}
    held={false}
    cleanable={[]}
    onClean={() => undefined}
  />
);
const pass = async (frames: number) => {
  for (let frame = 0; frame < frames; frame += 1) {
    await act(() => vi.advanceTimersByTimeAsync(20));
  }
};

beforeEach(() => {
  seen.length = 0;
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance", "setTimeout", "clearTimeout", "Date"] });
  vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockReturnValue(900);
  vi.spyOn(HTMLCanvasElement.prototype, "clientHeight", "get").mockReturnValue(700);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
  HTMLCanvasElement.prototype.setPointerCapture = () => undefined;
  HTMLCanvasElement.prototype.hasPointerCapture = () => true;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a map that is turned while the robot makes it", () => {
  it("stays as the hand turned it when the walls are estimated anew", async () => {
    const { rerender } = render(floor(ROOM));
    await pass(60);
    const before = seen.at(-1)!;
    const map = screen.getByRole("img", { name: "Floor the robot has driven over" });
    fireEvent.pointerDown(map, { button: 0, pointerId: 1 });
    fireEvent(map, Object.assign(new PointerEvent("pointermove", { bubbles: true, pointerId: 1 }), { movementX: 100, movementY: 20 }));
    await pass(2);
    const turned = seen.at(-1)!;
    expect(turned.turn).not.toBeCloseTo(before.turn);
    rerender(floor(LEANING));
    await pass(400);
    expect(seen.at(-1)).toEqual(turned);
  });

  it("goes on showing the whole floor until it is touched", async () => {
    const { rerender } = render(floor(ROOM));
    await pass(60);
    const before = seen.at(-1)!;
    rerender(floor(LEANING));
    await pass(400);
    expect(seen.at(-1)!.distance).not.toBeCloseTo(before.distance);
  });
});
