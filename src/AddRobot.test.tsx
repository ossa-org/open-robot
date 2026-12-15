import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AddRobot } from "./AddRobot";
import { failure, fakeHost } from "./testing/host";
import type { DiscoveredRobot } from "./types";

const home = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof fakeHost> }));

vi.mock("#host", () => ({
  get host() {
    return home.current.host;
  },
}));
vi.mock("./robot/RobotPicture", () => ({ RobotPicture: () => null }));

const DUSTY: DiscoveredRobot = {
  id: "A1",
  name: "Dusty",
  model: "i755840",
  address: "192.168.1.20",
  softwareVersion: null,
  discoveryMethod: "udp",
};

function open(props: Partial<Parameters<typeof AddRobot>[0]> = {}) {
  const onPaired = vi.fn();
  const onClose = vi.fn();
  const shown = render(<AddRobot paired={[]} target={null} onPaired={onPaired} onClose={onClose} {...props} />);
  return { onPaired, onClose, ...shown };
}

const button = (name: string) => screen.findByRole("button", { name });
const asked = (command: string) => home.current.ask.mock.calls.filter(([name]) => name === command);

beforeEach(() => {
  home.current = fakeHost({ discover_robots: () => [DUSTY], pair_robot: () => DUSTY });
});

describe("pairing", () => {
  it("pairs the robot that was chosen", async () => {
    const { onPaired } = open();
    await userEvent.click(await button("Dusty"));
    await waitFor(() => expect(onPaired).toHaveBeenCalledWith(DUSTY));
    expect(asked("pair_robot")[0][1]).toEqual({
      robotId: "A1",
      address: "192.168.1.20",
      name: "Dusty",
      model: "i755840",
    });
  });

  it("asks for Home as long as the robot has not answered", async () => {
    home.current.answers.pair_robot = () => new Promise(() => undefined);
    open();
    await userEvent.click(await button("Dusty"));
    expect(await screen.findByRole("heading", { name: "Hold Home on Dusty" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("can be tried again after the robot refused, and then works", async () => {
    let isHomeHeld = false;
    home.current.answers.pair_robot = () => {
      if (!isHomeHeld) {
        throw failure("password-refused");
      }
      return DUSTY;
    };
    const { onPaired } = open();
    await userEvent.click(await button("Dusty"));
    expect(await screen.findByText(/Hold Home until it plays a tune, or import a backup/)).toBeTruthy();
    expect(screen.queryByText(/cloud/i)).toBeNull();
    isHomeHeld = true;
    await userEvent.click(await button("Try again"));
    await waitFor(() => expect(onPaired).toHaveBeenCalledWith(DUSTY));
  });

  it.each(["pairing", "unreachable", "other"])("can be tried again after the failure %s", async (code) => {
    home.current.answers.pair_robot = () => {
      throw failure(code);
    };
    open();
    await userEvent.click(await button("Dusty"));
    expect(await screen.findByRole("heading", { name: "Pairing didn’t work" })).toBeTruthy();
    expect(screen.getByText("Keep the robot on its base. Hold Home until it plays a tune, then let go.")).toBeTruthy();
    await userEvent.click(await button("Try again"));
    await waitFor(() => expect(asked("pair_robot")).toHaveLength(2));
  });

  it("goes straight to a robot that is paired again", async () => {
    const { onPaired } = open({ target: DUSTY, paired: [DUSTY] });
    await waitFor(() => expect(onPaired).toHaveBeenCalledWith(DUSTY));
    expect(asked("discover_robots")).toHaveLength(0);
  });

  it("says nothing after it was cancelled", async () => {
    let answer: (robot: DiscoveredRobot) => void = () => undefined;
    home.current.answers.pair_robot = () => new Promise((resolve) => (answer = resolve));
    const { onPaired, onClose, unmount } = open();
    await userEvent.click(await button("Dusty"));
    await waitFor(() => expect(asked("pair_robot")).toHaveLength(1));
    await userEvent.click(await button("Cancel"));
    expect(onClose).toHaveBeenCalled();
    unmount();
    answer(DUSTY);
    await Promise.resolve();
    expect(onPaired).not.toHaveBeenCalled();
  });
});

describe("searching", () => {
  it("leaves out robots that are paired already", async () => {
    open({ paired: [DUSTY] });
    expect(await screen.findByRole("heading", { name: "No new robots found" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Dusty" })).toBeNull();
  });

  it("looks again when asked to", async () => {
    home.current.answers.discover_robots = () => [];
    open();
    const again = await button("Search again");
    home.current.answers.discover_robots = () => [DUSTY];
    await userEvent.click(again);
    expect(await button("Dusty")).toBeTruthy();
  });

  it("finds a robot at an address that was typed", async () => {
    home.current.answers.discover_robots = ({ address }) => (address === "192.168.1.20" ? [DUSTY] : []);
    open();
    await userEvent.type(await screen.findByLabelText("Address of the robot"), "192.168.1.20");
    await userEvent.click(await button("Connect"));
    expect(await button("Dusty")).toBeTruthy();
  });

  it("takes an address while another robot was found, and says when nobody is there", async () => {
    const far = { ...DUSTY, id: "B2", name: "Attic", address: "10.0.5.7" };
    home.current.answers.discover_robots = (input) => {
      const address = JSON.stringify(input ?? {});
      return address.includes("10.0.5.7") ? [far] : address.includes("10.0.5.9") ? [] : [DUSTY];
    };
    const { onPaired } = open();
    const field = await screen.findByLabelText("Address of the robot");
    expect(await button("Dusty")).toBeTruthy();
    await userEvent.type(field, "10.0.5.9{Enter}");
    expect(await screen.findByText("No robot answered at this address.")).toBeTruthy();
    expect(await button("Dusty")).toBeTruthy();
    await userEvent.clear(field);
    await userEvent.type(field, "10.0.5.7{Enter}");
    await userEvent.click(await button("Attic"));
    await waitFor(() => expect(onPaired).toHaveBeenCalled());
    expect(asked("pair_robot")[0][1]).toMatchObject({ address: "10.0.5.7" });
  });

  it("says when nobody answers at an address", async () => {
    home.current.answers.discover_robots = () => [];
    open();
    await userEvent.type(await screen.findByLabelText("Address of the robot"), "192.168.1.9");
    await userEvent.click(await button("Connect"));
    expect(await screen.findByText("No robot answered at this address.")).toBeTruthy();
  });

  it("shows why a search failed", async () => {
    home.current.answers.discover_robots = () => {
      throw failure("other", "The network is off");
    };
    open();
    expect(await screen.findByText("The network is off")).toBeTruthy();
    home.current.answers.discover_robots = () => {
      throw failure("other", "That is no address");
    };
    await userEvent.type(await screen.findByLabelText("Address of the robot"), "dusty");
    await userEvent.click(await button("Connect"));
    expect(await screen.findByText("That is no address")).toBeTruthy();
  });
});
