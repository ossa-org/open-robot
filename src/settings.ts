import type { Setting } from "./types";
import { t } from "./words";

const NAMES: Record<string, string> = {
  language: "Voice",
  volume: "Volume",
  passes: "Passes",
  suction: "Suction",
  wetness: "Wetness",
  edges: "Clean along walls",
  finishFullBin: "Finish with a full bin",
  childLock: "Lock the buttons",
  ecoCharge: "Save power on the base",
};

const VALUES: Record<string, string> = {
  auto: "Automatic",
  one: "One",
  two: "Two",
  quiet: "Quiet",
  strong: "Strong",
  low: "Low",
  medium: "Medium",
  high: "High",
};

export function settingName(id: string): string {
  return t(NAMES[id] ?? id);
}

export function isSwitch(setting: Setting): boolean {
  return setting.choices.length === 2 && setting.choices.every((choice) => ["on", "off"].includes(choice));
}

/**
 * The name of a voice such as `pl-PL_2`, in its own language. Robots have two for most
 * languages and do not say how they differ.
 */
export function voiceName(code: string): string {
  const [locale, number] = code.split("_");
  const tag = locale.replace("-XL", "-419");
  try {
    const name = new Intl.DisplayNames([tag], { type: "language" }).of(tag) ?? tag;
    const title = name.charAt(0).toLocaleUpperCase(tag) + name.slice(1);
    return number ? `${title} ${number}` : title;
  } catch {
    return code;
  }
}

export function choiceName(setting: Setting, choice: string): string {
  if (setting.id === "language") {
    return voiceName(choice);
  }
  if (setting.id === "volume") {
    return choice === "0" ? t("Off") : `${choice}%`;
  }
  return t(VALUES[choice] ?? choice);
}
