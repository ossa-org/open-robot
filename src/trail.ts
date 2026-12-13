import { glide } from "./floorGeometry";
import type { Pose } from "./types";

/** Where the robot said it was, and when that reached the app. Oldest first. */
export type Trail = { at: number; pose: Pose }[];

/** The robot is drawn this far in the past, so the next report is there before it is needed. */
export const BEHIND_MS = 1300;

const REPORT_MS = 1000;
const KEPT = 24;

/** Adds a report. The same place again adds nothing, and after a rest the robot sets off gently. */
export function report(trail: Trail, pose: Pose | null, now: number): Trail {
  if (!pose) {
    return trail.length === 0 ? trail : [];
  }
  const last = trail.at(-1);
  if (!last) {
    return [{ at: now - BEHIND_MS, pose }];
  }
  if (last.pose.x === pose.x && last.pose.y === pose.y && last.pose.heading === pose.heading) {
    return trail;
  }
  const rested = now - last.at > REPORT_MS * 2 ? [{ at: now - REPORT_MS, pose: last.pose }] : [];
  return [...trail, ...rested, { at: now, pose }].slice(-KEPT);
}

/** The pose at a moment, between the reports around it. After the last report the robot waits. */
export function poseAt(trail: Trail, time: number): Pose | null {
  const next = trail.findIndex(({ at }) => at > time);
  if (next < 0) {
    return trail.at(-1)?.pose ?? null;
  }
  if (next === 0) {
    return trail[0].pose;
  }
  const [from, to] = [trail[next - 1], trail[next]];
  return glide(from.pose, to.pose, (time - from.at) / (to.at - from.at));
}

/** The first points of `lane`, as far as the robot had come at that moment. */
export function drivenBy(lane: number[][], trail: Trail, time: number): number[][] {
  const ahead = lane.findIndex(([x, y]) => {
    const heard = trail.find(({ pose }) => pose.x === x && pose.y === y);
    return heard !== undefined && heard.at > time;
  });
  return ahead < 0 ? lane : lane.slice(0, ahead);
}
