import { afterEach, describe, expect, it, vi } from "vitest";
import { runLabel, statusText } from "./model";
import type { Dashboard, Run } from "./types";
import { locale, speak, speakLikeHome, t } from "./words";

const all = import.meta.glob<Record<string, string>>("./languages/*.json", { import: "default", eager: true });
const code = import.meta.glob<string>(["./**/*.{ts,tsx}", "!./**/*.test.ts"], { query: "?raw", import: "default", eager: true });
const rust = import.meta.glob<string>(["../crates/plugin/src/thing.rs", "../crates/app/src/summary.rs"], {
  query: "?raw",
  import: "default",
  eager: true,
});

const domain = import.meta.glob<string>(["../crates/domain/src/notice.rs", "../crates/domain/src/fault.rs"], {
  query: "?raw",
  import: "default",
  eager: true,
});

const find = (files: Record<string, string>, pattern: RegExp) =>
  Object.values(files).flatMap((text) => [...text.matchAll(pattern)].map(([, words]) => words));
const gaps = (words: string) => [...words.matchAll(/{{(\w+)}}/g)].map(([, name]) => name).sort();
const said = [
  ...find(code, /\bt\(\s*"([^"]+)"/g),
  ...find(code, /\bt\(\s*[\w.]+ \? "([^"]+)"/g),
  ...find(rust, /\.titled\("([^"]+)"\)/g),
  ...find(rust, /(?:shown|hidden|Spec::new|description)\("([A-Z][^"]+)"/g),
  ...find(rust, /\("[a-z]+", "([^"]+)"\)[,\]]/g),
  ...find(domain, /(?:=>|title:) "([A-Z][^"]+)"/g),
  ...find(rust, /RobotCommand::\w+ => "([^"]+)"/g),
];

afterEach(async () => {
  await speak("en");
  vi.unstubAllGlobals();
});

describe.each(Object.entries(all))("%s", (_, words) => {
  it("has what the interface and the plugin say", () => {
    expect(said.filter((one) => !(one in words))).toEqual([]);
  });

  it("says as much as the others, with the same names inside", () => {
    expect(Object.keys(words)).toEqual(Object.keys(all["./languages/pl.json"]));
    for (const [english, text] of Object.entries(words)) {
      expect([english, gaps(text)]).toEqual([english, gaps(english)]);
      expect(text.trim()).not.toBe("");
    }
  });
});

it("fills the names in and keeps words that nobody translated", async () => {
  await speak("pl");
  expect(t("Battery {{percent}}%", { percent: 40 })).toBe("Bateria 40%");
  expect(t("Error 999")).toBe("Error 999");
  expect(statusText({ link: "online", phase: "cleaning" } as Dashboard)).toBe("Sprząta");
  expect(runLabel({} as Run, true)).toBe("Teraz");
  expect(locale()).toBe("pl");
});

it("speaks English when a language is unknown", async () => {
  await speak("xx");
  expect(t("Cancel")).toBe("Cancel");
  expect(locale()).toBeUndefined();
});

it("starts again when the portal changes its language, and not when only the look changes", async () => {
  const reload = vi.fn();
  const page = Object.assign(new EventTarget(), { location: { reload } });
  vi.stubGlobal("window", page);
  await speakLikeHome({ language: "de" });
  expect(t("Cancel")).toBe("Abbrechen");
  page.dispatchEvent(new CustomEvent("open-home", { detail: { language: "de" } }));
  expect(reload).not.toHaveBeenCalled();
  page.dispatchEvent(new CustomEvent("open-home", { detail: { language: "pl" } }));
  expect(reload).toHaveBeenCalledOnce();
});
