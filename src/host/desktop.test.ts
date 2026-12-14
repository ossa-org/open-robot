import { beforeEach, expect, it, vi } from "vitest";
import { host } from "./desktop";

const system = vi.hoisted(() => ({
  invoke: vi.fn(async (..._given: unknown[]): Promise<unknown> => null),
  listen: vi.fn(),
  menu: vi.fn(),
  popup: vi.fn(),
  confirm: vi.fn(async (..._given: unknown[]) => true),
  open: vi.fn(async (): Promise<string | null> => null),
  save: vi.fn(async (): Promise<string | null> => null),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: system.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: system.listen }));
vi.mock("@tauri-apps/api/menu", () => ({ Menu: { new: system.menu } }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ ask: system.confirm, open: system.open, save: system.save }));

beforeEach(() => {
  Object.values(system).forEach((one) => one.mockClear());
  system.menu.mockResolvedValue({ popup: system.popup });
});

it("sends every request through the one door of the app", async () => {
  await host.ask("rename_robot", { robotId: "A1", name: "Kurz" });
  expect(system.invoke).toHaveBeenCalledWith("ask", { request: { command: "rename_robot", input: { robotId: "A1", name: "Kurz" } } });
  expect(await host.mayAdd()).toBe(true);
});

it("hears about a robot and about the menu until it is told to stop", async () => {
  const stop = vi.fn();
  system.listen.mockImplementation(async (_event: string, heard: (event: { payload: string }) => void) => {
    heard({ payload: "A1" });
    return stop;
  });
  const robots = vi.fn();
  const leave = host.onRobotChanged(robots);
  expect(robots).toHaveBeenCalledWith("A1");
  leave();
  await vi.waitFor(() => expect(stop).toHaveBeenCalledOnce());
  const items = vi.fn();
  host.menuBar?.onItem(items);
  expect(items).toHaveBeenCalledWith("A1");
});

it("opens a menu of the system", async () => {
  const action = vi.fn();
  host.popupMenu([{ text: "Forget…", action, isDanger: true }]);
  await vi.waitFor(() => expect(system.popup).toHaveBeenCalledOnce());
  expect(system.menu).toHaveBeenCalledWith({ items: [{ text: "Forget…", action }] });
});

it("asks before something that cannot be taken back", async () => {
  expect(await host.confirm({ title: "Forget?", text: "Gone.", action: "Forget" })).toBe(true);
  expect(system.confirm.mock.calls[0]).toEqual(["Gone.", expect.objectContaining({ title: "Forget?", okLabel: "Forget" })]);
});

it("saves only where a person pointed", async () => {
  const kind = { name: "Log", endings: ["jsonl"] };
  expect(await host.saveText("Log", kind, "x")).toBe(false);
  expect(system.invoke).not.toHaveBeenCalled();
  system.save.mockResolvedValueOnce("/here/Log.jsonl");
  expect(await host.saveText("Log", kind, "x")).toBe(true);
  expect(system.invoke).toHaveBeenCalledWith("export_text", { path: "/here/Log.jsonl", contents: "x" });
});

it("writes and reads a backup only with a file", async () => {
  await host.menuBar?.exportAll();
  expect(await host.menuBar?.importAll()).toBe(false);
  expect(system.invoke).not.toHaveBeenCalled();
  system.save.mockResolvedValueOnce("/here/a.openhome");
  system.open.mockResolvedValueOnce("/here/a.openhome");
  await host.menuBar?.exportAll();
  expect(await host.menuBar?.importAll()).toBe(true);
  expect(system.invoke.mock.calls.map(([name]) => name)).toEqual(["export_robots", "import_robots"]);
});
