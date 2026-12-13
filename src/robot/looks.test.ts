import { expect, test } from "vitest";
import { lookOf, modelName } from "./looks";

test.each([
  ["R675020", "r600", "Roomba 675"],
  ["R694020", "r694", "Roomba 694"],
  ["R890020", "r800", "Roomba 890"],
  ["R980040", "r900", "Roomba 980"],
  ["e515020", "e", "Roomba e5"],
  ["i355020", "i3", "Roomba i3"],
  ["i755840", "i7", "Roomba i7"],
  ["j755840", "j", "Roomba j7"],
  ["c755840", "j", "Roomba Combo j7"],
  ["s955840", "s9", "Roomba s9"],
  ["m611220", "m6", "Braava jet m6"],
])("%s is drawn as %s", (sku, look, name) => {
  expect(lookOf(sku).id).toBe(look);
  expect(modelName(sku)).toBe(name);
});

test("an unknown robot is still drawn and keeps its number", () => {
  expect(lookOf("z123").id).toBe("generic");
  expect(lookOf(null).id).toBe("generic");
  expect(modelName("z123")).toBe("z123");
  expect(modelName(null)).toBeNull();
});
