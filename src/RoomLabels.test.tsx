import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import type { MenuChoice } from "./host";
import { NO_LAYOUT } from "./layout";
import { RoomLabels } from "./RoomLabels";
import type { Room } from "./rooms";
import { fakeHost } from "./testing/host";

const home = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof fakeHost> }));

vi.mock("#host", () => ({
  get host() {
    return home.current.host;
  },
}));

const room = (x: number, next: number[]): Room => ({ middle: [x, 500], area: 12_340_000, cells: [[x, 500]], next });
const ROOMS = [room(500, [1]), room(5_000, [0])];
const acts = { onClean: vi.fn(), onName: vi.fn(), onDivide: vi.fn(), onJoin: vi.fn() };
const choose = (text: string) =>
  vi.mocked(home.current.host.popupMenu).mock.lastCall?.[0].find((one: MenuChoice) => one.text === text)?.action();

beforeEach(() => {
  home.current = fakeHost();
  Object.values(acts).forEach((act) => act.mockClear());
});

it("shows how large a room is until it has a name", () => {
  render(<RoomLabels ref={null} rooms={ROOMS} layout={NO_LAYOUT} fixed={false} drawn={false} cleanable={[]} {...acts} />);
  expect(screen.getAllByRole("button", { name: /12[.,]3 m²/ })).toHaveLength(2);
});

it("names, divides and joins a room from its menu", async () => {
  render(<RoomLabels ref={null} rooms={ROOMS} layout={NO_LAYOUT} fixed={false} drawn cleanable={[]} {...acts} />);
  const [first] = screen.getAllByRole("button");
  await userEvent.click(first);
  choose("Divide…");
  expect(acts.onDivide).toHaveBeenCalledOnce();
  vi.mocked(home.current.host.popupMenu).mock.lastCall?.[0].find(({ text }) => text.startsWith("Join with"))?.action();
  expect(acts.onJoin).toHaveBeenCalledWith(ROOMS[0], ROOMS[1]);
  choose("Name…");
  await userEvent.type(await screen.findByLabelText("Room name"), "Kitchen{Enter}");
  expect(acts.onName).toHaveBeenCalledWith(ROOMS[0], "Kitchen");
  await userEvent.click(screen.getAllByRole("button")[0]);
  choose("Name…");
  await userEvent.type(await screen.findByLabelText("Room name"), "Hall{Escape}");
  expect(acts.onName).toHaveBeenCalledOnce();
});

it("sends the robot to a room that it knows by its number", async () => {
  const layout = { ...NO_LAYOUT, numbers: [{ number: 7, place: [500, 500] as [number, number] }] };
  render(<RoomLabels ref={null} rooms={ROOMS} layout={layout} fixed={false} drawn cleanable={[7]} {...acts} />);
  await userEvent.click(screen.getByRole("button", { name: /#7/ }));
  choose("Clean This Room");
  expect(acts.onClean).toHaveBeenCalledWith(7);
});
