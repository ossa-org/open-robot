import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { Sidebar } from "./Sidebar";
import { DUSTY, UPSTAIRS } from "./testing/robots";

vi.mock("./robot/RobotPicture", () => ({ RobotPicture: () => null }));

const acts = { onSelect: vi.fn(), onMenu: vi.fn(), onRename: vi.fn() };
const open = () =>
  render(<Sidebar robots={[DUSTY, UPSTAIRS]} dashboards={{}} selectedId="A1" renamingId={null} onAdd={null} {...acts} />);
const width = () => Number(screen.getByRole("separator").getAttribute("aria-valuenow"));

beforeEach(() => {
  localStorage.clear();
  Object.values(acts).forEach((act) => act.mockClear());
});

it("opens the menu of the robot that was pointed at", () => {
  open();
  fireEvent.contextMenu(screen.getByRole("button", { name: /Upstairs/ }));
  expect(acts.onSelect).toHaveBeenCalledWith("B2");
  expect(acts.onMenu).toHaveBeenCalledWith(UPSTAIRS);
});

it("is made wider within its limits, and keeps its width", () => {
  const { unmount } = open();
  const edge = screen.getByRole("separator");
  const start = width();
  fireEvent.keyDown(edge, { key: "ArrowRight" });
  expect(width()).toBeGreaterThan(start);
  fireEvent.keyDown(edge, { key: "Enter" });
  edge.setPointerCapture = () => undefined;
  edge.hasPointerCapture = () => true;
  fireEvent.pointerDown(edge, { pointerId: 1 });
  fireEvent.pointerMove(edge, { pointerId: 1, clientX: 2_000 });
  expect(width()).toBe(320);
  unmount();
  open();
  expect(width()).toBe(320);
  fireEvent.doubleClick(screen.getByRole("separator"));
  expect(width()).toBe(start);
});
