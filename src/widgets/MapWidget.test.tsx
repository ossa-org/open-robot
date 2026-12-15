import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NO_LAYOUT } from "../layout";
import { failure, fakeHost } from "../testing/host";
import { dashboard } from "../testing/robots";
import type { Dashboard } from "../types";
import type { WidgetSize } from "./asked";
import { MapWidget, type MapConfig } from "./MapWidget";

const home = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof fakeHost> }));
const shown = vi.hoisted(() => [] as { fixed: { flat: boolean; walls: boolean; names: boolean; heated: boolean; inset: { bottom: number } } }[]);

vi.mock("#host", () => ({
  get host() {
    return home.current.host;
  },
}));
vi.mock("../FloorMap", () => ({
  FloorMap: (props: (typeof shown)[number]) => {
    shown.push(props);
    return <div role="img" aria-label="The map" />;
  },
}));

const RUN = { id: "r", kind: "clean", mapId: "m", startedAt: 1, segments: [[0, 0, 100, 100]] };
let board: Dashboard;

const open = (config: MapConfig = {}, size: WidgetSize = "wide") => render(<MapWidget robotId="A1" config={config} size={size} />);

beforeEach(() => {
  shown.length = 0;
  board = dashboard({ mapId: "m" });
  home.current = fakeHost({ get_dashboard: () => board, get_runs: () => [RUN], get_layout: () => NO_LAYOUT });
});

describe("a map on a dashboard", () => {
  it("shows the model with walls, drives and how the robot is", async () => {
    open({ status: true });
    await screen.findByRole("img", { name: "The map" });
    expect(await screen.findByText("Ready")).toBeTruthy();
    expect(screen.getByText("Dusty")).toBeTruthy();
    expect(shown.at(-1)?.fixed).toMatchObject({ flat: false, walls: true, names: false, heated: true });
  });

  it("shows what a person chose, and no walls where it is small", async () => {
    open({ look: "plan", drives: false }, "small");
    await screen.findByRole("img", { name: "The map" });
    expect(shown.at(-1)?.fixed).toMatchObject({ flat: true, walls: false, heated: false });
    expect(screen.queryByText("Ready")).toBeNull();
  });

  it("has the names of the rooms and the buttons of the robot when it is large", async () => {
    board = dashboard({ mapId: "m", phase: "cleaning", batteryPercent: 82, run: { ...RUN, kind: "clean" }, availableCommands: ["pause"] });
    home.current.answers.control_robot = () => true;
    open({}, "large");
    expect((await screen.findByText(/^Cleaning, /)).textContent).toBe("Cleaning, 0 m², 82%");
    await screen.findByRole("img", { name: "The map" });
    expect(shown.at(-1)?.fixed).toMatchObject({ names: true });
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() => expect(home.current.ask).toHaveBeenCalledWith("control_robot", { robotId: "A1", command: "pause", regionId: null }));
  });

  it("says that there is no map yet", async () => {
    home.current.answers.get_runs = () => [];
    open();
    expect(await screen.findByText("No map yet")).toBeTruthy();
  });

  it("keeps what it showed while the robot cannot be asked, and hears only of its own", async () => {
    open({ status: true });
    await screen.findByText("Ready");
    home.current.answers.get_dashboard = () => {
      throw failure("storage");
    };
    home.current.changed("A1");
    await waitFor(() => expect(home.current.ask.mock.calls.filter(([name]) => name === "get_dashboard")).toHaveLength(2));
    expect(screen.getByText("Ready")).toBeTruthy();
    home.current.answers.get_dashboard = () => dashboard({ phase: "cleaning", mapId: "m" });
    home.current.changed("B2");
    expect(screen.getByText("Ready")).toBeTruthy();
    home.current.changed(null);
    expect(await screen.findByText("Cleaning")).toBeTruthy();
  });
});
