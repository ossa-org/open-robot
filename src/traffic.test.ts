import { describe, expect, it } from "vitest";
import { filterRows, pretty, toJsonLines, toLines, toRow } from "./traffic";
import type { Message } from "./types";

let seq = 0;
const row = (source: Message["source"], topic: string, body: unknown) =>
  toRow({
    seq: ++seq,
    at: 1_797_170_000_123,
    source,
    topic,
    payload: typeof body === "string" ? body : JSON.stringify(body),
  });

const rows = [
  row("sent", "cmd", { command: "start", time: 1, regions: [{ region_id: "5" }] }),
  row("session", "accepted", { command: "start", ms: 380 }),
  row("received", "$aws/things/X/shadow/update", {
    state: { reported: { batPct: 99, signal: { rssi: -54 }, pmaps: [] } },
  }),
  row("sent", "req", { reqId: "1" }),
  row("received", "data", { data: [{ coords: [{ type: "current", xyt: [1.2, -0.5, 0] }] }] }),
  row("received", "data", { data: [{ coords: [{ type: "unknown" }] }] }),
  row("sent", "delta", { state: { langs2: { sLang: "pl-PL_1" } } }),
  row("received", "odd", "not json"),
];

describe("log rows", () => {
  it("say what a message means", () => {
    expect(rows.map((item) => `${item.name}: ${item.summary}`)).toEqual([
      "Command: start room 5",
      "Accepted: start in 380 ms",
      "State: batPct 99, signal.rssi -54, pmaps []",
      "Position: Where are you?",
      "Position: x 1.20 m, y -0.50 m",
      "Position: Doesn’t know",
      "Setting: langs2.sLang pl-PL_1",
      "odd: not json",
    ]);
  });

  it("are filtered by kind and by every word", () => {
    expect(filterRows(rows, "Commands", "")).toHaveLength(3);
    expect(filterRows(rows, "All", "rssi STATE")).toHaveLength(1);
    expect(filterRows(rows, "Position", "cmd")).toHaveLength(0);
  });

  it("leave as lines for people and as JSON for tools", () => {
    expect(toLines(rows.slice(3, 4))).toMatch(/^\d\d:\d\d:\d\d\.123 -> req \{"reqId":"1"\}$/);
    const lines = toJsonLines(rows).trimEnd().split("\n");
    expect(lines).toHaveLength(rows.length);
    expect(JSON.parse(lines[0]).payload.command).toBe("start");
    expect(JSON.parse(lines[7]).payload).toBe("not json");
  });

  it("show a broken message as it came", () => {
    expect(pretty("{oops")).toBe("{oops");
    expect(pretty('{"a":1}')).toBe('{\n  "a": 1\n}');
  });
});
