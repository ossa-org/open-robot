import { describe, expect, it } from "vitest";
import { groupFields, history } from "./reported";

const field = (path: string, value = "1") => ({ path, value });

describe("groupFields", () => {
  const fields = [
    field("batPct", "100"),
    field("bbrun.hr"),
    field("bin.full", "false"),
    field("navSwVer", "01.12"),
    field("pmaps[0].abc"),
    field("somethingNew.deep", "Panasonic"),
  ];

  it("keeps every field, also one it has never heard of", () => {
    const groups = groupFields(fields, "");
    expect(groups.flatMap((group) => group.fields)).toHaveLength(fields.length);
    expect(groups.map((group) => group.name)).toEqual([
      "Battery",
      "Cleaning",
      "Map",
      "Counters",
      "Software",
      "Other",
    ]);
  });

  it("finds by subject, path and value, with every word", () => {
    const paths = (query: string) =>
      groupFields(fields, query).flatMap((group) => group.fields.map((found) => found.path));
    expect(paths("battery")).toEqual(["batPct"]);
    expect(paths("PANASONIC deep")).toEqual(["somethingNew.deep"]);
    expect(paths("panasonic hr")).toEqual([]);
  });
});

describe("history", () => {
  it("reads area in hundreds of square feet", () => {
    expect(history([field("bbrun.sqft", "250"), field("bbmssn.nMssn", "1234")])).toEqual([
      ["Cleanings", "1,234"],
      ["Floor cleaned", "2,323 m²"],
    ]);
  });

  it("leaves out what the robot does not count", () => {
    expect(history([field("bbrun.hr", "null"), field("bbmssn.nMssn", "")])).toEqual([]);
  });

  it("prefers the robot's charge count and falls back to the battery's", () => {
    const battery = field("batInfo.cCount", "123");
    expect(history([battery])).toEqual([["Battery charges", "123"]]);
    expect(history([battery, field("bbchg3.nLithChrg", "7")])).toEqual([["Battery charges", "7"]]);
  });
});
