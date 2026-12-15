import { floorBounds } from "../floorGeometry";
import { CELL_MM, countPasses } from "../passes";
import type { Run } from "../types";
import { locale } from "../words";

const SQUARE_METRE = 1e6;
const SMALLEST_M2 = 0.5;
const DAYS = 7;
/** The brushes reach past the path on every side. */
const EDGE_MM = 200;

export type Cleaning = { id: string; began: Date; area: number };
export type Day = { date: Date; area: number };

/** The floor the brushes went over, in square metres. Going over it again adds nothing. */
export function areaOf(run: Run): number {
  if (run.segments.every((segment) => segment.length === 0)) {
    return 0;
  }
  const { minX, minY, maxX, maxY } = floorBounds([run], null);
  const around = { minX: minX - EDGE_MM, minY: minY - EDGE_MM, maxX: maxX + EDGE_MM, maxY: maxY + EDGE_MM };
  const { counts } = countPasses([run], around);
  return (counts.reduce((sum, count) => sum + (count > 0 ? 1 : 0), 0) * CELL_MM ** 2) / SQUARE_METRE;
}

const pointsOf = ({ segments }: Run) => segments.reduce((sum, segment) => sum + segment.length, 0);

/**
 * The cleanings that are over, the newest first. A start that led nowhere is none. A robot keeps its
 * last drive until the next one, so `last` is over once `isDriving` is false, and may know more than
 * what was kept of it.
 */
export function cleaningsOf(runs: Run[], last: Run | null, isDriving: boolean): Cleaning[] {
  const kept = runs.find(({ id }) => id === last?.id);
  const fullest = last && kept && pointsOf(kept) > pointsOf(last) ? kept : last;
  return [...runs.filter(({ id }) => id !== last?.id), ...(fullest && !isDriving ? [fullest] : [])]
    .filter(({ kind }) => kind === "clean")
    .map((run) => ({ id: run.id, began: new Date(run.startedAt * 1000), area: areaOf(run) }))
    .filter(({ area }) => area >= SMALLEST_M2)
    .sort((one, other) => other.began.getTime() - one.began.getTime());
}

const dayBefore = (today: Date, days: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - days);

/** The last seven days up to today, with what was cleaned on each. */
export function weekOf(cleanings: Cleaning[], today = new Date()): { days: Day[]; area: number; times: number } {
  const days = Array.from({ length: DAYS }, (_, index) => ({ date: dayBefore(today, DAYS - 1 - index), area: 0 }));
  const within = cleanings.filter(({ began }) => began >= days[0].date && began <= today);
  for (const { began, area } of within) {
    const day = days.find(({ date }) => date.toDateString() === began.toDateString());
    if (day) {
      day.area += area;
    }
  }
  return { days, area: within.reduce((sum, { area }) => sum + area, 0), times: within.length };
}

export const squareMetres = (area: number) => `${Math.round(area).toLocaleString(locale())} m²`;

/** When something began, the way people say it: "Yesterday 18:20". */
export function whenText(began: Date, today = new Date()): string {
  const time = began.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
  const days = [0, 1].find((ago) => dayBefore(today, ago).toDateString() === began.toDateString());
  if (days === undefined) {
    return `${began.toLocaleDateString(locale(), { day: "numeric", month: "short" })} ${time}`;
  }
  const day = new Intl.RelativeTimeFormat(locale(), { numeric: "auto" }).format(-days, "day");
  return `${day.charAt(0).toLocaleUpperCase(locale())}${day.slice(1)} ${time}`;
}

export const weekText = () =>
  new Intl.NumberFormat(locale(), { style: "unit", unit: "day", unitDisplay: "long" }).format(DAYS);
