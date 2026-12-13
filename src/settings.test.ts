import { describe, expect, it } from "vitest";
import { choiceName, isSwitch, settingName, voiceName } from "./settings";

describe("settings", () => {
  it("names a voice in its own language", () => {
    expect(voiceName("pl-PL_1")).toBe("Polski (Polska) 1");
    expect(voiceName("es-XL_2")).toMatch(/2$/);
    expect(voiceName("not a voice")).toBe("not a voice");
  });

  it("tells a switch from a list", () => {
    expect(isSwitch({ id: "edges", value: "on", choices: ["on", "off"] })).toBe(true);
    expect(isSwitch({ id: "passes", value: "one", choices: ["auto", "one", "two"] })).toBe(false);
  });

  it("falls back to what the robot said", () => {
    expect(settingName("something")).toBe("something");
    expect(choiceName({ id: "volume", value: "40", choices: ["40"] }, "40")).toBe("40%");
  });
});
