import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import type { MenuChoice } from "./host";
import { NO_LAYOUT, type Layout } from "./layout";
import { failure, fakeHost } from "./testing/host";
import { dashboard, DUSTY, UPSTAIRS } from "./testing/robots";
import type { Dashboard, PairedRobot, Run } from "./types";

const home = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof fakeHost> }));

vi.mock("#host", () => ({
  get host() {
    return home.current.host;
  },
}));
vi.mock("./robot/RobotPicture", () => ({ RobotPicture: () => null }));
vi.mock("./FloorMap", () => ({
  FloorMap: ({ onLayout, onClean, layout }: { onLayout: (next: Layout) => void; onClean: (number: number) => void; layout: Layout }) => (
    <div role="img" aria-label="The map">
      <button type="button" onClick={() => onLayout({ ...layout, names: [{ place: [1_000, 1_000], name: "Kitchen" }] })}>
        Name a room
      </button>
      <button type="button" onClick={() => onClean(7)}>
        Clean room 7
      </button>
      {layout.names.map(({ name }) => name).join()}
    </div>
  ),
}));

let robots: PairedRobot[];
let boards: Record<string, Dashboard>;

const button = (name: string) => screen.findByRole("button", { name });
const asked = (command: string) => home.current.ask.mock.calls.filter(([name]) => name === command).map(([, input]) => input);
const lastMenu = () => vi.mocked(home.current.host.popupMenu).mock.lastCall?.[0] ?? [];
const choose = (text: string) => lastMenu().find((choice: MenuChoice) => choice.text === text)?.action();

function answer(command: string, reply: (input: Record<string, unknown>) => unknown) {
  home.current.answers[command] = reply;
}

beforeEach(() => {
  localStorage.clear();
  robots = [DUSTY];
  boards = { A1: dashboard(), B2: dashboard({ robot: UPSTAIRS, modelSku: "r980020" }) };
  home.current = fakeHost({
    list_robots: () => robots,
    connect_robot: () => null,
    get_dashboard: ({ robotId }) => boards[String(robotId)],
    get_runs: () => [],
    get_layout: () => NO_LAYOUT,
    get_diagnostics: () => [],
    control_robot: () => true,
  });
});

describe("driving a robot", () => {
  it("connects to the robot and shows how it is", async () => {
    render(<App />);
    expect(await screen.findByText("Ready")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Dusty/ })).toBeTruthy();
    expect(asked("connect_robot")).toEqual([{ robotId: "A1" }]);
  });

  it.each<[string, Partial<Dashboard>, string]>([
    ["Clean", { availableCommands: ["start"] }, "start"],
    ["Pause", { phase: "cleaning", availableCommands: ["pause", "stop", "dock"] }, "pause"],
    ["Continue", { phase: "paused", availableCommands: ["resume", "stop", "dock"] }, "resume"],
    ["Stop", { phase: "cleaning", availableCommands: ["pause", "stop", "dock"] }, "stop"],
    ["Send to base", { phase: "cleaning", availableCommands: ["pause", "stop", "dock"] }, "dock"],
  ])("sends what %s means", async (name, state, command) => {
    boards.A1 = dashboard(state);
    render(<App />);
    await userEvent.click(await button(name));
    expect(asked("control_robot")).toEqual([{ robotId: "A1", command, regionId: null }]);
  });

  it("says when the robot did not react", async () => {
    answer("control_robot", () => false);
    render(<App />);
    await userEvent.click(await button("Clean"));
    expect(await screen.findByText("The robot didn’t start")).toBeTruthy();
  });

  it("says why a command failed, and lets it be sent again", async () => {
    answer("control_robot", () => {
      throw failure("not-connected", "The robot is busy");
    });
    render(<App />);
    await userEvent.click(await button("Clean"));
    expect(await screen.findByText("The robot is busy")).toBeTruthy();
    answer("control_robot", () => true);
    await userEvent.click(await button("Clean"));
    await waitFor(() => expect(screen.queryByText("The robot is busy")).toBeNull());
    expect(asked("control_robot")).toHaveLength(2);
  });

  it("sends the robot to a room", async () => {
    boards.A1 = dashboard({ rooms: [{ id: "7", name: "Kitchen" }] });
    render(<App />);
    await userEvent.click(await button("Choose a room"));
    choose("Kitchen");
    await waitFor(() => expect(asked("control_robot")).toEqual([{ robotId: "A1", command: "start", regionId: "7" }]));
  });

  it("shows a change that the robot reports by itself", async () => {
    render(<App />);
    await screen.findByText("Ready");
    boards.A1 = dashboard({ phase: "cleaning", availableCommands: ["pause"] });
    home.current.changed("A1");
    expect(await screen.findByText("Cleaning")).toBeTruthy();
    expect(await button("Pause")).toBeTruthy();
  });
});

describe("a robot in trouble", () => {
  it("can be paired again when it rejects the password", async () => {
    boards.A1 = dashboard({ link: "rejected", availableCommands: [] });
    answer("pair_robot", () => DUSTY);
    render(<App />);
    await userEvent.click(await button("Pair again"));
    await waitFor(() => expect(asked("pair_robot")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(asked("connect_robot").length).toBeGreaterThan(1);
  });

  it("is looked for when it is not reachable", async () => {
    boards.A1 = dashboard({ link: "retrying", trouble: "absent", availableCommands: [] });
    answer("discover_robots", () => []);
    render(<App />);
    await userEvent.click(await button("Find robot"));
    expect(await screen.findByText("The robot isn’t on this network")).toBeTruthy();
  });

  it("is only connected again when it is there but refuses", async () => {
    boards.A1 = dashboard({ link: "retrying", trouble: "refusing", availableCommands: [] });
    render(<App />);
    await userEvent.click(await button("Try again"));
    await waitFor(() => expect(asked("connect_robot")).toHaveLength(2));
    expect(asked("discover_robots")).toHaveLength(0);
  });
});

describe("what a person may do", () => {
  it("leaves no controls to somebody who may only look", async () => {
    robots = [{ ...DUSTY, level: "view" }];
    render(<App />);
    await screen.findByText("Ready");
    expect(screen.queryByRole("button", { name: "Clean" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Log" })).toBeNull();
  });

  it("does not offer to forget or rename a robot that one may only drive", async () => {
    robots = [{ ...DUSTY, level: "control" }];
    render(<App />);
    await userEvent.click(await button("More"));
    const texts = lastMenu().map(({ text }) => text);
    expect(texts).toContain("Build New Map…");
    expect(texts).not.toContain("Forget…");
    expect(texts).not.toContain("Rename…");
  });

  it("says so when there is nothing to see", async () => {
    robots = [];
    home.current.host.mayAdd = async () => false;
    render(<App />);
    expect(await screen.findByText("No robots shared with you")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add robot" })).toBeNull();
  });
});

describe("the list of robots", () => {
  it("starts with adding one, and opens it once it is paired", async () => {
    robots = [];
    answer("discover_robots", () => [DUSTY]);
    answer("pair_robot", () => {
      robots = [DUSTY];
      return DUSTY;
    });
    render(<App />);
    await userEvent.click(await button("Add robot"));
    await userEvent.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Dusty" }));
    expect(await screen.findByRole("heading", { name: /Dusty/ })).toBeTruthy();
    expect(await button("Clean")).toBeTruthy();
  });

  it("forgets a robot only after a yes", async () => {
    answer("forget_robot", () => {
      robots = [];
      return null;
    });
    render(<App />);
    await userEvent.click(await button("More"));
    expect(lastMenu().find(({ text }) => text === "Forget…")?.isDanger).toBe(true);
    vi.mocked(home.current.host.confirm).mockResolvedValueOnce(false);
    choose("Forget…");
    await Promise.resolve();
    expect(asked("forget_robot")).toHaveLength(0);
    choose("Forget…");
    await waitFor(() => expect(asked("forget_robot")).toEqual([{ robotId: "A1" }]));
    expect(await button("Add robot")).toBeTruthy();
  });

  it("says why the robots cannot be read", async () => {
    answer("list_robots", () => {
      throw failure("storage", "The disk is full");
    });
    render(<App />);
    expect(await screen.findByText("The disk is full")).toBeTruthy();
  });

  it("starts mapping only from the base", async () => {
    boards.A1 = dashboard({ availableCommands: ["start"] });
    render(<App />);
    await userEvent.click(await button("More"));
    choose("Build New Map…");
    const start = await within(await screen.findByRole("dialog")).findByRole("button", { name: "Start" });
    expect(start).toHaveProperty("disabled", true);
    boards.A1 = dashboard();
    home.current.changed("A1");
    await waitFor(() => expect(start).toHaveProperty("disabled", false));
    await userEvent.click(start);
    await waitFor(() => expect(asked("control_robot")).toEqual([{ robotId: "A1", command: "train", regionId: null }]));
  });
});

describe("a robot with a map", () => {
  const LOOP = [0, 0, 5_000, 0, 5_000, 4_000, 0, 4_000, 0, 300, 4_700, 300, 4_700, 3_700, 300, 3_700, 300, 600];
  const RUN: Run = { id: "r", kind: "clean", mapId: "m", startedAt: 1, segments: [LOOP] };
  let layout: Layout;

  beforeEach(() => {
    layout = NO_LAYOUT;
    boards.A1 = dashboard({ mapId: "m", rooms: [{ id: "7", name: "Room 7" }] });
    answer("get_runs", () => [RUN]);
    answer("get_layout", () => layout);
    answer("save_layout", () => null);
  });

  it("keeps what a person told about the rooms", async () => {
    render(<App />);
    await userEvent.click(await button("Name a room"));
    expect(await screen.findByText(/Kitchen/)).toBeTruthy();
    expect(asked("save_layout")).toHaveLength(1);
  });

  it("puts the rooms back when they could not be kept", async () => {
    answer("save_layout", () => {
      throw failure("storage", "The disk is full");
    });
    render(<App />);
    await userEvent.click(await button("Name a room"));
    expect(await screen.findByText("The disk is full")).toBeTruthy();
    expect(screen.queryByText(/Kitchen/)).toBeNull();
  });

  it("is sent to a room from the map, and by the name that a person gave it", async () => {
    layout = { ...NO_LAYOUT, numbers: [{ place: [2_500, 2_000], number: 7 }], names: [{ place: [2_500, 2_000], name: "Salon" }] };
    render(<App />);
    await userEvent.click(await button("Clean room 7"));
    await userEvent.click(await button("Choose a room"));
    choose("Salon");
    await waitFor(() => expect(asked("control_robot")).toHaveLength(2));
    expect(asked("control_robot")[1]).toEqual({ robotId: "A1", command: "start", regionId: "7" });
    await waitFor(() => expect(asked("save_layout").length).toBeGreaterThan(0), { timeout: 4_000 });
    expect(JSON.stringify(asked("save_layout")[0])).toContain('"labels":[{"number":7,"name":"Salon"}]');
  });

  it.each([
    ["done", 2, 2, "2 of 2 rooms recognized"],
    ["done", 1, 2, "Start again to look for the others."],
    ["refused", 0, 2, "The robot refused its rooms"],
    ["needsHelp", 1, 2, "The robot needs help"],
  ])("looks for its rooms and tells how it ended: %s, %d of %d", async (end, found, rooms, words) => {
    answer("recognize_rooms", () => ({ end, found, rooms }));
    render(<App />);
    await button("Name a room");
    await userEvent.click(await button("More"));
    choose("Recognize Rooms…");
    await userEvent.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Start" }));
    expect(await screen.findByText(words)).toBeTruthy();
    expect(asked("recognize_rooms")).toHaveLength(1);
  });

  it("says nothing when a person ended the search, and says why it failed", async () => {
    answer("recognize_rooms", () => ({ end: "stopped", found: 0, rooms: 2 }));
    layout = { ...NO_LAYOUT, numbers: [{ place: [2_500, 2_000], number: 7 }] };
    render(<App />);
    await button("Name a room");
    const start = async () => {
      await userEvent.click(await button("More"));
      choose("Map Every Room…");
      await userEvent.click(await within(await screen.findByRole("dialog", { name: "Map every room" })).findByRole("button", { name: "Start" }));
    };
    await start();
    expect(screen.queryByText(/rooms mapped/)).toBeNull();
    answer("recognize_rooms", () => {
      throw failure("not-connected", "The robot is busy");
    });
    await start();
    expect(await screen.findByText("The robot is busy")).toBeTruthy();
  });

  it("shows how far the search is, and stops it", async () => {
    boards.A1 = dashboard({ mapId: "m", survey: { number: 3, found: 1, rooms: 4, resting: false, refused: false, thorough: true } });
    render(<App />);
    expect(await screen.findByText("Mapping rooms: 1 of 4")).toBeTruthy();
    expect(screen.getByText("Cleaning room 3")).toBeTruthy();
    await userEvent.click(await button("Stop"));
    expect(asked("control_robot")).toEqual([{ robotId: "A1", command: "dock", regionId: null }]);
    boards.A1 = dashboard({ mapId: "m", survey: { number: 3, found: 1, rooms: 4, resting: true, refused: false, thorough: false } });
    home.current.changed("A1");
    expect(await screen.findByText("Returning to the base")).toBeTruthy();
    boards.A1 = dashboard({ mapId: "m", survey: { number: 3, found: 1, rooms: 4, resting: true, refused: true, thorough: false } });
    home.current.changed("A1");
    expect(await screen.findByText("The robot refused room 3")).toBeTruthy();
  });

  it("is exported, and goes from the map to the robot and to the log", async () => {
    answer("get_traffic", () => []);
    render(<App />);
    await button("Name a room");
    await userEvent.click(await button("More"));
    choose("Export Map…");
    await waitFor(() => expect(home.current.host.saveText).toHaveBeenCalledWith("Dusty map", expect.anything(), expect.stringContaining("{")));
    await userEvent.click(await button("Robot"));
    expect(screen.queryByRole("img", { name: "The map" })).toBeNull();
    await userEvent.click(await button("Log"));
    expect(await screen.findByText("No messages yet")).toBeTruthy();
    expect(localStorage.getItem("view")).toBe("robot");
  });

  it("says when its layout cannot be read", async () => {
    answer("get_layout", () => {
      throw failure("storage", "The disk is full");
    });
    render(<App />);
    expect(await screen.findByText("The disk is full")).toBeTruthy();
    await userEvent.click(await button("Name a room"));
    expect(asked("save_layout")).toHaveLength(0);
  });
});

describe("on a desktop", () => {
  let press: (id: string) => void;

  async function open() {
    home.current.host.menuBar = {
      onItem: (chosen) => {
        press = chosen;
        return () => undefined;
      },
      exportAll: vi.fn(async () => undefined),
      importAll: vi.fn(async () => true),
    };
    const shown = render(<App />);
    await waitFor(() => expect(asked("connect_robot").length).toBeGreaterThan(0));
    const logo = screen.getByRole("img", { name: "Open Robot" });
    logo.dispatchEvent(new Event("transitionend", { bubbles: true }));
    await screen.findByRole("complementary", { name: "Robots" });
    return shown;
  }

  it("goes from one robot to another", async () => {
    robots = [DUSTY, UPSTAIRS];
    await open();
    await userEvent.click(await button("Upstairs Not connected"));
    expect(await screen.findByRole("heading", { name: /Upstairs/ })).toBeTruthy();
    expect(asked("connect_robot")).toEqual([{ robotId: "A1" }, { robotId: "B2" }]);
  });

  it("gives a robot a name", async () => {
    answer("rename_robot", ({ name }) => {
      robots = [{ ...DUSTY, name: String(name) }];
      return robots[0];
    });
    await open();
    press("rename");
    const field = await screen.findByLabelText("Robot name");
    await userEvent.clear(field);
    await userEvent.type(field, "Kurz{Enter}");
    expect(await screen.findByRole("heading", { name: /Kurz/ })).toBeTruthy();
  });

  it("warns of the passwords before it exports them", async () => {
    await open();
    vi.mocked(home.current.host.confirm).mockResolvedValueOnce(false);
    press("export");
    await waitFor(() => expect(home.current.host.confirm).toHaveBeenCalledOnce());
    expect(vi.mocked(home.current.host.confirm).mock.calls[0][0].title).toBe("The export contains passwords");
    expect(home.current.host.menuBar?.exportAll).not.toHaveBeenCalled();
    press("export");
    await waitFor(() => expect(home.current.host.menuBar?.exportAll).toHaveBeenCalledOnce());
  });

  it("shows the robots that an import brought", async () => {
    await open();
    robots = [DUSTY, UPSTAIRS];
    press("import");
    expect(await screen.findByText("Upstairs")).toBeTruthy();
  });

  it("does what the menu bar says", async () => {
    await open();
    press("details");
    expect(await screen.findByRole("complementary", { name: "Details" })).toBeTruthy();
    press("sidebar");
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Robots" })).toBeNull());
    press("rooms");
    press("every-room");
    press("exportMap");
    press("unknown");
    expect(screen.queryByRole("dialog")).toBeNull();
    press("map");
    expect(await screen.findByRole("dialog", { name: "Build a new map" })).toBeTruthy();
    await userEvent.click(await button("Cancel"));
    press("add");
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });

  it("says why an import or an export failed", async () => {
    await open();
    vi.mocked(home.current.host.menuBar!.importAll).mockRejectedValueOnce(failure("backup", "This is no backup"));
    press("import");
    expect(await screen.findByText("This is no backup")).toBeTruthy();
    vi.mocked(home.current.host.menuBar!.exportAll).mockRejectedValueOnce(failure("storage", "The disk is full"));
    press("export");
    expect(await screen.findByText("The disk is full")).toBeTruthy();
  });
});
