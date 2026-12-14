import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { Details } from "./Details";
import { failure, fakeHost } from "./testing/host";
import { dashboard, DUSTY } from "./testing/robots";
import type { Dashboard, PairedRobot } from "./types";

const home = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof fakeHost> }));

vi.mock("#host", () => ({
  get host() {
    return home.current.host;
  },
}));
vi.mock("./robot/RobotPicture", () => ({ RobotPicture: () => null }));

const SETTINGS = [
  { id: "childLock", value: "off", choices: ["on", "off"] },
  { id: "carpetBoost", value: "auto", choices: ["auto", "eco", "performance"] },
];
const onRename = vi.fn();
const tab = (name: string) => userEvent.click(screen.getByRole("tab", { name }));

function open(state: Partial<Dashboard> = {}, robot: PairedRobot = DUSTY) {
  return render(<Details robot={robot} dashboard={dashboard(state)} onRename={onRename} />);
}

beforeEach(() => {
  onRename.mockClear();
  home.current = fakeHost({
    get_diagnostics: () => [
      { path: "bbmssn.nMssn", value: "412" },
      { path: "batPct", value: "81" },
      { path: "cap.maps", value: "" },
    ],
    change_setting: () => true,
  });
});

it("says what the robot is and what it carries", () => {
  open({ supplies: [{ id: "bag", label: "Full" }], softwareVersion: "lewis+22.52.10+9" });
  expect(screen.getByText("192.168.1.20")).toBeTruthy();
  expect(screen.getByText("Base bag")).toBeTruthy();
  expect(screen.getByText("lewis 22.52.10")).toBeTruthy();
});

it("changes a setting, and puts it back when the robot does not take it", async () => {
  open({ settings: SETTINGS });
  await tab("Settings");
  await userEvent.click(screen.getByRole("switch"));
  expect(home.current.ask).toHaveBeenCalledWith("change_setting", { robotId: "A1", setting: "childLock", value: "on" });
  home.current.answers.change_setting = () => false;
  const select = screen.getAllByRole("combobox")[0];
  await userEvent.selectOptions(select, "eco");
  await screen.findByText(/The robot didn’t change/);
  expect(select).toHaveProperty("value", "auto");
  home.current.answers.change_setting = () => {
    throw failure("not-connected", "The robot is busy");
  };
  await userEvent.selectOptions(select, "eco");
  await screen.findByText("The robot is busy");
});

it("shows a value that is not among the choices", async () => {
  open({ settings: [{ id: "carpetBoost", value: "odd", choices: ["auto"] }] });
  await tab("Settings");
  expect(screen.getAllByRole("option")).toHaveLength(2);
});

it("offers nothing to change where there is nothing", async () => {
  const { rerender } = open();
  await tab("Settings");
  expect(screen.getByText("Nothing to change")).toBeTruthy();
  rerender(<Details robot={DUSTY} dashboard={dashboard({ link: "retrying" })} onRename={onRename} />);
  expect(screen.getByText("Not connected")).toBeTruthy();
});

it("renames with Enter, not with an empty name and not after Escape", async () => {
  open();
  await tab("Settings");
  const name = screen.getByLabelText("Name");
  await userEvent.clear(name);
  await userEvent.type(name, "{Enter}");
  expect(name).toHaveProperty("value", "Dusty");
  await userEvent.type(name, "x{Escape}");
  expect(name).toHaveProperty("value", "Dusty");
  expect(onRename).not.toHaveBeenCalled();
  await userEvent.clear(name);
  await userEvent.type(name, " Kurz {Enter}");
  expect(onRename).toHaveBeenCalledExactlyOnceWith("Kurz");
});

it("shows everything the robot reports and finds it", async () => {
  open();
  await tab("Data");
  await waitFor(() => expect(screen.getByText("batPct")).toBeTruthy());
  expect(screen.getByText("empty")).toBeTruthy();
  await userEvent.type(screen.getByLabelText("Filter reported data"), "nmssn");
  expect(screen.queryByText("batPct")).toBeNull();
  await userEvent.type(screen.getByLabelText("Filter reported data"), "zzz");
  expect(screen.getByText("No match")).toBeTruthy();
});

it("says why there is no history", async () => {
  home.current.answers.get_diagnostics = () => {
    throw failure("not-connected", "The robot is busy");
  };
  open();
  await tab("History");
  await screen.findByText("The robot is busy");
});

it("goes from tab to tab with the arrow keys, around the end", () => {
  open();
  const tabs = screen.getByRole("tablist");
  fireEvent.keyDown(tabs, { key: "ArrowLeft" });
  expect(screen.getByRole("tab", { name: "Data" }).getAttribute("aria-selected")).toBe("true");
  fireEvent.keyDown(tabs, { key: "ArrowRight" });
  fireEvent.keyDown(tabs, { key: "x" });
  expect(screen.getByRole("tab", { name: "Robot" }).getAttribute("aria-selected")).toBe("true");
});

it("keeps the raw data from somebody who does not manage the robot", () => {
  open({}, { ...DUSTY, level: "control" });
  expect(screen.getAllByRole("tab").map((one) => one.textContent)).toEqual(["Robot", "Settings"]);
  expect(home.current.ask).not.toHaveBeenCalled();
});

it("has no tabs for somebody who may only look", () => {
  open({}, { ...DUSTY, level: "view" });
  expect(screen.queryByRole("tab")).toBeNull();
});
