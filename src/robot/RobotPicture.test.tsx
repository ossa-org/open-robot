import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakePen } from "../testing/pen";
import { RobotPicture } from "./RobotPicture";
import type { Portrait } from "./studio";

type Shot = { turn: number; pixels: number; drive: number; travelled: number; clock: number; shown: number; hasFloor: boolean };

const studio = vi.hoisted(() => ({ shots: [] as Shot[], works: true }));

vi.mock("./studio", () => ({
  FLOOR_ROOM: 1.9,
  develop: () => undefined,
  photograph: (_: unknown, { turn, pixels, ground, loading }: Portrait) => {
    studio.shots.push({
      turn,
      pixels,
      drive: (ground as { drive?: number } | null)?.drive ?? 0,
      travelled: ground?.travelled ?? 0,
      clock: loading?.clock ?? 0,
      shown: loading?.shown ?? 1,
      hasFloor: Boolean(ground),
    });
    return studio.works ? document.createElement("canvas") : null;
  },
}));

let pen: ReturnType<typeof fakePen>;
let isStill: boolean;

const last = () => studio.shots.at(-1)!;
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const canvas = () => document.querySelector("canvas")!;

beforeEach(() => {
  studio.shots.length = 0;
  studio.works = true;
  isStill = false;
  pen = fakePen();
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(pen.context as never);
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) => Object.assign(new EventTarget(), { matches: query.includes("reduced-motion") && isStill }) as MediaQueryList,
  );
  HTMLCanvasElement.prototype.setPointerCapture = () => undefined;
  HTMLCanvasElement.prototype.hasPointerCapture = () => true;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("stands on no floor, and is still, when nothing is going on", async () => {
  render(<RobotPicture sku="i755840" mood="calm" size={40} />);
  await pass(1_000);
  const taken = studio.shots.length;
  await pass(1_000);
  expect(studio.shots).toHaveLength(taken);
  expect(last().hasFloor).toBe(false);
});

it("starts to drive slowly and stops in the same way", async () => {
  const { rerender } = render(<RobotPicture sku="i755840" mood="busy" size={380} motion="sweeping" />);
  await pass(300);
  expect(last().drive).toBeGreaterThan(0);
  expect(last().drive).toBeLessThan(1);
  await pass(1_500);
  expect(last().drive).toBe(1);
  const gone = last().travelled;
  await pass(500);
  expect(last().travelled).toBeGreaterThan(gone);
  rerender(<RobotPicture sku="i755840" mood="calm" size={380} motion="still" />);
  await pass(2_000);
  expect(last().drive).toBe(0);
});

it("moves nothing for somebody who does not want motion", async () => {
  isStill = true;
  render(<RobotPicture sku="i755840" mood="busy" size={380} motion="sweeping" />);
  await pass(500);
  expect(last()).toMatchObject({ drive: 1, travelled: 0, clock: 0 });
});

it("shows only an outline until the robot is there", async () => {
  const { rerender } = render(<RobotPicture sku={null} mood="calm" size={380} motion="searching" loading />);
  await pass(500);
  expect(last().shown).toBe(0);
  rerender(<RobotPicture sku="i755840" mood="calm" size={380} motion="still" />);
  await pass(2_000);
  expect(last().shown).toBe(1);
});

it("is turned by hand and turned back with a double-click", () => {
  render(<RobotPicture sku="i755840" mood="calm" size={220} turnable />);
  const front = last().turn;
  fireEvent.pointerDown(canvas(), { pointerId: 1 });
  fireEvent(canvas(), Object.assign(new PointerEvent("pointermove", { bubbles: true, pointerId: 1 }), { movementX: 50 }));
  expect(last().turn).toBeGreaterThan(front);
  fireEvent.doubleClick(canvas());
  expect(last().turn).toBe(front);
});

it("is a plain disc where the system cannot draw in 3D", () => {
  studio.works = false;
  render(<RobotPicture sku="i755840" mood="calm" size={40} />);
  expect(pen.of("arc")).toHaveLength(1);
});

it("is drawn again when Open Home changes its colours", () => {
  render(<RobotPicture sku="i755840" mood="calm" size={40} />);
  const taken = studio.shots.length;
  window.dispatchEvent(new Event("open-home"));
  expect(studio.shots).toHaveLength(taken + 1);
});
