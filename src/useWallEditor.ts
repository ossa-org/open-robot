import { useEffect, useEffectEvent, useState } from "react";
import type { Layout } from "./layout";
import type { Home } from "./outline";
import type { Threshold } from "./rooms";
import { changeWall, gripAt, isOnWall, lengthOf, slide, snap, tidy, type Grip } from "./walls";

type Point = [number, number];

type Editor = {
  isOn: boolean;
  home: Home;
  angle: number;
  layout: Layout;
  onLayout: (layout: Layout) => void;
  onDone: () => void;
};

/** What the hand is doing. A `chained` pen goes on from corner to corner without being held. */
type Hand =
  | { kind: "pen"; from: Point; pressed: Point; chained: boolean }
  | { kind: "grip"; grip: Grip; pressed: Point };

const SHORTEST_MM = 250;
const STILL_PIXELS = 4;
const REACH_PIXELS = 12;

const isAt = (a: Threshold, b: Threshold) => a.flat().every((value, at) => value === b.flat()[at]);

/**
 * Draws and changes inner walls. A drag draws one wall. Clicks draw a chain of them, a corner each,
 * until it meets another wall. A wall is dragged sideways, and each of its ends anywhere. Every
 * place comes with `perPixel`, the millimetres under a pixel, so that the reach stays the same when
 * the view is closer.
 */
export function useWallEditor({ isOn, home, angle, layout, onLayout, onDone }: Editor) {
  const [hand, setHand] = useState<Hand | null>(null);
  const [draft, setDraft] = useState<Threshold | null>(null);
  const [picked, setPicked] = useState<Threshold | null>(null);
  const [earlier, setEarlier] = useState<Layout[]>([]);
  const selected = (picked && home.partitions.find((wall) => isAt(wall, picked))) ?? null;

  function rest() {
    setHand(null);
    setDraft(null);
  }

  function change(before: Threshold | null, after: Threshold | null) {
    const wall = after && tidy(after);
    setEarlier([...earlier, layout]);
    setPicked(wall);
    onLayout(changeWall(layout, before, wall));
  }

  const aim = (place: Point, perPixel: number, from: Point | null, without: Threshold | null = null) =>
    snap(home, { place, from, reach: REACH_PIXELS * perPixel, angle, without });

  function shapeOf(now: Hand, place: Point, perPixel: number): Threshold {
    if (now.kind === "pen") {
      return [now.from, aim(place, perPixel, now.from)];
    }
    const { wall, end } = now.grip;
    if (end === null) {
      return slide(wall, now.pressed, place);
    }
    const other = wall[end === 0 ? 1 : 0];
    const moved = aim(place, perPixel, other, wall);
    return end === 0 ? [moved, other] : [other, moved];
  }

  function down(place: Point, perPixel: number) {
    if (hand?.kind === "pen") {
      setHand({ ...hand, pressed: place });
      return;
    }
    const grip = gripAt(home, place, REACH_PIXELS * perPixel);
    setPicked(grip?.wall ?? null);
    setHand(
      grip
        ? { kind: "grip", grip, pressed: place }
        : { kind: "pen", from: aim(place, perPixel, null), pressed: place, chained: false },
    );
  }

  function move(place: Point, perPixel: number) {
    if (hand) {
      setDraft(shapeOf(hand, place, perPixel));
    }
  }

  function up(place: Point, perPixel: number) {
    if (!hand) {
      return;
    }
    const shape = shapeOf(hand, place, perPixel);
    const isLong = lengthOf(shape) >= SHORTEST_MM;
    const isStill = lengthOf([hand.pressed, place]) < STILL_PIXELS * perPixel;
    if (hand.kind === "pen" && isStill && !hand.chained) {
      setHand({ ...hand, chained: true });
      return;
    }
    rest();
    if (!isLong || (hand.kind === "grip" && isStill)) {
      return;
    }
    change(hand.kind === "grip" ? hand.grip.wall : null, shape);
    if (hand.kind === "pen" && hand.chained && !isOnWall(home, shape[1])) {
      setHand({ ...hand, from: tidy(shape)[1] });
    }
  }

  function undo() {
    const before = earlier.at(-1);
    rest();
    if (before) {
      setEarlier(earlier.slice(0, -1));
      onLayout(before);
    }
  }

  function remove() {
    rest();
    if (selected) {
      change(selected, null);
    }
  }

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape") {
      if (hand) {
        rest();
      } else if (selected) {
        setPicked(null);
      } else {
        onDone();
      }
    } else if (event.key === "Delete" || event.key === "Backspace") {
      remove();
    } else if (event.key === "z" && (event.metaKey || event.ctrlKey)) {
      undo();
    } else {
      return;
    }
    event.preventDefault();
  });

  useEffect(() => {
    if (!isOn) {
      return;
    }
    const listen = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listen);
    return () => {
      window.removeEventListener("keydown", listen);
      rest();
      setPicked(null);
      setEarlier([]);
    };
  }, [isOn]);

  const corner: Threshold | null = hand?.kind === "pen" ? [hand.from, hand.from] : null;
  return { shown: draft ?? selected ?? corner, selected, canUndo: earlier.length > 0, down, move, up, rest, undo, remove };
}
