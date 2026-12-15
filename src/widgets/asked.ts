export type WidgetSize = "mini" | "small" | "wide" | "large";
const NAMES = ["robot", "cleanings", "rooms", "map"] as const;
const SIZES: WidgetSize[] = ["mini", "small", "wide", "large"];

/** What Open Home wants to see. `config` is what a person chose for the widget, and can be anything. */
export type Asked = {
  name: (typeof NAMES)[number];
  robotId: string;
  size: WidgetSize;
  config: Record<string, unknown>;
};

function read(config: string | null): Record<string, unknown> {
  try {
    const chosen: unknown = JSON.parse(config ?? "{}");
    return chosen && typeof chosen === "object" ? (chosen as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Reads what Open Home asks for in the address, or nothing when it wants the whole interface. */
export function widgetAsked(search: string): Asked | null {
  const asked = new URLSearchParams(search);
  const robotId = asked.get("robot");
  const name = NAMES.find((one) => one === asked.get("widget"));
  if (!name || !robotId) {
    return null;
  }
  const size = SIZES.find((one) => one === asked.get("size")) ?? "wide";
  return { name, robotId, size, config: read(asked.get("config")) };
}
