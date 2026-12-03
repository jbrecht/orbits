import type { Vec3 } from "../cameraFit";

/** Floats a segment takes in a `Line2`'s interleaved buffer: its start, then its end. */
export const SEGMENT_FLOATS = 6;
const END = 3;

/** Which segment of a path is cut short at its body, and the floats that changed. */
export interface TrailCut {
  /** The segment cut short to end at the body; -1 while none is. */
  cut: number;
  /** Where that segment really ends. */
  readonly cutEnd: Vec3;
  /** The floats the last `cutTrail` wrote, `from` up to `to`; `from` is -1 when it wrote none. */
  from: number;
  to: number;
}

export function newTrailCut(): TrailCut {
  return { cut: -1, cutEnd: [0, 0, 0], from: -1, to: -1 };
}

/**
 * Ends a path's drawn segments at its body, `at`: the end of segment
 * `partial` (-1 for none) is moved to the body, and the segment cut before
 * gets its own end back once the body has moved on from it.
 */
export function cutTrail(array: Float32Array, trail: TrailCut, partial: number, at: Vec3): void {
  trail.from = -1;
  if (trail.cut >= 0 && trail.cut !== partial) {
    const i = trail.cut * SEGMENT_FLOATS + END;
    array.set(trail.cutEnd, i);
    widen(trail, i);
    trail.cut = -1;
  }
  if (partial < 0) return;
  const i = partial * SEGMENT_FLOATS + END;
  if (trail.cut !== partial) {
    trail.cutEnd[0] = array[i];
    trail.cutEnd[1] = array[i + 1];
    trail.cutEnd[2] = array[i + 2];
    trail.cut = partial;
  }
  array.set(at, i);
  widen(trail, i);
}

function widen(trail: TrailCut, i: number) {
  trail.to = trail.from < 0 ? i + 3 : Math.max(trail.to, i + 3);
  trail.from = trail.from < 0 ? i : Math.min(trail.from, i);
}
