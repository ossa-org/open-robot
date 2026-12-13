import { BrickWall, ChevronLeft, ChevronRight, Flame, LocateFixed, Scan } from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";
import {
  boxOf,
  dockHeading,
  extentOf,
  floorBounds,
  floorUnder,
  glide,
  pixelsPerUnit,
  standCamera,
  toScene,
  wholeFloor,
  zoomAt,
  type Eye,
} from "./floorGeometry";
import { runLabel, type Mood, type Motion } from "./model";
import { popupMenu } from "./native";
import { estimateHome, wallDirection } from "./outline";
import { buildFloor, disposeFloor, type Floor } from "./robot/floor";
import type { Look } from "./robot/looks";
import { isDark } from "./robot/RobotPicture";
import { photographFloor } from "./robot/studio";
import type { Pose, Run } from "./types";

const INSET = { top: 72, bottom: 112, side: 40 };
const REST_TILT = 0.95;
const FLATTEST = 0.3;
const STEEPEST = 1.55;
const TURN_PER_PIXEL = 0.006;
const ZOOM_PER_PIXEL = 0.003;
const PINCH_PER_PIXEL = 0.01;
const CLOSEST = 14;
const FARTHEST_SHARE = 1.6;
const FOLLOW_DISTANCE = 48;
const KEY_STEP = 60;
const SMALLEST_ROBOT = 20;
const REPORT_MS = 1000;
const FRAME_MS = 1000 / 30;
const EASE_MS = 130;
const WHEEL_STEP = 30;
const WHEEL_PAUSE_MS = 200;

type FloorMapProps = {
  past: Run[];
  current: Run[];
  pose: Pose | null;
  docked: boolean;
  mood: Mood;
  motion: Motion;
  look: Look;
  empties: boolean;
};

/** What the camera is bound to. A `free` camera stays where the person put it. */
type Hold = "floor" | "robot" | "free";

/**
 * The floor in 3D. Dragging turns it. The right button, Shift or two fingers move it, a pinch
 * or the wheel comes closer, and a double-click flies to a place.
 */
export function FloorMap({ past, current, pose, docked, mood, motion, look, empties }: FloorMapProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const floor = useRef<{ key: string; built: Floor } | null>(null);
  const [hold, setHold] = useState<Hold>("floor");
  const [walls, setWalls] = useState(true);
  const [heated, setHeated] = useState(true);
  const runs = useMemo(() => [...past, ...current], [past, current]);
  const bounds = useMemo(() => floorBounds(runs, pose), [runs, pose]);
  const square = useMemo(() => wallDirection(runs), [runs]);
  const dock = useMemo(() => dockHeading(runs, bounds, square), [runs, bounds, square]);
  const home = useMemo(() => estimateHome(runs, dock), [runs, dock]);
  const { outlines } = home;
  const extent = useMemo(
    () => extentOf([...boxOf(outlines.length > 0 ? { minX: 0, minY: 0, maxX: 0, maxY: 0 } : bounds), ...outlines.flat()], square),
    [outlines, bounds, square],
  );
  const history = useMemo(
    () => [...[...past].sort((a, b) => a.startedAt - b.startedAt), ...current],
    [past, current],
  );
  const [picked, setPicked] = useState<string | null>(null);
  const found = history.findIndex((run) => run.id === picked);
  const at = found < 0 ? history.length - 1 : found;
  const chosen = history.at(at);
  const counted = useMemo(() => (chosen ? [chosen] : []), [chosen]);
  const isNow = chosen !== undefined && current.includes(chosen);
  const driving = isNow && ["sweeping", "scanning", "driving"].includes(motion);
  const onBase = useMemo(() => ({ x: 0, y: 0, heading: dock + Math.PI }), [dock]);
  const standing = pose ?? (docked ? onBase : null);

  const shown = useRef(standing);
  const step = useRef({ from: standing, start: -Infinity });
  const leaning = useRef({ turn: 0, tilt: REST_TILT });
  const seen = useRef<Eye | null>(null);
  const goal = useRef<Eye | null>(null);
  const holding = useRef<Hold>("floor");
  const grabbed = useRef<[number, number] | null>(null);
  const request = useRef(0);
  const last = useRef(0);

  function sizeOf(canvas: HTMLCanvasElement) {
    return { width: canvas.clientWidth, height: canvas.clientHeight };
  }

  const draw = useEffectEvent(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    const eye = seen.current;
    if (!canvas || !context || !eye || canvas.clientWidth === 0 || canvas.clientHeight === 0) {
      return;
    }
    const size = sizeOf(canvas);
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(size.width * ratio);
    const height = Math.round(size.height * ratio);
    const perUnit = pixelsPerUnit(size, eye.distance);
    const scale = Math.max(1, SMALLEST_ROBOT / 2 / perUnit);
    const style = getComputedStyle(canvas);
    const dark = isDark(canvas);
    const picture = photographFloor(look, {
      floor: currentFloor(),
      floorLight: {
        dark,
        heat: [1, 2, 3, 4].map((count) => style.getPropertyValue(`--heat-${count}`).trim()),
        heated,
        robot: shown.current,
      },
      dock: { kind: empties ? "tower" : "low", turn: dock + Math.PI / 2, scale },
      camera: standCamera(size, INSET, eye),
      width,
      height,
      robot: shown.current ? stand(shown.current, scale) : null,
      light: style.getPropertyValue("--light").trim(),
      dark,
    });
    canvas.width = width;
    canvas.height = height;
    if (picture) {
      context.drawImage(picture, 0, 0);
    }
  });

  /** The floor is painted again only when a run changed, not on every turn. */
  function currentFloor() {
    const points = runs.map(
      (run) => `${run.id}:${run.segments.reduce((sum, segment) => sum + segment.length, 0)}`,
    );
    const live = driving && pose !== null;
    const key = [live, driving, walls, chosen?.id, ...Object.values(bounds), ...points].join();
    if (floor.current?.key !== key) {
      if (floor.current) {
        disposeFloor(floor.current.built);
      }
      floor.current = {
        key,
        built: buildFloor({
          counted,
          home,
          bounds,
          walls,
          driving,
          live,
        }),
      };
    }
    return floor.current.built;
  }

  /** Moves everything towards where it belongs, and tells whether it is still on its way. */
  const advance = useEffectEvent((now: number, passed: number): boolean => {
    const canvas = ref.current;
    if (!canvas || canvas.clientWidth === 0 || canvas.clientHeight === 0) {
      return false;
    }
    const still = isStill();
    const { from, start } = step.current;
    const share = still ? 1 : Math.min(Math.max(now - start, 0) / REPORT_MS, 1);
    shown.current = standing && from ? glide(from, standing, share) : standing;

    if (holding.current === "floor" || !goal.current) {
      const { turn, tilt } = leaning.current;
      goal.current = wholeFloor(extent, sizeOf(canvas), INSET, { turn: square + turn, tilt });
    } else if (holding.current === "robot" && shown.current) {
      const [x, z] = toScene(shown.current.x, shown.current.y);
      goal.current = { ...goal.current, x, z };
    }
    const ease = still || !seen.current ? 1 : 1 - Math.exp(-passed / EASE_MS);
    seen.current = approach(seen.current ?? goal.current, goal.current, ease);
    return share < 1 || seen.current !== goal.current;
  });

  const tick = useEffectEvent((now: number) => {
    request.current = 0;
    const passed = now - last.current;
    if (passed < FRAME_MS - 2 && seen.current === goal.current) {
      request.current = requestAnimationFrame(tick);
      return;
    }
    last.current = now;
    const moving = advance(now, Math.min(passed, 100));
    draw();
    if (moving && !request.current) {
      request.current = requestAnimationFrame(tick);
    }
  });

  function wake() {
    request.current ||= requestAnimationFrame(tick);
  }

  useEffect(() => {
    step.current = { from: shown.current, start: performance.now() };
    wake();
  }, [runs, standing?.x, standing?.y, standing?.heading, motion, mood, look, empties, outlines, walls, heated, chosen]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) {
      return;
    }
    const observer = new ResizeObserver(wake);
    observer.observe(canvas);
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    scheme.addEventListener("change", wake);
    return () => {
      observer.disconnect();
      scheme.removeEventListener("change", wake);
      cancelAnimationFrame(request.current);
      request.current = 0;
      if (floor.current) {
        disposeFloor(floor.current.built);
        floor.current = null;
      }
    };
  }, []);

  /** The newest run stays chosen when a newer one begins. */
  function pick(run: Run | undefined) {
    setPicked(run && run !== history.at(-1) ? run.id : null);
  }

  function bind(next: Hold) {
    holding.current = next;
    setHold(next);
    if (next === "robot" && goal.current) {
      goal.current = { ...goal.current, distance: Math.min(goal.current.distance, FOLLOW_DISTANCE) };
    }
    if (next === "floor") {
      leaning.current = { turn: 0, tilt: REST_TILT };
    }
    wake();
  }

  /** The camera goes exactly where the hand put it, without easing. */
  function put(eye: Eye) {
    const canvas = ref.current;
    if (!canvas) {
      return;
    }
    const whole = wholeFloor(extent, sizeOf(canvas), INSET, { turn: square, tilt: REST_TILT });
    const distance = clamp(eye.distance, CLOSEST, whole.distance * FARTHEST_SHARE);
    const [left, back] = toScene(bounds.minX, bounds.maxY);
    const [right, front] = toScene(bounds.maxX, bounds.minY);
    goal.current = { ...eye, distance, x: clamp(eye.x, left, right), z: clamp(eye.z, back, front) };
    seen.current = goal.current;
    wake();
  }

  const placeUnder = useEffectEvent((clientX: number, clientY: number): [number, number] | null => {
    const canvas = ref.current;
    if (!canvas || !seen.current) {
      return null;
    }
    const { left, top } = canvas.getBoundingClientRect();
    const size = sizeOf(canvas);
    return floorUnder(standCamera(size, INSET, seen.current), size, clientX - left, clientY - top);
  });

  const move = useEffectEvent((from: [number, number] | null, to: [number, number] | null) => {
    const eye = seen.current;
    if (eye && from && to) {
      bind("free");
      put({ ...eye, x: eye.x + from[0] - to[0], z: eye.z + from[1] - to[1] });
    }
  });

  const zoom = useEffectEvent((share: number, clientX: number, clientY: number) => {
    const eye = seen.current;
    const place = placeUnder(clientX, clientY);
    if (!eye) {
      return;
    }
    const distance = Math.max(CLOSEST, eye.distance * share);
    if (holding.current === "robot" || !place) {
      put({ ...eye, distance });
    } else {
      bind("free");
      put(zoomAt(eye, place, distance));
    }
  });

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) {
      return;
    }
    let wheel = false;
    let lastTurn = -Infinity;
    let pinched = 1;
    /** A wheel jumps from its first step and only up or down. Two fingers start gently. */
    const onWheel = (event: globalThis.WheelEvent) => {
      event.preventDefault();
      if (event.timeStamp - lastTurn > WHEEL_PAUSE_MS) {
        wheel = event.deltaMode !== 0 || (event.deltaX === 0 && Math.abs(event.deltaY) >= WHEEL_STEP);
      }
      lastTurn = event.timeStamp;
      const { clientX, clientY, deltaX, deltaY } = event;
      const lines = event.deltaMode === 0 ? 1 : 16;
      if (event.ctrlKey || event.metaKey || wheel) {
        const pace = event.ctrlKey && !wheel ? PINCH_PER_PIXEL : ZOOM_PER_PIXEL;
        zoom(Math.exp(deltaY * lines * pace), clientX, clientY);
      } else {
        move(placeUnder(clientX + deltaX, clientY + deltaY), placeUnder(clientX, clientY));
      }
    };
    /** WebKit reports a pinch as a gesture of its own, not as a wheel. */
    const onPinch = (event: Event) => {
      event.preventDefault();
      const { scale, clientX, clientY } = event as unknown as { scale: number; clientX: number; clientY: number };
      if (event.type === "gesturechange") {
        zoom(pinched / scale, clientX, clientY);
      }
      pinched = event.type === "gesturechange" ? scale : 1;
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("gesturestart", onPinch);
    canvas.addEventListener("gesturechange", onPinch);
    return () => {
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("gesturestart", onPinch);
      canvas.removeEventListener("gesturechange", onPinch);
    };
  }, []);

  function onPointerDown(event: PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    const moves = event.button !== 0 || event.shiftKey;
    grabbed.current = moves ? placeUnder(event.clientX, event.clientY) : null;
  }

  function onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
      return;
    }
    if (grabbed.current) {
      move(grabbed.current, placeUnder(event.clientX, event.clientY));
    } else if (seen.current && goal.current && (event.movementX !== 0 || event.movementY !== 0)) {
      const turn = seen.current.turn - event.movementX * TURN_PER_PIXEL;
      const tilt = clamp(seen.current.tilt + event.movementY * TURN_PER_PIXEL, FLATTEST, STEEPEST);
      leaning.current = { turn: turn - square, tilt };
      goal.current = { ...goal.current, turn, tilt };
      seen.current = { ...seen.current, turn, tilt };
      wake();
    }
  }

  function onDoubleClick(event: MouseEvent) {
    const place = placeUnder(event.clientX, event.clientY);
    if (place && goal.current) {
      const distance = Math.max(CLOSEST, goal.current.distance / 2);
      bind("free");
      goal.current = { ...goal.current, x: place[0], z: place[1], distance };
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    const [x, y] = [left + width / 2, top + (height + INSET.top - INSET.bottom) / 2];
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    const closer = { "+": 0.8, "=": 0.8, "-": 1.25 }[event.key];
    if (event.metaKey || event.ctrlKey) {
      return;
    }
    if (way) {
      move(placeUnder(x + way[0] * KEY_STEP, y + way[1] * KEY_STEP), placeUnder(x, y));
    } else if (closer) {
      zoom(closer, x, y);
    } else if (event.key === "0") {
      bind("floor");
    } else {
      return;
    }
    event.preventDefault();
  }

  return (
    <>
      <canvas
        ref={ref}
        className="floor-map"
        data-mood={mood}
        role="img"
        tabIndex={0}
        aria-label="Floor the robot has driven over"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onContextMenu={(event) => event.preventDefault()}
        onDoubleClick={onDoubleClick}
        onKeyDown={onKeyDown}
      />
      {chosen ? (
        <div className="map-runs">
          {history.length > 1 ? (
            <div className="tabs" role="group" aria-label="Run">
              <button type="button" aria-label="Earlier run" disabled={at === 0} onClick={() => pick(history[at - 1])}>
                <ChevronLeft size={15} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="map-run"
                onClick={() =>
                  void popupMenu(
                    [...history].reverse().map((run) => ({
                      text: `${runLabel(run, current.includes(run))}, ${run.kind === "mapping" ? "mapping" : "cleaning"}`,
                      action: () => pick(run),
                    })),
                  )
                }
              >
                {runLabel(chosen, isNow)}
              </button>
              <button
                type="button"
                aria-label="Later run"
                disabled={at === history.length - 1}
                onClick={() => pick(history[at + 1])}
              >
                <ChevronRight size={15} strokeWidth={1.75} />
              </button>
            </div>
          ) : null}
          <div className="passes" hidden={!heated} role="img" aria-label="Hotter means driven over more often, from once to four times">
            <span>1×</span>
            {[1, 2, 3, 4].map((count) => (
              <i key={count} data-count={count} />
            ))}
            <span>4×</span>
          </div>
        </div>
      ) : null}
      <div className="map-tools">
        <div className="tabs" role="group" aria-label="Layers">
          <button
            type="button"
            title="Estimated walls"
            aria-label="Estimated walls"
            aria-pressed={walls}
            disabled={outlines.length === 0}
            onClick={() => setWalls((on) => !on)}
          >
            <BrickWall size={15} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            title="Heatmap"
            aria-label="Heatmap"
            aria-pressed={heated}
            disabled={!chosen}
            onClick={() => setHeated((on) => !on)}
          >
            <Flame size={15} strokeWidth={1.75} />
          </button>
        </div>
        <div className="tabs" role="group" aria-label="Camera">
          <button
            type="button"
            title="Follow the robot"
            aria-label="Follow the robot"
            aria-pressed={hold === "robot"}
            disabled={!standing}
            onClick={() => bind(hold === "robot" ? "free" : "robot")}
          >
            <LocateFixed size={15} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            title="Whole floor"
            aria-label="Whole floor"
            aria-pressed={hold === "floor"}
            onClick={() => bind("floor")}
          >
            <Scan size={15} strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </>
  );
}

const isStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** A step from one view towards another. Close enough is there. */
function approach(from: Eye, to: Eye, share: number): Eye {
  const keys = ["x", "z", "distance", "turn", "tilt"] as const;
  const near = keys.every((key) => Math.abs(to[key] - from[key]) < (key === "turn" || key === "tilt" ? 0.001 : 0.01));
  if (near || share >= 1) {
    return to;
  }
  const next = { ...to };
  for (const key of keys) {
    next[key] = from[key] + (to[key] - from[key]) * share;
  }
  return next;
}

function stand(pose: Pose, scale: number) {
  const [x, z] = toScene(pose.x, pose.y);
  return { x, y: 0.03, z, turn: pose.heading - Math.PI / 2, scale };
}
