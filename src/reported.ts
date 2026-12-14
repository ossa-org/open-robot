import type { ReportedField } from "./types";
import { locale, t } from "./words";

export type FieldGroup = { name: string; fields: ReportedField[] };

const OTHER = "Other";
const GROUPS: [string, RegExp][] = [
  ["Battery", /^(bat|bbchg|charg|chrg)/i],
  ["Cleaning", /^(cleanMission|cleanSchedule|lastCommand|carpet|vacHigh|binPause|noAutoPasses|twoPass|openOnly|pad|rankOverlap|mop|bin$|dock|detectedPad|tank|sched|evac|mission)/],
  ["Map", /^(pmap|map|pose)/],
  ["Counters", /^(bb|runtimeStats|mssnNavStats)/],
  ["Network", /^(wifistat|wlcfg|wlan|netinfo|signal|mac$|wifiAnt|tls|connected|cloud|svcEndpoints)/],
  ["Software", /^(sku|soft|sw|.*Ver$|hwPartsRev|subMod|deployment|ota|feature|cap$|lastSw)/],
  ["Settings", /^(name|audio|lang|timezone|country|utctime|local|eco)/],
];

/** Sorts what a robot reported by subject. A field no subject claims goes to Other, never away. */
export function groupFields(fields: ReportedField[], query: string): FieldGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const groups = new Map<string, ReportedField[]>(
    [...GROUPS.map(([name]) => name), OTHER].map((name) => [name, []]),
  );
  for (const field of fields) {
    const top = field.path.split(/[.[]/)[0];
    const name = GROUPS.find(([, pattern]) => pattern.test(top))?.[0] ?? OTHER;
    const text = `${name} ${field.path} ${field.value}`.toLowerCase();
    if (words.every((word) => text.includes(word))) {
      groups.get(name)?.push(field);
    }
  }
  return [...groups]
    .map(([name, found]) => ({ name, fields: found }))
    .filter((group) => group.fields.length > 0);
}

/** The lifetime counters a person can read. A robot that does not count something gets no row. */
export function history(fields: ReportedField[]): [string, string][] {
  const values = new Map(fields.map((field) => [field.path, field.value]));
  const count = (...paths: string[]) => {
    for (const path of paths) {
      const value = values.get(path);
      if (value && Number.isFinite(Number(value))) {
        return Number(value);
      }
    }
    return null;
  };
  const area = count("bbrun.sqft", "runtimeStats.sqft");
  const rows: [string, number | null, string?][] = [
    ["Cleanings", count("bbmssn.nMssn")],
    ["Finished", count("bbmssn.nMssnOk")],
    ["Cancelled", count("bbmssn.nMssnC")],
    ["Failed", count("bbmssn.nMssnF")],
    ["Time cleaning", count("bbrun.hr", "runtimeStats.hr"), " h"],
    ["Floor cleaned", area === null ? null : Math.round(area * 100 * 0.09290304), " m²"],
    ["Times stuck", count("bbrun.nStuck")],
    ["Battery charges", count("bbchg3.nLithChrg", "bbchg3.nNimhChrg", "batInfo.cCount")],
  ];
  return rows.flatMap(([name, value, unit = ""]) =>
    value === null ? [] : [[t(name), `${value.toLocaleString(locale() ?? "en")}${unit}`] as [string, string]],
  );
}
