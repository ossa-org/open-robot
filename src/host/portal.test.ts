import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { host } from "./portal";

const answers = vi.fn<typeof fetch>();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const press = (on: Element, key: string) => on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

beforeEach(() => vi.stubGlobal("fetch", answers));

afterEach(() => {
  answers.mockReset();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("asking the plugin", () => {
  it("sends the command and hands back the answer", async () => {
    answers.mockResolvedValue(json(200, [{ id: "A1" }]));
    expect(await host.ask("pair_robot", { robotId: "A1" })).toEqual([{ id: "A1" }]);
    const [address, request] = answers.mock.calls[0];
    expect(address).toBe("api/ask");
    expect(JSON.parse(String(request?.body))).toEqual({ command: "pair_robot", input: { robotId: "A1" } });
  });

  it("keeps the code of a failure, so a refusal can be told apart", async () => {
    answers.mockResolvedValue(json(422, { code: "password-refused", message: "the robot refused" }));
    await expect(host.ask("pair_robot")).rejects.toEqual({ code: "password-refused", message: "the robot refused" });
  });

  it("says when the portal is away", async () => {
    answers.mockRejectedValue(new TypeError("failed to fetch"));
    await expect(host.ask("list_robots")).rejects.toMatchObject({ code: "away" });
  });

  it.each([
    [401, "Open this page again to go on"],
    [502, "Something went wrong"],
  ])("finds words for an answer %i without any", async (status, message) => {
    answers.mockResolvedValue(new Response("<html>", { status }));
    await expect(host.ask("list_robots")).rejects.toEqual({ code: "other", message });
  });
});

describe("adding robots", () => {
  it.each([
    [json(200, { adds: true }), true],
    [json(200, { adds: false }), false],
    [json(403, {}), false],
  ])("is allowed only when the portal says so (%#)", async (answer, expected) => {
    answers.mockResolvedValue(answer);
    expect(await host.mayAdd()).toBe(expected);
  });
});

describe("the menu", () => {
  const items = () => [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];

  it("runs what was chosen and marks what removes", () => {
    const forget = vi.fn();
    host.popupMenu([
      { text: "Rename", action: vi.fn() },
      { text: "Forget", action: forget, isDanger: true },
    ]);
    expect(items().map((item) => item.classList.contains("danger"))).toEqual([false, true]);
    items()[1].click();
    expect(forget).toHaveBeenCalledOnce();
  });

  it("goes round with the arrow keys", () => {
    host.popupMenu(["One", "Two"].map((text) => ({ text, action: vi.fn() })));
    expect(document.activeElement).toBe(items()[0]);
    press(items()[0], "ArrowUp");
    expect(document.activeElement).toBe(items()[1]);
    press(items()[1], "ArrowDown");
    expect(document.activeElement).toBe(items()[0]);
  });

  it("opens where the pointer was, but never over the edge", () => {
    window.dispatchEvent(new MouseEvent("pointerdown", { clientX: 120, clientY: 1 }));
    host.popupMenu([{ text: "One", action: vi.fn() }]);
    const { left, top } = document.querySelector<HTMLElement>(".menu")!.style;
    expect([left, top]).toEqual(["120px", "8px"]);
  });

  it("does not open without choices", () => {
    host.popupMenu([]);
    expect(document.querySelector(".menu")).toBeNull();
  });
});

describe("a question", () => {
  const ask = (isDanger = false) => host.confirm({ title: "Forget Dusty?", text: "It has to be paired again.", action: "Forget", isDanger });

  it.each([
    ["yes", true],
    ["", false],
  ])("is answered by the button %j", async (value, expected) => {
    const answer = ask();
    document.querySelector("dialog")?.close(value);
    expect(await answer).toBe(expected);
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("shows in red what removes something", () => {
    void ask(true);
    expect(document.querySelector(".push-danger")?.textContent).toBe("Forget");
  });
});

it("hears of changes, and of any robot after the line was down", () => {
  const listeners = new Map<string, (event: { data?: string }) => void>();
  const close = vi.fn();
  vi.stubGlobal(
    "EventSource",
    class {
      addEventListener = (name: string, listener: (event: { data?: string }) => void) => listeners.set(name, listener);
      close = close;
    },
  );
  const heard = vi.fn();
  const stop = host.onRobotChanged(heard);
  listeners.get("message")?.({ data: "A1" });
  listeners.get("open")?.({});
  expect(heard.mock.calls).toEqual([["A1"], [null]]);
  stop();
  expect(close).toHaveBeenCalledOnce();
});

it("saves a file under its name and ending, and lets go of it later", async () => {
  vi.useFakeTimers();
  const letGo = vi.spyOn(URL, "revokeObjectURL");
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  expect(await host.saveText("Dusty", { name: "Map", endings: ["svg"] }, "<svg/>")).toBe(true);
  expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe("Dusty.svg");
  vi.runAllTimers();
  expect(letGo).toHaveBeenCalledOnce();
  vi.useRealTimers();
});

it("asks the portal for the whole page of the robot", () => {
  const post = vi.spyOn(window.parent, "postMessage").mockImplementation(() => undefined);
  host.openRobot?.();
  expect(post).toHaveBeenCalledWith({ openHome: 1, open: true }, "*");
  post.mockRestore();
});
