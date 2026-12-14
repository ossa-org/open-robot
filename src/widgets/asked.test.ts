import { expect, it } from "vitest";
import { widgetAsked } from "./asked";

it("is told by the address, with what a person chose", () => {
  const config = encodeURIComponent(JSON.stringify({ look: "plan" }));
  expect(widgetAsked(`?robot=A1&widget=map&config=${config}&size=small`)).toEqual({
    name: "map",
    robotId: "A1",
    config: { look: "plan" },
    size: "small",
  });
});

it("is not asked for by the whole interface", () => {
  for (const search of ["?robot=A1", "?widget=map", "?robot=A1&widget=clock"]) {
    expect(widgetAsked(search)).toBeNull();
  }
});

it("falls back when its settings or its size cannot be read", () => {
  for (const config of ["{", "null", "7"]) {
    expect(widgetAsked(`?robot=A1&widget=map&size=huge&config=${config}`)).toMatchObject({ config: {}, size: "wide" });
  }
});
