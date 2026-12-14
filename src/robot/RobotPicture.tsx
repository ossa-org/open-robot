import { useEffect, useEffectEvent, useRef, type PointerEvent } from "react";
import type { Mood, Motion } from "../model";
import { lookOf } from "./looks";
import { develop, FLOOR_ROOM, photograph } from "./studio";

const TURN_PER_PIXEL = 0.012;
const THREE_QUARTER = 2;
const SMALL = 64;
const FRAME_MS = 1000 / 60;
const CALM_FRAME_MS = 1000 / 30;
const SPEED = 0.55;
const SEARCH_PACE = 0.5;
const SEARCH_LIGHT = 0.6;
const SETTLE_MS = 900;
const LEVELS = [
  "drive",
  "strength",
  "swept",
  "scan",
  "charging",
  "asleep",
  "shown",
] as const;

const approach = (from: number, to: number, step: number) =>
  from < to ? Math.min(to, from + step) : Math.max(to, from - step);

/** Dark robots need more light around them to stand out from a dark window. */
export function isDark(element: Element): boolean {
  const scheme = getComputedStyle(element).colorScheme;
  return scheme === "dark" || (scheme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
}

type RobotPictureProps = {
  sku: string | null | undefined;
  mood: Mood;
  size: number;
  turnable?: boolean;
  motion?: Motion;
  loading?: boolean;
};

/**
 * A robot as it looks in the room. With `turnable` it can be turned by hand. With `motion` there is a floor, which slides by while the robot drives. The robot
 * does not report its speed, so the pace is made up. While `loading` only its outline is there.
 */
export function RobotPicture({
  sku,
  mood,
  size,
  turnable = false,
  motion,
  loading = false,
}: RobotPictureProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const turn = useRef(THREE_QUARTER);
  const paint = useRef<{ light: string; dark: boolean } | null>(null);
  const scene = useRef({
    travelled: 0,
    clock: 0,
    drive: 0,
    strength: 0,
    swept: 0,
    scan: 0,
    charging: 0,
    asleep: 0,
    shown: loading ? 0 : 1,
  });
  const side = motion ? size * FLOOR_ROOM : size;
  const look = lookOf(sku);

  const draw = useEffectEvent(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) {
      return;
    }
    const pixels = Math.round(side * (window.devicePixelRatio || 1));
    const small = size < SMALL;
    paint.current ??= {
      light: getComputedStyle(canvas).getPropertyValue("--light").trim(),
      dark: isDark(canvas),
    };
    const { light, dark } = paint.current;
    const picture = photograph(look, {
      pixels: small ? pixels * 2 : pixels,
      turn: turn.current,
      light,
      dark,
      ground: motion ? scene.current : null,
      loading: scene.current,
    });
    if (picture) {
      develop(context, picture, pixels, pixels);
    } else {
      canvas.width = pixels;
      canvas.height = pixels;
      context.fillStyle = light;
      context.beginPath();
      context.arc(pixels / 2, pixels / 2, pixels * 0.4, 0, Math.PI * 2);
      context.fill();
    }
  });

  useEffect(() => {
    paint.current = null;
    draw();
  }, [look, mood, size]);

  useEffect(() => {
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    const redraw = () => {
      paint.current = null;
      draw();
    };
    scheme.addEventListener("change", redraw);
    window.addEventListener("open-home", redraw);
    return () => {
      scheme.removeEventListener("change", redraw);
      window.removeEventListener("open-home", redraw);
    };
  }, []);

  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const drives = motion === "sweeping" || motion === "scanning" || motion === "driving";
    const goal = {
      drive: drives ? 1 : 0,
      strength: drives || motion === "charging" ? 1 : motion === "searching" ? SEARCH_LIGHT : 0,
      swept: motion === "sweeping" ? 1 : 0,
      scan: motion === "scanning" || motion === "searching" ? 1 : 0,
      charging: motion === "charging" ? 1 : 0,
      asleep: motion === "asleep" ? 1 : 0,
      shown: loading ? 0 : 1,
    };
    const frame = drives || loading ? FRAME_MS : CALM_FRAME_MS;
    let last = performance.now();
    let request = requestAnimationFrame(function step(now) {
      const state = scene.current;
      const moving = goal.strength > 0 || goal.asleep > 0 || loading;
      const settled = LEVELS.every((level) => state[level] === goal[level]);
      if (settled && (!moving || still.matches)) {
        return;
      }
      request = requestAnimationFrame(step);
      const passed = Math.min(now - last, 100);
      if (passed < frame - 2) {
        return;
      }
      last = now;
      for (const level of LEVELS) {
        const change = still.matches || (level === "shown" && loading) ? 1 : passed / SETTLE_MS;
        state[level] = approach(state[level], goal[level], change);
      }
      if (!still.matches) {
        state.clock += (passed / 1000) * (motion === "searching" ? SEARCH_PACE : 1);
        state.travelled += (passed / 1000) * SPEED * state.drive;
      }
      draw();
    });
    return () => cancelAnimationFrame(request);
  }, [motion, loading]);

  function onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      turn.current += event.movementX * TURN_PER_PIXEL;
      draw();
    }
  }

  return (
    <canvas
      ref={ref}
      className="robot-picture"
      data-mood={mood}
      data-loading={loading}
      data-turnable={turnable}
      style={{ width: side, height: side, margin: (size - side) / 2 }}
      aria-hidden="true"
      onPointerDown={
        turnable ? (event) => event.currentTarget.setPointerCapture(event.pointerId) : undefined
      }
      onPointerMove={turnable ? onPointerMove : undefined}
      onDoubleClick={
        turnable
          ? () => {
              turn.current = THREE_QUARTER;
              draw();
            }
          : undefined
      }
    />
  );
}
