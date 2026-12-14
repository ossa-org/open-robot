import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { LogView } from "./LogView";
import { fakeHost } from "./testing/host";
import type { Message } from "./types";

const home = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof fakeHost> }));

vi.mock("#host", () => ({
  get host() {
    return home.current.host;
  },
}));

const HEIGHT = 260;
let messages: Message[];

const say = (topic: string, payload: object, source: Message["source"] = "received") =>
  messages.push({ seq: messages.length + 1, at: 1_790_000_000_000 + messages.length, source, topic, payload: JSON.stringify(payload) });
const rows = () => within(screen.getByRole("listbox", { name: "Messages" })).getAllByRole("option");
const chosen = () => rows().filter((row) => row.getAttribute("aria-selected") === "true");
const button = (name: string | RegExp) => screen.getByRole("button", { name });

beforeEach(() => {
  messages = [];
  say("connecting", { address: "192.168.1.20" }, "session");
  say("$aws/things/A1/shadow/update", { state: { reported: { batPct: 81 } } });
  say("cmd", { command: "start" }, "sent");
  home.current = fakeHost({ get_traffic: ({ after }) => messages.filter(({ seq }) => seq > Number(after)) });
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(HEIGHT);
});

async function open() {
  render(<LogView robotId="A1" />);
  const list = screen.getByRole("listbox", { name: "Messages" });
  fireEvent.scroll(list);
  await within(list).findAllByRole("option");
  return list;
}

it("shows messages as they come", async () => {
  await open();
  expect(rows()).toHaveLength(3);
  say("cmd", { command: "pause" }, "sent");
  await waitFor(() => expect(rows()).toHaveLength(4));
});

it("finds messages by their kind and by words", async () => {
  await open();
  await userEvent.selectOptions(screen.getByLabelText("Show"), "Commands");
  expect(rows()).toHaveLength(1);
  await userEvent.selectOptions(screen.getByLabelText("Show"), "All");
  await userEvent.type(screen.getByLabelText("Filter the log"), "batpct 81");
  expect(rows()).toHaveLength(1);
  await userEvent.type(screen.getByLabelText("Filter the log"), " nothing");
  expect(screen.getByText("No match")).toBeTruthy();
});

it("stands still when a message is picked, counts the new ones and follows again", async () => {
  await open();
  fireEvent.pointerDown(rows()[2], { button: 0 });
  expect(screen.getByText(/"command": "start"/)).toBeTruthy();
  say("cmd", { command: "dock" }, "sent");
  await userEvent.click(await screen.findByRole("button", { name: "1 new" }));
  expect(chosen()).toHaveLength(0);
  expect(button("Pause")).toBeTruthy();
});

it("picks several with Shift, one more with Ctrl, all with the keyboard, and lets go", async () => {
  const list = await open();
  fireEvent.pointerDown(rows()[0], { button: 2 });
  expect(chosen()).toHaveLength(0);
  fireEvent.pointerDown(rows()[0], { button: 0 });
  fireEvent.pointerDown(rows()[2], { button: 0, shiftKey: true });
  expect(chosen()).toHaveLength(3);
  fireEvent.pointerDown(rows()[1], { button: 0, ctrlKey: true });
  expect(chosen()).toHaveLength(2);
  fireEvent.pointerDown(rows()[1], { button: 0, ctrlKey: true });
  expect(chosen()).toHaveLength(3);
  fireEvent.keyDown(list, { key: "Escape" });
  expect(chosen()).toHaveLength(0);
  fireEvent.keyDown(list, { key: "a", metaKey: true });
  expect(screen.getByText("3 selected")).toBeTruthy();
  fireEvent.keyDown(list, { key: "Escape" });
  fireEvent.keyDown(list, { key: "ArrowUp" });
  fireEvent.keyDown(list, { key: "ArrowUp" });
  expect(rows().indexOf(chosen()[0])).toBe(1);
  fireEvent.keyDown(list, { key: "ArrowDown" });
  expect(rows().indexOf(chosen()[0])).toBe(2);
  fireEvent.keyDown(list, { key: "x" });
  fireEvent.pointerDown(rows()[2], { button: 0 });
  expect(chosen()).toHaveLength(0);
});

it("picks with a drag over the rows", async () => {
  await open();
  fireEvent.pointerDown(rows()[0], { button: 0 });
  fireEvent.pointerEnter(rows()[1], { buttons: 1 });
  expect(chosen()).toHaveLength(2);
});

it("copies, also where the clipboard is closed", async () => {
  const list = await open();
  const write = vi.fn(async () => undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: write } });
  fireEvent.click(button("Copy all shown"));
  await screen.findByText("Copied 3");
  expect(write).toHaveBeenCalledWith(expect.stringContaining('-> cmd {"command":"start"}'));
  write.mockRejectedValueOnce(new Error("closed"));
  const older = vi.fn(() => true);
  Object.defineProperty(document, "execCommand", { configurable: true, value: older });
  fireEvent.pointerDown(rows()[0], { button: 0 });
  fireEvent.keyDown(list, { key: "c", ctrlKey: true });
  await screen.findByText("Copied 1");
  expect(older).toHaveBeenCalledWith("copy");
});

it("saves what is shown, and says why it could not", async () => {
  await open();
  await userEvent.click(button("Export all shown"));
  await screen.findByText("Saved");
  const [, kind, contents] = vi.mocked(home.current.host.saveText).mock.calls[0];
  expect(kind.endings).toEqual(["jsonl"]);
  expect(contents.trim().split("\n")).toHaveLength(3);
  vi.mocked(home.current.host.saveText).mockRejectedValueOnce({ code: "storage", message: "The disk is full" });
  await userEvent.click(button("Export all shown"));
  await screen.findByText("The disk is full");
});

it("draws only the rows in sight of a long log, and stops following on the way up", async () => {
  for (let count = 0; count < 500; count += 1) {
    say("cmd", { command: "start", count }, "sent");
  }
  const list = await open();
  expect(rows().length).toBeLessThan(60);
  expect(within(list).getAllByLabelText("Sent").length).toBeGreaterThan(0);
  fireEvent.wheel(list, { deltaY: -10 });
  expect(button("Follow the newest")).toBeTruthy();
});

it("says that nothing came yet", async () => {
  messages = [];
  render(<LogView robotId="A1" />);
  expect(await screen.findByText("No messages yet")).toBeTruthy();
});
