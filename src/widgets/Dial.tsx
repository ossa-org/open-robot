import type { ReactNode } from "react";

const OPEN = 135;
const ROOM = 4.5;

function arc(center: number, radius: number, from: number, to: number): string {
  const at = (angle: number) => {
    const turn = (angle * Math.PI) / 180;
    return `${center + radius * Math.sin(turn)} ${center - radius * Math.cos(turn)}`;
  };
  return `M${at(from)}A${radius} ${radius} 0 ${to - from > 180 ? 1 : 0} 1 ${at(to)}`;
}

type DialProps = { size: number; width: number; percent: number | null; children: ReactNode };

/** An open ring that is as full as the battery, with something in the middle. */
export function Dial({ size, width, percent, children }: DialProps) {
  const center = size / 2;
  const radius = center - width / 2 - ROOM;
  return (
    <div className="dial" style={{ width: size, height: size }}>
      <svg width={size} height={size} strokeWidth={width} aria-hidden="true">
        <path d={arc(center, radius, -OPEN, OPEN)} />
        {percent ? <path className="full" d={arc(center, radius, -OPEN, -OPEN + (2 * OPEN * percent) / 100)} /> : null}
      </svg>
      {children}
    </div>
  );
}
