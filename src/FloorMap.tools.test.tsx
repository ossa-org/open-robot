import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { Vector3, type PerspectiveCamera } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FloorMap, type FixedLook } from "./FloorMap";
import { toScene, onScreen, type Eye } from "./floorGeometry";
import type { MenuChoice } from "./host";
import { NO_LAYOUT, type Layout } from "./layout";
import { fakeHost } from "./testing/host";
import { fakePen } from "./testing/pen";
import type { Run } from "./types";

const home = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof fakeHost> }));
const shots = vi.hoisted(() => [] as { eye: Eye; camera: unknown }[]);
const pictures = vi.hoisted(() => [] as { heated: boolean; lane: number[][] }[]);

vi.mock("#host", () => ({
  get host() {
    return home.current.host;
  },
}));
vi.mock("./robot/studio", () => ({
  photographFloor: (_: unknown, shot: { floorLight: { heated: boolean; lane: number[][] } }) => {
    pictures.push(shot.floorLight);
    return document.createElement("canvas");
  },
  develop: () => undefined,
}));
vi.mock("./robot/floor", async (original) => ({
  ...(await original<typeof import("./robot/floor")>()),
  buildFloor: () => ({ plan: null }),
  paintFloor: (floor: { plan: unknown }, plan: unknown) => {
    floor.plan = plan;
  },
  disposeFloor: () => undefined,
}));
vi.mock("./floorGeometry", async (original) => {
  const real = await original<typeof import("./floorGeometry")>();
  return {
    ...real,
    standCamera: (...given: Parameters<typeof real.standCamera>) => {
      const camera = real.standCamera(...given);
      shots.push({ eye: given[2], camera });
      return camera;
    },
  };
});

const SIZE = { width: 900, height: 700 };
const MIDDLE = { clientX: 450, clientY: 350 };
const LOOP = [0, 0, 5_000, 0, 5_000, 4_000, 0, 4_000, 0, 300, 4_700, 300, 4_700, 3_700, 300, 3_700, 300, 600];
const run = (id: string, startedAt: number, kind: Run["kind"] = "clean"): Run => ({ id, kind, mapId: null, startedAt, segments: [LOOP] });
const kept = vi.fn();
const onClean = vi.fn();
let pen: ReturnType<typeof fakePen>;

type Shown = { past?: Run[]; current?: Run[]; motion?: "still" | "sweeping"; docked?: boolean; start?: Layout; fixed?: FixedLook; cleanable?: number[] };

function Map({ past = [run("a", 1, "mapping"), run("b", 2)], current = [], motion = "still", docked = false, start = NO_LAYOUT, fixed, cleanable = [] }: Shown) {
  const [layout, setLayout] = useState(start);
  return (
    <FloorMap
      past={past}
      current={current}
      pose={{ x: 300, y: 600, heading: 0 }}
      docked={docked}
      mood="calm"
      motion={motion}
      look={{} as never}
      empties
      layout={layout}
      onLayout={(next) => {
        kept(next);
        setLayout(next);
      }}
      held={false}
      cleanable={cleanable}
      onClean={onClean}
      fixed={fixed}
    />
  );
}

const pass = async (frames: number) => {
  for (let frame = 0; frame < frames; frame += 1) {
    await act(() => vi.advanceTimersByTimeAsync(20));
  }
};
const map = () => screen.getByRole("img", { name: "Floor the robot has driven over" });
const button = (name: string) => screen.getByRole("button", { name });
const eye = () => shots.at(-1)!.eye;
const pressed = (name: string) => button(name).getAttribute("aria-pressed");
const labels = () => [...document.querySelectorAll(".room-label button")] as HTMLElement[];
const menu = () => vi.mocked(home.current.host.popupMenu).mock.lastCall?.[0] ?? [];
const choose = async (text: string | RegExp) =>
  act(async () => menu().find((one: MenuChoice) => (typeof text === "string" ? one.text === text : text.test(one.text)))?.action());

function pixelOf([x, y]: [number, number]) {
  const [left, back] = toScene(x, y);
  const [clientX, clientY] = onScreen(shots.at(-1)!.camera as PerspectiveCamera, SIZE, new Vector3(left, 0, back));
  return { clientX, clientY };
}

function drag(from: [number, number], to: [number, number], more = {}) {
  fireEvent.pointerDown(map(), { button: 0, pointerId: 1, ...pixelOf(from), ...more });
  fireEvent.pointerMove(map(), { pointerId: 1, ...pixelOf(to), ...more });
  fireEvent.pointerUp(map(), { button: 0, pointerId: 1, ...pixelOf(to), ...more });
}

/** The test page has wheels without a place, so the place is added. */
const scroll = (turned: { deltaX?: number; deltaY?: number; shiftKey?: boolean }) =>
  fireEvent(map(), Object.assign(new Event("wheel", { cancelable: true }), { deltaX: 0, deltaY: 0, deltaMode: 0, ...MIDDLE, ...turned }));

async function open(shown: Shown = {}) {
  const result = render(<Map {...shown} />);
  await pass(80);
  return result;
}

async function click(name: string) {
  fireEvent.click(button(name));
  await pass(80);
}

beforeEach(() => {
  localStorage.clear();
  shots.length = 0;
  pictures.length = 0;
  kept.mockClear();
  onClean.mockClear();
  pen = fakePen();
  home.current = fakeHost();
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance", "setTimeout", "clearTimeout", "Date"] });
  vi.spyOn(HTMLCanvasElement.prototype, "clientWidth", "get").mockReturnValue(SIZE.width);
  vi.spyOn(HTMLCanvasElement.prototype, "clientHeight", "get").mockReturnValue(SIZE.height);
  vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, SIZE.width, SIZE.height));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(pen.context as never);
  HTMLCanvasElement.prototype.setPointerCapture = () => undefined;
  HTMLCanvasElement.prototype.hasPointerCapture = () => true;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the camera", () => {
  it("comes closer with the wheel and a pinch, and shows the whole floor again", async () => {
    await open();
    const whole = eye().distance;
    scroll({ deltaY: -300 });
    await pass(3);
    const closer = eye().distance;
    expect(closer).toBeLessThan(whole);
    expect(pressed("Whole floor")).toBe("false");
    fireEvent(map(), Object.assign(new Event("gesturestart"), { scale: 1, clientX: 450, clientY: 350 }));
    fireEvent(map(), Object.assign(new Event("gesturechange"), { scale: 1.5, clientX: 450, clientY: 350 }));
    await pass(3);
    expect(eye().distance).toBeLessThan(closer);
    await click("Whole floor");
    expect(eye().distance).toBeCloseTo(whole, 1);
  });

  it("moves with Shift, the right button and the arrow keys", async () => {
    await open();
    const ways = [
      () => scroll({ deltaX: 80, shiftKey: true }),
      () => {
        fireEvent.pointerDown(map(), { button: 2, pointerId: 1, clientX: 450, clientY: 350 });
        fireEvent.pointerMove(map(), { pointerId: 1, clientX: 500, clientY: 350 });
        fireEvent.pointerUp(map(), { button: 2, pointerId: 1, clientX: 500, clientY: 350 });
      },
      () => fireEvent.keyDown(map(), { key: "ArrowRight" }),
    ];
    for (const way of ways) {
      const before = { ...eye() };
      way();
      await pass(3);
      expect(Number.isFinite(eye().x + eye().z)).toBe(true);
      expect([eye().x, eye().z]).not.toEqual([before.x, before.z]);
    }
  });

  it("is led by the keyboard", async () => {
    await open();
    const whole = eye().distance;
    fireEvent.keyDown(map(), { key: "+" });
    await pass(3);
    expect(eye().distance).toBeLessThan(whole);
    fireEvent.keyDown(map(), { key: "+", metaKey: true });
    fireEvent.keyDown(map(), { key: "q" });
    fireEvent.keyDown(map(), { key: "0" });
    await pass(80);
    expect(eye().distance).toBeCloseTo(whole, 1);
  });

  it("flies to a place with a double-click and follows the robot", async () => {
    await open();
    const whole = eye().distance;
    fireEvent.doubleClick(map(), { clientX: 450, clientY: 350 });
    await pass(80);
    expect(eye().distance).toBeCloseTo(whole / 2, 1);
    await click("Follow the robot");
    const [x, z] = toScene(300, 600);
    expect(eye().x).toBeCloseTo(x, 1);
    expect(eye().z).toBeCloseTo(z, 1);
    await click("Follow the robot");
    expect(pressed("Follow the robot")).toBe("false");
  });
});

describe("the look of the map", () => {
  it("is drawn as a plan with a scale, and is so the next time", async () => {
    const { unmount } = await open();
    await click("2D plan");
    expect(screen.getByRole("img", { name: "Scale" }).getAttribute("data-length")).toMatch(/m$/);
    expect(pen.of("fillText").length).toBeGreaterThan(0);
    unmount();
    await open();
    expect(pressed("2D plan")).toBe("true");
    await click("2D plan");
    expect(pressed("2D plan")).toBe("false");
  });

  it("leaves out the walls and the heat", async () => {
    await open();
    await click("Estimated walls and rooms");
    expect(labels()).toHaveLength(0);
    await click("Heatmap");
    expect(pictures.at(-1)?.heated).toBe(false);
  });

  it("has no tools where there is no place for them", async () => {
    await open({ fixed: { flat: true, walls: true, names: true, heated: true, inset: { top: 0, bottom: 0, side: 0 } } });
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("draws the drive that is going on", async () => {
    const { rerender } = await open({ past: [], current: [run("now", 3)], motion: "sweeping" });
    const longer = { ...run("now", 3), segments: [[...LOOP, 400, 700, 500, 800]] };
    rerender(<Map past={[]} current={[longer]} motion="sweeping" />);
    await pass(10);
    expect(pictures.some(({ lane }) => lane.length > 0)).toBe(true);
  });

  it("follows the colours of Open Home", async () => {
    await open();
    const before = shots.length;
    window.dispatchEvent(new Event("open-home"));
    await pass(3);
    expect(shots.length).toBeGreaterThan(before);
  });
});

describe("the runs", () => {
  it("are gone through one by one or chosen from a menu", async () => {
    await open();
    expect(button("Later run")).toHaveProperty("disabled", true);
    await click("Earlier run");
    expect(button("Earlier run")).toHaveProperty("disabled", true);
    await click("Later run");
    expect(button("Later run")).toHaveProperty("disabled", true);
    fireEvent.click(document.querySelector(".map-run")!);
    expect(menu()).toHaveLength(2);
    await choose(/mapping$/);
    expect(button("Earlier run")).toHaveProperty("disabled", true);
  });
});

describe("the rooms", () => {
  it("are named in their place", async () => {
    await open();
    fireEvent.click(labels()[0]);
    await choose("Name…");
    const field = screen.getByLabelText("Room name");
    fireEvent.change(field, { target: { value: "Kitchen" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(kept.mock.lastCall?.[0].names).toEqual([expect.objectContaining({ name: "Kitchen" })]);
    expect(labels()[0].textContent).toContain("Kitchen");
  });

  it("are divided by a line and joined again", async () => {
    await open();
    await click("2D plan");
    const before = labels().length;
    fireEvent.click(labels()[0]);
    await choose("Divide…");
    await pass(5);
    drag([2_500, 1_000], [2_550, 1_050]);
    expect(kept).not.toHaveBeenCalled();
    drag([2_500, -100], [2_500, 4_100]);
    await pass(5);
    expect(kept.mock.lastCall?.[0].dividers).toHaveLength(1);
    expect(labels()).toHaveLength(before + 1);
    fireEvent.click(labels()[0]);
    await choose(/^Join with/);
    await pass(5);
    expect(labels()).toHaveLength(before);
  });

  it("stay whole when the line is given up", async () => {
    await open();
    for (const giveUp of [() => fireEvent.keyDown(window, { key: "Escape" }), () => fireEvent.click(button("Cancel")), () => fireEvent.pointerCancel(map())]) {
      fireEvent.click(labels()[0]);
      await choose("Divide…");
      expect(screen.getByText("Draw a line across the room")).toBeTruthy();
      giveUp();
      expect(screen.queryByText("Draw a line across the room")).toBeNull();
    }
    expect(kept).not.toHaveBeenCalled();
  });
});

describe("the walls", () => {
  it("are drawn, taken back and removed on the plan", async () => {
    await open();
    await click("Edit walls");
    drag([2_500, 0], [2_500, 4_000]);
    await pass(5);
    expect(kept.mock.lastCall?.[0].walls).toHaveLength(1);
    expect(document.querySelector(".wall-length")?.textContent).toMatch(/ m$/);
    fireEvent.click(button("Undo"));
    expect(kept.mock.lastCall?.[0].walls).toHaveLength(0);
    drag([2_500, 0], [2_500, 4_000]);
    await pass(5);
    fireEvent.click(button("Remove"));
    expect(kept.mock.lastCall?.[0].walls).toHaveLength(0);
    fireEvent.doubleClick(map(), { clientX: 450, clientY: 350 });
    fireEvent.click(button("Done"));
    expect(pressed("Edit walls")).toBe("false");
  });
});
