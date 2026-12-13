import type { Bounds } from "./floorGeometry";
import type { Run } from "./types";

/** How often the robot drove over each square of the floor. Rows run from the top of the map. */
export type Passes = { columns: number; rows: number; counts: Uint8Array };

export const CELL_MM = 40;
const BRUSH_MM = 130;
const RETURN_MM = 600;
const MOST = 255;

/**
 * Counts the passes over the area in `bounds`. A square counts again only after the robot has
 * driven on for a while, so turning on the spot is one pass and driving back is another.
 */
export function countPasses(runs: Run[], bounds: Bounds): Passes {
  const columns = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / CELL_MM));
  const rows = Math.max(1, Math.ceil((bounds.maxY - bounds.minY) / CELL_MM));
  const counts = new Uint8Array(columns * rows);
  const seen = new Float64Array(columns * rows).fill(-Infinity);
  const reach = Math.ceil(BRUSH_MM / CELL_MM);
  let travelled = 0;

  const visit = (x: number, y: number) => {
    const column = Math.floor((x - bounds.minX) / CELL_MM);
    const row = Math.floor((bounds.maxY - y) / CELL_MM);
    for (let down = Math.max(0, row - reach); down <= Math.min(rows - 1, row + reach); down += 1) {
      for (let over = Math.max(0, column - reach); over <= Math.min(columns - 1, column + reach); over += 1) {
        if (Math.hypot(over - column, down - row) * CELL_MM > BRUSH_MM) {
          continue;
        }
        const at = down * columns + over;
        if (travelled - seen[at] > RETURN_MM) {
          counts[at] = Math.min(MOST, counts[at] + 1);
        }
        seen[at] = travelled;
      }
    }
  };

  for (const run of runs) {
    for (const segment of run.segments) {
      travelled += RETURN_MM / 2;
      for (let at = 0; at < segment.length; at += 2) {
        const [x, y] = [segment[at], segment[at + 1]];
        const [fromX, fromY] = at === 0 ? [x, y] : [segment[at - 2], segment[at - 1]];
        const length = Math.hypot(x - fromX, y - fromY);
        const steps = Math.max(1, Math.ceil(length / CELL_MM));
        for (let step = 1; step <= steps; step += 1) {
          travelled += length / steps;
          visit(fromX + ((x - fromX) * step) / steps, fromY + ((y - fromY) * step) / steps);
        }
      }
    }
  }
  return { columns, rows, counts };
}

/** Softens a picture of one byte per square. Squares over the edge count as the edge. */
export function blur(values: Uint8Array, columns: number, rows: number, reach: number): Uint8Array {
  let from = Float32Array.from(values);
  const smear = (lines: number, length: number, place: (line: number, step: number) => number) => {
    const to = new Float32Array(from.length);
    for (let line = 0; line < lines; line += 1) {
      const read = (step: number) => from[place(line, Math.min(length - 1, Math.max(0, step)))];
      let sum = 0;
      for (let step = -reach; step <= reach; step += 1) {
        sum += read(step);
      }
      for (let step = 0; step < length; step += 1) {
        to[place(line, step)] = sum / (reach * 2 + 1);
        sum += read(step + reach + 1) - read(step - reach);
      }
    }
    from = to;
  };
  for (let round = 0; round < 2; round += 1) {
    smear(rows, columns, (line, step) => line * columns + step);
    smear(columns, rows, (line, step) => step * columns + line);
  }
  return Uint8Array.from(from, Math.round);
}
