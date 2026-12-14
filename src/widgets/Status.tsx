import { statusText, tone } from "../model";
import type { Dashboard } from "../types";

/** The name of the room that was asked for. A robot does not say by itself in which room it is. */
export function roomNow(dashboard: Dashboard): string | null {
  const { run, rooms, phase } = dashboard;
  const isThere = phase === "cleaning" && run?.room;
  return isThere ? (rooms.find(({ id }) => Number(id) === run.room)?.name ?? null) : null;
}

type StatusProps = { dashboard: Dashboard; problem?: string | null; more?: (string | null)[] };

/** What the robot does, or why it did not do what it was asked. */
export function Status({ dashboard, problem = null, more = [] }: StatusProps) {
  if (problem) {
    return (
      <small className="status" data-tone="warning" role="status">
        {problem}
      </small>
    );
  }
  const room = roomNow(dashboard);
  const status = room ? `${statusText(dashboard)}: ${room}` : statusText(dashboard);
  return (
    <small className="status" data-tone={tone(dashboard)}>
      {[status, ...more].filter(Boolean).join(", ")}
    </small>
  );
}

/** The battery, unless the robot is away and the number is old. */
export const batteryText = ({ link, batteryPercent }: Dashboard): string | null =>
  link === "online" && batteryPercent !== null ? `${batteryPercent}%` : null;
