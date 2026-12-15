import { act, fireEvent, renderHook } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { NO_LAYOUT, type Layout } from "./layout";
import type { Home } from "./outline";
import { useWallEditor } from "./useWallEditor";
import { homeWith } from "./walls";

type Point = [number, number];

const PER_PIXEL = 10;
const HOME: Home = { outlines: [[[0, 0], [6_000, 0], [6_000, 4_000], [0, 4_000]]], partitions: [[[3_000, 0], [3_000, 2_000]]] };
const onDone = vi.fn();

function open() {
  return renderHook(
    ({ isOn }) => {
      const [layout, onLayout] = useState<Layout>(NO_LAYOUT);
      const home = homeWith(HOME, layout);
      return { layout, home, editor: useWallEditor({ isOn, home, angle: 0, layout, onLayout, onDone }) };
    },
    { initialProps: { isOn: true } },
  );
}

type Opened = ReturnType<typeof open>["result"];

const drag = (shown: Opened, from: Point, to: Point) => {
  act(() => shown.current.editor.down(from, PER_PIXEL));
  act(() => shown.current.editor.move(to, PER_PIXEL));
  act(() => shown.current.editor.up(to, PER_PIXEL));
};
const click = (shown: Opened, place: Point) => drag(shown, place, place);
const press = (key: string, more = {}) => fireEvent.keyDown(window, { key, ...more });

beforeEach(() => onDone.mockClear());

it("draws a wall with a drag, straight and up to the wall it meets", () => {
  const { result } = open();
  drag(result, [4_500, 60], [4_560, 3_950]);
  expect(result.current.layout.walls).toEqual([[[4_500, 0], [4_500, 4_000]]]);
  expect(result.current.editor.selected).toEqual([[4_500, 0], [4_500, 4_000]]);
});

it("draws no wall that is too short to be one", () => {
  const { result } = open();
  drag(result, [4_500, 2_000], [4_620, 2_000]);
  expect(result.current.layout).toBe(NO_LAYOUT);
});

it("draws a chain from corner to corner until it meets a wall", () => {
  const { result } = open();
  click(result, [1_000, 1_000]);
  expect(result.current.editor.shown).toEqual([[1_000, 1_000], [1_000, 1_000]]);
  click(result, [2_000, 1_000]);
  click(result, [2_000, 3_990]);
  expect(result.current.layout.walls).toEqual([[[1_000, 1_000], [2_000, 1_000]], [[2_000, 1_000], [2_000, 4_000]]]);
  act(() => result.current.editor.move([500, 500], PER_PIXEL));
  expect(result.current.editor.shown).toEqual([[2_000, 1_000], [2_000, 4_000]]);
});

it("moves a wall sideways and takes its end to another place", () => {
  const { result } = open();
  drag(result, [3_000, 1_000], [3_500, 1_000]);
  expect(result.current.home.partitions).toEqual([[[3_500, 0], [3_500, 2_000]]]);
  drag(result, [3_500, 2_000], [3_500, 3_000]);
  expect(result.current.home.partitions).toEqual([[[3_500, 0], [3_500, 3_000]]]);
  drag(result, [3_500, 0], [3_500, 1_000]);
  expect(result.current.home.partitions).toEqual([[[3_500, 1_000], [3_500, 3_000]]]);
});

it("takes every step back, with the button and with the keyboard", () => {
  const { result } = open();
  drag(result, [4_500, 0], [4_500, 4_000]);
  drag(result, [1_000, 0], [1_000, 4_000]);
  expect(result.current.layout.walls).toHaveLength(2);
  act(() => result.current.editor.undo());
  expect(result.current.layout.walls).toHaveLength(1);
  press("z", { metaKey: true });
  expect(result.current.layout).toBe(NO_LAYOUT);
  expect(result.current.editor.canUndo).toBe(false);
  press("z", { ctrlKey: true });
  expect(result.current.layout).toBe(NO_LAYOUT);
});

it("removes the chosen wall", () => {
  const { result } = open();
  press("Delete");
  expect(result.current.home.partitions).toHaveLength(1);
  click(result, [3_000, 1_000]);
  press("Backspace");
  expect(result.current.home.partitions).toHaveLength(0);
});

it("goes back one thing at a time with Escape, and ends", () => {
  const { result } = open();
  click(result, [3_000, 1_000]);
  click(result, [1_000, 1_000]);
  press("Escape");
  expect(result.current.editor.shown).toBeNull();
  click(result, [3_000, 1_000]);
  press("Escape");
  expect(result.current.editor.selected).toBeNull();
  expect(onDone).not.toHaveBeenCalled();
  press("q");
  press("Escape");
  expect(onDone).toHaveBeenCalledOnce();
});

it("forgets what was begun when the editing ends", () => {
  const { result, rerender } = open();
  drag(result, [4_500, 0], [4_500, 4_000]);
  rerender({ isOn: false });
  expect(result.current.editor.canUndo).toBe(false);
  expect(result.current.editor.selected).toBeNull();
  press("Escape");
  expect(onDone).not.toHaveBeenCalled();
});
