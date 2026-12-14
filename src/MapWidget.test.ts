import { describe, expect, it } from "vitest";
import { widgetAsked } from "./MapWidget";

describe("a widget that Open Home asks for", () => {
  it("is told by the address, with what a person chose", () => {
    const config = encodeURIComponent(JSON.stringify({ look: "plan" }));
    expect(widgetAsked(`?robot=A1&widget=map&config=${config}&size=small`)).toEqual({
      robotId: "A1",
      config: { look: "plan" },
      isSmall: true,
    });
  });

  it("is not asked for by the whole interface", () => {
    expect(widgetAsked("?robot=A1")).toBeNull();
    expect(widgetAsked("?widget=map")).toBeNull();
  });

  it("falls back when its settings cannot be read", () => {
    expect(widgetAsked("?robot=A1&widget=map&config={")?.config).toEqual({});
  });
});
