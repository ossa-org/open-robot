import { host } from "#host";
import { BrickWall, ChevronLeft, ChevronRight, Flame, LocateFixed, PencilRuler, Route, Scan } from "lucide-react";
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
import { Vector3 } from "three";
import {
  boxOf,
  extentOf,
  floorBounds,
  floorUnder,
  onScreen,
  pixelsPerUnit,
  standCamera,
  toScene,
  wholeFloor,
  zoomAt,
  UNIT_MM,
  type Eye,
} from "./floorGeometry";
import { divide, join, nameRoom, type Layout } from "./layout";
import { drawBlueprint, metres, scaleBar } from "./blueprint";
import { drivenThrough, obstaclesOf } from "./obstacles";
import { runLabel, type Mood, type Motion } from "./model";
import { keepSurvey, type Survey } from "./plan";
import { buildFloor, disposeFloor, LANE_POINTS, paintFloor, type Floor } from "./robot/floor";
import type { Look } from "./robot/looks";
import { isDark } from "./dark";
import { develop, photographFloor } from "./robot/studio";
import { RoomLabels } from "./RoomLabels";
import { divideRooms, type Threshold } from "./rooms";
import { BEHIND_MS, drivenBy, poseAt, report, type Trail } from "./trail";
import type { Pose, Run } from "./types";
import { useWallEditor } from "./useWallEditor";
import { storedFlat, storeFlat } from "./view";
import { homeWith, lengthOf } from "./walls";
import { t } from "./words";

const INSET = { top: 96, bottom: 148, side: 60 };
const FLAT_INSET = { top: 160, bottom: 204, side: 100 };
const EDIT_INSET = { ...FLAT_INSET, top: 240 };
const WIDEST_SCALE = 96;
const DRAWN_FROM = 0.7;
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
const FRAME_MS = 1000 / 60;
const LANE_LEFT = 4;
const FRAME_STEP_MM = 1000;
const EASE_MS = 130;

/** A map without tools, for a place too small for them. Its margins are its own. */
export type FixedLook = { flat: boolean; walls: boolean; names: boolean; heated: boolean; inset: typeof INSET };

type FloorMapProps = {
  past: Run[];
  current: Run[];
  pose: Pose | null;
  docked: boolean;
  mood: Mood;
  motion: Motion;
  look: Look;
  empties: boolean;
  layout: Layout;
  onLayout: (layout: Layout) => void;
  held: boolean;
  cleanable: number[];
  onClean: (number: number) => void;
  fixed?: FixedLook;
};

/** What the camera is bound to. A `free` camera stays where the person put it. */
type Hold = "floor" | "robot" | "free";

/**
 * The floor as a model in 3D or as a drawing in 2D. Dragging turns it in 3D and moves the plan. The right
 * button or Shift always moves it, scrolling or a pinch comes closer, and a double-click flies to a
 * place. Walls are drawn on the plan.
 */
export function FloorMap({ past, current, pose, docked, mood, motion, look, empties, layout, onLayout, held, cleanable, onClean, fixed }: FloorMapProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const floor = useRef<Floor | null>(null);
  const [hold, setHold] = useState<Hold>("floor");
  const [walls, setWalls] = useState(fixed?.walls ?? true);
  const [heated, setHeated] = useState(fixed?.heated ?? true);
  const runs = useMemo(() => [...past, ...current], [past, current]);
  const bounds = useMemo(() => floorBounds(runs, pose), [runs, pose]);
  const isBusy = ["sweeping", "scanning", "driving"].includes(motion);
  const survey = useRef<Survey | null>(null);
  const plan = useMemo(() => {
    survey.current = keepSurvey(survey.current, { past, current, driving: isBusy, held, now: performance.now() });
    return survey.current.plan;
  }, [past, current, isBusy, held]);
  const { walls: square, base } = plan;
  const { home, rooms, thresholds } = useMemo(
    () => divideRooms(homeWith(plan.home, layout), square, { runs, ...layout }),
    [plan.home, square, layout],
  );
  const { outlines } = home;
  const finished = isBusy ? past : runs;
  const known = useMemo(() => obstaclesOf(home, finished, square), [home, finished, square]);
  const gone = isBusy ? drivenThrough(known, current).join() : "";
  const obstacles = useMemo(
    () => (gone === "" ? known : known.filter((_, index) => !gone.split(",").includes(`${index}`))),
    [known, gone],
  );
  const [flat, setFlat] = useState(() => fixed?.flat ?? storedFlat());
  const [editing, setEditing] = useState(false);
  const editor = useWallEditor({ isOn: editing, home, angle: square, layout, onLayout, onDone: () => setEditing(false) });
  const isFlat = flat || editing;
  const inset = fixed ? fixed.inset : editing ? EDIT_INSET : flat ? FLAT_INSET : INSET;
  const sketch = useRef<SVGSVGElement>(null);
  const size = useRef<HTMLDivElement>(null);
  const scaled = useRef<HTMLDivElement>(null);
  const ground = { home, walls: square, runs };
  const [cutting, setCutting] = useState(false);
  const [cut, setCut] = useState<Threshold | null>(null);
  const labels = useRef<HTMLDivElement>(null);
  const cutFrom = useRef<[number, number] | null>(null);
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
  const isNow = chosen !== undefined && current.includes(chosen);
  const driving = isNow && isBusy;
  const onBase = useMemo(() => ({ ...base, heading: base.heading + Math.PI }), [base]);
  const standing = docked ? onBase : pose;

  const shown = useRef(standing);
  const trail = useRef<Trail>([]);
  const moment = useRef(Infinity);
  const painted = useRef({ key: "", points: 0 });
  const drawn = useRef("");
  const paint = useRef<ReturnType<typeof paintOf> | null>(null);
  const leaning = useRef<{ turn: number | null; tilt: number }>({ turn: null, tilt: REST_TILT });
  const viewAngle = isFlat
    ? { turn: square, tilt: Math.PI / 2, flat: 1 }
    : { turn: leaning.current.turn ?? square, tilt: leaning.current.tilt, flat: 0 };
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
    paint.current ??= paintOf(canvas);
    const camera = standCamera(size, inset, eye);
    rooms.forEach(({ middle }, at) => {
      const [x, z] = toScene(...middle);
      const [left, top] = onScreen(camera, size, new Vector3(x, 0, z));
      labels.current?.children[at]?.setAttribute("style", `translate: ${left.toFixed(1)}px ${top.toFixed(1)}px`);
    });
    sketchWall(camera, size);
    const drawn = clamp((eye.flat - DRAWN_FROM) / (1 - DRAWN_FROM), 0, 1);
    if (drawn < 1) {
      drawModel(context, { camera, width, height, scale });
    }
    if (drawn > 0) {
      const place = ([x, z]: [number, number]) => onScreen(camera, size, new Vector3(x, 0, z));
      const perMm = perUnit / UNIT_MM;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      context.globalCompositeOperation = "source-over";
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.globalAlpha = drawn;
      drawBlueprint(
        context,
        { home, thresholds, obstacles, angle: square, walls, paths: heated ? (chosen?.segments ?? []) : [], base, robot: shown.current },
        {
          ...size,
          place,
          under: ([left, top]) => {
            const [x, z] = floorUnder(camera, size, left, top) ?? [0, 0];
            return [x * UNIT_MM, -z * UNIT_MM];
          },
          perMm,
          ...paint.current.sheet,
        },
      );
      context.globalAlpha = 1;
      context.resetTransform();
      const { length, pixels } = scaleBar(perMm, WIDEST_SCALE);
      scaled.current?.style.setProperty("--scale", `${pixels.toFixed(1)}px`);
      scaled.current?.setAttribute("data-length", length < 1000 ? `${length / 10} cm` : `${length / 1000} m`);
    }
  });

  type Shot = { camera: ReturnType<typeof standCamera>; width: number; height: number; scale: number };

  /** The floor as a model, seen by the camera. */
  function drawModel(context: CanvasRenderingContext2D, { camera, width, height, scale }: Shot) {
    const { dark, heat, light } = (paint.current ??= paintOf(context.canvas));
    const [x, z] = toScene(base.x, base.y);
    const { built, lane } = currentFloor();
    const picture = photographFloor(look, {
      floor: built,
      floorLight: {
        dark,
        heat,
        heated,
        robot: shown.current,
        lane: drivenBy(lane, trail.current, moment.current),
      },
      dock: { kind: empties ? "tower" : "low", x, y: 0, z, turn: base.heading + Math.PI / 2, scale },
      camera,
      width,
      height,
      robot: shown.current ? stand(shown.current, scale) : null,
      light,
      dark,
    });
    if (picture) {
      develop(context, picture, width, height);
    }
  }

  /** Keeps the wall being edited in its place, with its length beside it. */
  function sketchWall(camera: ReturnType<typeof standCamera>, seenIn: ReturnType<typeof sizeOf>) {
    const wall = editor.shown;
    if (!wall || !sketch.current) {
      return;
    }
    const [start, end] = wall.map((spot) => {
      const [x, z] = toScene(...spot);
      return onScreen(camera, seenIn, new Vector3(x, 0, z));
    });
    const [line, ...ends] = sketch.current.children;
    [start, end].forEach(([left, top], at) => {
      line.setAttribute(`x${at + 1}`, left.toFixed(1));
      line.setAttribute(`y${at + 1}`, top.toFixed(1));
      ends[at].setAttribute("cx", left.toFixed(1));
      ends[at].setAttribute("cy", top.toFixed(1));
    });
    const long = Math.hypot(end[0] - start[0], end[1] - start[1]) || 1;
    const side = Math.abs(end[0] - start[0]) > Math.abs(end[1] - start[1]) ? 22 : 36;
    const [overX, overY] = [((end[1] - start[1]) / long) * side, (-(end[0] - start[0]) / long) * side];
    const [left, top] = [(start[0] + end[0]) / 2 + overX, (start[1] + end[1]) / 2 + overY];
    size.current?.setAttribute("style", `translate: ${left.toFixed(1)}px ${top.toFixed(1)}px`);
  }

  /** The floor is painted again only now and then. The drive since then is returned as a lane. */
  function currentFloor(): { built: Floor; lane: number[][] } {
    const built = (floor.current ??= buildFloor());
    const segments = chosen?.segments ?? [];
    const newest = segments.at(-1) ?? [];
    const length = newest.length / 2;
    const isLive = driving && pose !== null && length > 1;
    const key = [chosen?.id, segments.length, isLive].join();
    const waits = length - painted.current.points;
    if (!isLive) {
      painted.current = { key, points: length };
    } else if (painted.current.key !== key || waits < 0 || waits >= LANE_POINTS) {
      painted.current = { key, points: Math.max(1, length - LANE_LEFT) };
    }
    const { points } = painted.current;
    const frame = {
      minX: Math.floor(bounds.minX / FRAME_STEP_MM) * FRAME_STEP_MM,
      minY: Math.floor(bounds.minY / FRAME_STEP_MM) * FRAME_STEP_MM,
      maxX: Math.ceil(bounds.maxX / FRAME_STEP_MM) * FRAME_STEP_MM,
      maxY: Math.ceil(bounds.maxY / FRAME_STEP_MM) * FRAME_STEP_MM,
    };
    const before = floor.current.plan;
    const whole = segments.reduce((sum, segment) => sum + segment.length, 0);
    const wanted = [key, isLive ? points : whole, driving, walls, ...Object.values(frame)].join();
    if (!before || before.home !== home || before.thresholds !== thresholds || before.obstacles !== obstacles || drawn.current !== wanted) {
      drawn.current = wanted;
      const counted = chosen ? [{ ...chosen, segments: [...segments.slice(0, -1), newest.slice(0, points * 2)] }] : [];
      paintFloor(built, { counted, home, thresholds, obstacles, bounds: frame, walls, driving });
    }
    const lane = isLive
      ? Array.from({ length: length - points + 1 }, (_, at) => newest.slice((points - 1 + at) * 2, (points + at) * 2))
      : [];
    return { built, lane };
  }

  /** Moves everything towards where it belongs, and tells whether it is still on its way. */
  const advance = useEffectEvent((now: number, passed: number): boolean => {
    const canvas = ref.current;
    if (!canvas || canvas.clientWidth === 0 || canvas.clientHeight === 0) {
      return false;
    }
    const still = isStill();
    moment.current = still ? Infinity : now - BEHIND_MS;
    shown.current = poseAt(trail.current, moment.current);
    const isOnItsWay = moment.current < (trail.current.at(-1)?.at ?? -Infinity);

    if (holding.current === "floor" || !goal.current) {
      goal.current = wholeFloor(extent, sizeOf(canvas), inset, viewAngle);
    } else if (holding.current === "robot" && shown.current) {
      const [x, z] = toScene(shown.current.x, shown.current.y);
      goal.current = { ...goal.current, x, z };
    }
    const ease = still || !seen.current ? 1 : 1 - Math.exp(-passed / EASE_MS);
    seen.current = approach(seen.current ?? goal.current, goal.current, ease);
    return isOnItsWay || seen.current !== goal.current;
  });

  const tick = useEffectEvent((now: number) => {
    request.current = 0;
    const passed = now - last.current;
    if (passed < FRAME_MS - 2) {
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
    trail.current = report(trail.current, standing, performance.now());
    wake();
  }, [standing?.x, standing?.y, standing?.heading]);

  useEffect(() => {
    paint.current = null;
  }, [mood]);

  useEffect(() => {
    if (goal.current) {
      goal.current = { ...goal.current, ...viewAngle };
      wake();
    }
  }, [isFlat, square]);

  useEffect(wake, [chosen, plan, rooms, cutting, editing, editor.shown, extent, motion, mood, look, empties, walls, heated]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) {
      return;
    }
    const observer = new ResizeObserver(wake);
    observer.observe(canvas);
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    const repaint = () => {
      paint.current = null;
      wake();
    };
    scheme.addEventListener("change", repaint);
    window.addEventListener("open-home", repaint);
    return () => {
      observer.disconnect();
      scheme.removeEventListener("change", repaint);
      window.removeEventListener("open-home", repaint);
      cancelAnimationFrame(request.current);
      request.current = 0;
      if (floor.current) {
        disposeFloor(floor.current);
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
      leaning.current = { turn: null, tilt: REST_TILT };
    }
    wake();
  }

  /** The camera goes exactly where the hand put it, without easing. */
  function put(eye: Eye) {
    const canvas = ref.current;
    if (!canvas) {
      return;
    }
    const whole = wholeFloor(extent, sizeOf(canvas), inset, { turn: square, tilt: REST_TILT, flat: 0 });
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
    return floorUnder(standCamera(size, inset, seen.current), size, clientX - left, clientY - top);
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
    let pinched = 1;
    /** Scrolling comes closer or goes further away. With Shift it moves the floor. */
    const onWheel = (event: globalThis.WheelEvent) => {
      event.preventDefault();
      const { clientX, clientY, deltaX, deltaY } = event;
      const lines = event.deltaMode === 0 ? 1 : 16;
      if (event.shiftKey) {
        move(placeUnder(clientX + deltaX * lines, clientY + deltaY * lines), placeUnder(clientX, clientY));
      } else {
        zoom(Math.exp(deltaY * lines * (event.ctrlKey ? PINCH_PER_PIXEL : ZOOM_PER_PIXEL)), clientX, clientY);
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

  const stopCutting = useEffectEvent(() => {
    cutFrom.current = null;
    setCut(null);
    setCutting(false);
  });

  useEffect(() => {
    if (!cutting) {
      return;
    }
    const onEscape = (event: globalThis.KeyboardEvent) => event.key === "Escape" && stopCutting();
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [cutting]);

  function spotIn(event: PointerEvent<HTMLCanvasElement>): [number, number] {
    const { left, top } = event.currentTarget.getBoundingClientRect();
    return [event.clientX - left, event.clientY - top];
  }

  /** Hands a place on the floor to the wall editor, in map millimetres. */
  function editWith(act: typeof editor.down, event: PointerEvent<HTMLCanvasElement>) {
    const place = placeUnder(event.clientX, event.clientY);
    if (place && seen.current) {
      const perPixel = UNIT_MM / pixelsPerUnit(sizeOf(event.currentTarget), seen.current.distance);
      act([place[0] * UNIT_MM, -place[1] * UNIT_MM], perPixel);
    }
  }

  /** Ends the line that was drawn and cuts the room it lies in. */
  function onPointerUp(event: PointerEvent<HTMLCanvasElement>) {
    if (editing && event.button === 0 && !grabbed.current) {
      editWith(editor.up, event);
      return;
    }
    const from = cutFrom.current;
    if (!from) {
      return;
    }
    const { left, top } = event.currentTarget.getBoundingClientRect();
    const ends = [placeUnder(from[0] + left, from[1] + top), placeUnder(event.clientX, event.clientY)];
    const [start, end] = ends.map((place) => place && ([place[0] * UNIT_MM, -place[1] * UNIT_MM] as [number, number]));
    const next = start && end ? divide(layout, ground, [start, end]) : null;
    cutFrom.current = null;
    setCut(null);
    if (next) {
      setCutting(false);
      onLayout(next);
    }
  }

  function onPointerDown(event: PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    if (cutting && event.button === 0 && !event.shiftKey) {
      cutFrom.current = spotIn(event);
      return;
    }
    const moves = event.button !== 0 || event.shiftKey || (isFlat && !editing);
    grabbed.current = moves ? placeUnder(event.clientX, event.clientY) : null;
    if (!moves && editing) {
      editWith(editor.down, event);
    }
  }

  function onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (editing && !grabbed.current) {
      editWith(editor.move, event);
      return;
    }
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
      return;
    }
    if (cutFrom.current) {
      setCut([cutFrom.current, spotIn(event)]);
    } else if (grabbed.current) {
      move(grabbed.current, placeUnder(event.clientX, event.clientY));
    } else if (seen.current && (event.movementX !== 0 || event.movementY !== 0)) {
      const turn = seen.current.turn - event.movementX * TURN_PER_PIXEL;
      const tilt = clamp(seen.current.tilt + event.movementY * TURN_PER_PIXEL, FLATTEST, STEEPEST);
      if (holding.current === "floor") {
        bind("free");
      }
      leaning.current = { turn, tilt };
      put({ ...seen.current, turn, tilt });
    }
  }

  function onDoubleClick(event: MouseEvent) {
    if (editing) {
      return;
    }
    const place = placeUnder(event.clientX, event.clientY);
    if (place && goal.current) {
      const distance = Math.max(CLOSEST, goal.current.distance / 2);
      bind("free");
      goal.current = { ...goal.current, x: place[0], z: place[1], distance };
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLCanvasElement>) {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    const [x, y] = [left + width / 2, top + (height + inset.top - inset.bottom) / 2];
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
        data-cutting={cutting || editing}
        role="img"
        tabIndex={0}
        aria-label={t("Floor the robot has driven over")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          stopCutting();
          editor.rest();
        }}
        onContextMenu={(event) => event.preventDefault()}
        onDoubleClick={onDoubleClick}
        onKeyDown={onKeyDown}
      />
      {walls && !cutting && (fixed?.names ?? true) ? (
        <RoomLabels
          ref={labels}
          fixed={editing}
          rooms={rooms}
          layout={layout}
          drawn={isFlat}
          cleanable={cleanable}
          onClean={onClean}
          onName={(room, name) => onLayout(nameRoom(layout, room, name))}
          onDivide={() => setCutting(true)}
          onJoin={(room, other) => onLayout(join(layout, ground, room, other))}
        />
      ) : null}
      {cutting ? (
        <>
          <svg className="cut" aria-hidden="true">
            {cut ? <line x1={cut[0][0]} y1={cut[0][1]} x2={cut[1][0]} y2={cut[1][1]} /> : null}
          </svg>
          <div className="notice" role="status">
            <strong>{t("Draw a line across the room")}</strong>
            <button type="button" className="push" onClick={stopCutting}>
              {t("Cancel")}
            </button>
          </div>
        </>
      ) : null}
      {editing ? (
        <>
          {editor.shown ? (
            <>
              <svg ref={sketch} className="cut" aria-hidden="true">
                <line />
                <circle r="5" />
                <circle r="5" />
              </svg>
              <div className="room-labels" aria-hidden="true">
                <div ref={size} className="room-label wall-length">
                  {lengthOf(editor.shown) > 0 ? <span>{metres(lengthOf(editor.shown))} m</span> : null}
                </div>
              </div>
            </>
          ) : null}
          <div className="notice" role="status">
            <strong>{t("Draw a wall, or drag one to move it")}</strong>
            <div className="choices">
              <button type="button" className="push" disabled={!editor.canUndo} onClick={editor.undo}>
                {t("Undo")}
              </button>
              <button type="button" className="push push-main" onClick={() => setEditing(false)}>
                {t("Done")}
              </button>
              <button type="button" className="push" disabled={!editor.selected} onClick={editor.remove}>
                {t("Remove")}
              </button>
            </div>
          </div>
        </>
      ) : null}
      {chosen && !fixed ? (
        <div className="map-runs">
          {isFlat ? (
            <div ref={scaled} className="scale" role="img" aria-label={t("Scale")}>
              <i />
            </div>
          ) : heated ? (
            <div className="passes" role="img" aria-label={t("Hotter means driven over more often, from once to four times")}>
              <span>1×</span>
              <i />
              <span>4×</span>
            </div>
          ) : null}
          {history.length > 1 ? (
            <div className="tabs" role="group" aria-label={t("Run")}>
              <button type="button" aria-label={t("Earlier run")} disabled={at === 0} onClick={() => pick(history[at - 1])}>
                <ChevronLeft size={15} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="map-run"
                onClick={() =>
                  host.popupMenu(
                    [...history].reverse().map((run) => ({
                      text: `${runLabel(run, current.includes(run))}, ${run.kind === "mapping" ? t("mapping") : t("cleaning")}`,
                      action: () => pick(run),
                    })),
                  )
                }
              >
                {runLabel(chosen, isNow)}
              </button>
              <button
                type="button"
                aria-label={t("Later run")}
                disabled={at === history.length - 1}
                onClick={() => pick(history[at + 1])}
              >
                <ChevronRight size={15} strokeWidth={1.75} />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      {fixed ? null : (
        <>
          <div className="tabs map-tools" data-side="left" role="group" aria-label={t("Look")}>
            <button
              type="button"
              title={t("2D plan")}
              aria-label={t("2D plan")}
              aria-pressed={isFlat}
              disabled={editing}
              onClick={() => {
                setFlat(!flat);
                storeFlat(!flat);
              }}
            >
              2D
            </button>
            <button
              type="button"
              title={t("Estimated walls and rooms")}
              aria-label={t("Estimated walls and rooms")}
              aria-pressed={walls}
              disabled={outlines.length === 0}
              onClick={() => setWalls((on) => !on)}
            >
              <BrickWall size={15} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title={isFlat ? t("Driven path") : t("Heatmap")}
              aria-label={isFlat ? t("Driven path") : t("Heatmap")}
              aria-pressed={heated}
              disabled={!chosen}
              onClick={() => setHeated((on) => !on)}
            >
              {isFlat ? <Route size={15} strokeWidth={1.75} /> : <Flame size={15} strokeWidth={1.75} />}
            </button>
          </div>
          <div className="tabs map-tools" data-side="right" role="group" aria-label={t("Camera and walls")}>
            <button
              type="button"
              title={t("Whole floor")}
              aria-label={t("Whole floor")}
              aria-pressed={hold === "floor"}
              onClick={() => bind("floor")}
            >
              <Scan size={15} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title={t("Follow the robot")}
              aria-label={t("Follow the robot")}
              aria-pressed={hold === "robot"}
              disabled={!standing}
              onClick={() => bind(hold === "robot" ? "free" : "robot")}
            >
              <LocateFixed size={15} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              title={t("Edit walls")}
              aria-label={t("Edit walls")}
              aria-pressed={editing}
              disabled={outlines.length === 0}
              onClick={() => {
                stopCutting();
                setWalls(true);
                setEditing(!editing);
              }}
            >
              <PencilRuler size={15} strokeWidth={1.75} />
            </button>
          </div>
        </>
      )}
    </>
  );
}

/** The colours of the theme, read once because asking for them on every picture is slow. */
function paintOf(canvas: HTMLCanvasElement) {
  const style = getComputedStyle(canvas);
  const dark = isDark(canvas);
  return {
    dark,
    heat: [1, 2, 3, 4].map((count) => style.getPropertyValue(`--heat-${count}`).trim()),
    light: style.getPropertyValue("--light").trim(),
    sheet: {
      ink: style.getPropertyValue("--ink"),
      paper: style.getPropertyValue("--paper"),
      font: `500 10px ${style.fontFamily}`,
    },
  };
}

const isStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** A step from one view towards another. Close enough is there. */
function approach(from: Eye, to: Eye, share: number): Eye {
  const keys = ["x", "z", "distance", "turn", "tilt", "flat"] as const;
  const near = keys.every((key) => Math.abs(to[key] - from[key]) < (key === "x" || key === "z" || key === "distance" ? 0.01 : 0.001));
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
