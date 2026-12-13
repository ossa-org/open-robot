import type { Message } from "./types";

export const KINDS = ["All", "Commands", "State", "Position", "Session"] as const;
export type Kind = (typeof KINDS)[number];

const MAX_PARTS = 12;

/** A message with everything the table shows, worked out once. */
export type Row = Message & {
  kind: Exclude<Kind, "All">;
  name: string;
  time: string;
  summary: string;
  text: string;
};

export function toRow(message: Message): Row {
  const body = parse(message.payload);
  const { kind, name } = identify(message);
  const summary = summarise(message, body);
  return {
    ...message,
    kind,
    name,
    time: clock(message.at),
    summary,
    text: `${name} ${message.topic} ${summary} ${message.payload}`.toLowerCase(),
  };
}

export function filterRows(rows: Row[], kind: Kind, query: string): Row[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter(
    (row) =>
      (kind === "All" || row.kind === kind) && words.every((word) => row.text.includes(word)),
  );
}

/** One readable line for each message, for pasting. */
export function toLines(rows: Row[]): string {
  const marks = { sent: "->", received: "<-", session: "--" };
  return rows
    .map((row) => `${row.time} ${marks[row.source]} ${row.topic} ${row.payload}`)
    .join("\n");
}

/** One JSON object for each message, for tools. */
export function toJsonLines(rows: Row[]): string {
  return rows
    .map((row) =>
      JSON.stringify({
        time: new Date(row.at).toISOString(),
        source: row.source,
        topic: row.topic,
        payload: parse(row.payload) ?? row.payload,
      }),
    )
    .join("\n")
    .concat("\n");
}

export function pretty(payload: string): string {
  const body = parse(payload);
  return body === null ? payload : JSON.stringify(body, null, 2);
}

function identify({ source, topic }: Message): Pick<Row, "kind" | "name"> {
  if (source === "session") {
    const answers = ["accepted", "ignored", "refused"];
    const name = topic.charAt(0).toUpperCase() + topic.slice(1);
    return { kind: answers.includes(topic) ? "Commands" : "Session", name };
  }
  if (topic === "cmd") {
    return { kind: "Commands", name: "Command" };
  }
  if (topic === "delta") {
    return { kind: "Commands", name: "Setting" };
  }
  if (topic === "req" || topic === "data") {
    return { kind: "Position", name: "Position" };
  }
  return { kind: "State", name: topic.includes("/shadow/") ? "State" : topic };
}

function summarise({ source, topic, payload }: Message, body: unknown): string {
  if (body === null || typeof body !== "object") {
    return payload;
  }
  const at = (...keys: (string | number)[]) =>
    keys.reduce<unknown>(
      (value, key) => (value as Record<string | number, unknown> | null | undefined)?.[key],
      body,
    );
  if (source === "session") {
    const text = at("message") ?? at("command") ?? at("address") ?? "";
    const took = at("ms");
    return took === undefined ? String(text) : `${text} in ${took} ms`;
  }
  if (topic === "req") {
    return "Where are you?";
  }
  if (topic === "data") {
    const coords = at("data", 0, "coords");
    const first = Array.isArray(coords) ? coords[0] : null;
    const place = typeof first === "number" ? coords : at("data", 0, "coords", 0, "xyt");
    return Array.isArray(place)
      ? `x ${metres(place[0])}, y ${metres(place[1])}`
      : "Doesn’t know";
  }
  if (topic === "cmd") {
    const region = at("regions", 0, "region_id");
    return region === undefined ? String(at("command")) : `${at("command")} room ${region}`;
  }
  return leaves(at("state", "reported") ?? at("state") ?? body).join(", ");
}

function leaves(value: unknown, path = "", found: string[] = []): string[] {
  if (found.length >= MAX_PARTS) {
    return found;
  }
  if (value !== null && typeof value === "object" && Object.keys(value).length > 0) {
    for (const [key, child] of Object.entries(value)) {
      leaves(child, path ? `${path}.${key}` : key, found);
    }
  } else {
    found.push(`${path} ${typeof value === "string" ? value : JSON.stringify(value)}`);
  }
  return found;
}

const metres = (value: unknown) => `${Number(value).toFixed(2)} m`;

function parse(payload: string): unknown {
  try {
    return JSON.parse(payload);
  } catch {
    return null;
  }
}

function clock(at: number): string {
  const date = new Date(at);
  const pad = (value: number, length = 2) => String(value).padStart(length, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}
