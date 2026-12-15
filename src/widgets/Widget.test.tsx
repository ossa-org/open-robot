import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Baby, CookingPot, DoorOpen } from "lucide-react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { failure, fakeHost } from "../testing/host";
import { dashboard } from "../testing/robots";
import type { Dashboard, Run } from "../types";
import type { Asked } from "./asked";
import { roomIcon } from "./roomIcons";
import { Widget } from "./Widget";

const home = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof fakeHost> }));
vi.mock("#host", () => ({
  get host() {
    return home.current.host;
  },
}));
vi.mock("./MapWidget", () => ({ MapWidget: () => <p>The map</p> }));

const ROOMS = [
  { id: "7", name: "Kitchen" },
  { id: "9", name: "Hall" },
  { id: "11", name: "Cellar" },
];
const lane = (startedAt: number): Run => ({ id: `${startedAt}`, kind: "clean", mapId: null, startedAt, segments: [[0, 0, 10_000, 0]] });
let board: Dashboard;
let runs: Run[];

const open = (name: Asked["name"], size: Asked["size"], config: Asked["config"] = {}) =>
  render(<Widget name={name} robotId="A1" size={size} config={config} />);
const commands = () => home.current.ask.mock.calls.filter(([name]) => name === "control_robot").map(([, input]) => input);

beforeEach(() => {
  board = dashboard({ batteryPercent: 82 });
  runs = [];
  home.current = fakeHost({ get_dashboard: () => board, get_runs: () => runs, control_robot: () => true });
});

describe("the robot", () => {
  it("shows its battery and its state in the smallest size", async () => {
    open("robot", "mini");
    expect(await screen.findByText("Charging")).toBeTruthy();
    expect(screen.getByText("82")).toBeTruthy();
  });

  it("shows no old battery while it is away", async () => {
    board = dashboard({ link: "retrying", batteryPercent: 82 });
    open("robot", "small");
    expect((await screen.findByText("Not reachable")).textContent).toBe("Not reachable");
  });

  it("gives its place to a problem, and takes it back", async () => {
    board = dashboard({ notice: { level: "warning", title: "The bin is full", detail: null } });
    const { container } = open("robot", "small");
    expect(await screen.findByText("The bin is full")).toBeTruthy();
    expect(container.querySelector("img")).toBeNull();
    board = dashboard({ phase: "cleaning", batteryPercent: 80 });
    act(() => home.current.changed("A1"));
    expect(await screen.findByText("Cleaning, 80%")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Dusty" }).getAttribute("src")).toBe("./pictures/i7-light.png");
  });

  it("is steered, and says what it did not do", async () => {
    board = dashboard({ phase: "cleaning", rooms: ROOMS, run: { ...lane(1), room: 7 }, availableCommands: ["pause", "stop", "dock"] });
    open("robot", "wide");
    expect(await screen.findByText("Cleaning: Kitchen")).toBeTruthy();
    expect(screen.getByText("3 m², Battery 100%")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(commands()).toEqual([{ robotId: "A1", command: "pause", regionId: null }]));
    home.current.answers.control_robot = () => false;
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Stop" }).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect((await screen.findByRole("status")).textContent).toBe("The robot didn’t stop");
    home.current.answers.control_robot = () => {
      throw failure("offline", "The robot is away");
    };
    fireEvent.click(screen.getByRole("button", { name: "Send to base" }));
    expect(await screen.findByText("The robot is away")).toBeTruthy();
  });

  it("has buttons that do nothing for who may only look", async () => {
    board = dashboard({ availableCommands: [] });
    open("robot", "wide");
    await screen.findByText("Ready");
    const buttons = ["Stop", "Clean", "Send to base"].map((name) => screen.getByRole<HTMLButtonElement>("button", { name }));
    expect(buttons.every(({ disabled }) => disabled)).toBe(true);
  });
});

describe("the cleanings", () => {
  it("tells the last one", async () => {
    runs = [lane(Date.now() / 1000 - 1)];
    open("cleanings", "mini");
    expect(await screen.findByText("3 m²")).toBeTruthy();
  });

  it("says that there was none", async () => {
    open("cleanings", "mini");
    expect(await screen.findByText("Not cleaned yet")).toBeTruthy();
  });

  it("shows a week", async () => {
    runs = [lane(Date.now() / 1000 - 1)];
    open("cleanings", "wide");
    expect(await screen.findByText("1×")).toBeTruthy();
    const bars = screen.getAllByRole("listitem").map((day) => day.querySelector("i")?.dataset.empty);
    expect(bars).toEqual(["true", "true", "true", "true", "true", "true", "false"]);
  });
});

it("opens the robot with a tap beside the buttons", async () => {
  const openRobot = vi.fn();
  Object.assign(home.current.host, { openRobot });
  board = dashboard({ availableCommands: ["start"] });
  open("robot", "wide");
  fireEvent.click(await screen.findByRole("button", { name: "Clean" }));
  expect(openRobot).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Open the robot" }));
  expect(openRobot).toHaveBeenCalledOnce();
});

describe("the rooms", () => {
  it("are cleaned with a tap, without the ones a person hid", async () => {
    board = dashboard({ rooms: ROOMS });
    open("rooms", "wide", { "room-11": "hidden" });
    await screen.findByRole("button", { name: "Kitchen" });
    expect(screen.queryByText("Cellar")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Hall" }));
    await waitFor(() => expect(commands()).toEqual([{ robotId: "A1", command: "start", regionId: "9" }]));
  });

  it("show where the robot is, and wait until it is free", async () => {
    board = dashboard({ phase: "cleaning", rooms: ROOMS, run: { ...lane(1), room: 9 }, availableCommands: ["pause"] });
    open("rooms", "wide");
    const hall = await screen.findByRole<HTMLButtonElement>("button", { name: "Hall", pressed: true });
    expect(hall.disabled).toBe(true);
    expect(screen.getByText("Cleaning: Hall")).toBeTruthy();
  });

  it("are missing until the robot has told some", async () => {
    open("rooms", "wide");
    expect(await screen.findByText("No rooms yet")).toBeTruthy();
  });

  it("get the picture a person chose, or the one of their name", () => {
    expect(roomIcon("auto", "Kuchnia")).toBe(CookingPot);
    expect(roomIcon(undefined, "Dach")).toBe(DoorOpen);
    expect(roomIcon("children", "Kuchnia")).toBe(Baby);
    expect(roomIcon("constructor", "Dach")).toBe(DoorOpen);
  });
});

it("loads the map only when it is asked for", async () => {
  open("map", "wide");
  expect(await screen.findByText("The map")).toBeTruthy();
});
