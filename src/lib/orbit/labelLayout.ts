/** A body label's on-screen box, in CSS pixels. */
export interface LabelBox {
  /** Centre of the label. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Smaller is nearer the camera. */
  depth: number;
  /** A higher priority wins an overlap whatever the depth. */
  priority?: number;
  shown: boolean;
  /** Output: the label overlaps one that wins over it and is itself not faded, or a disc that outranks it (see `fadeOverlappingLabels`). */
  faded: boolean;
}

/** A body's disc on screen, in CSS pixels. A radius of 0 or less means it isn't on screen. */
export interface ScreenDisc {
  x: number;
  y: number;
  r: number;
}

/** A disc that fades the body labels over it that rank below it. */
export interface RankedDisc extends ScreenDisc {
  priority: number;
}

const byPriorityThenDepth = (a: LabelBox, b: LabelBox) => (b.priority ?? 0) - (a.priority ?? 0) || a.depth - b.depth;

/**
 * Marks each shown label that overlaps a winning, unfaded one as faded: a
 * higher priority wins, then the nearer label. A body's label (priority 0 or
 * more) over one of `discs` that outranks it is faded too, so the disc shows
 * through. Sorts `boxes` in place, winners first, so callers can stack them in
 * that order.
 */
export function fadeOverlappingLabels(boxes: LabelBox[], gapPx = 2, discs: readonly RankedDisc[] = []): void {
  boxes.sort(byPriorityThenDepth);
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    a.faded = false;
    if (!a.shown) continue;
    for (let j = 0; j < i; j++) {
      const b = boxes[j];
      if (b.shown && !b.faded && overlaps(a, b, gapPx)) {
        a.faded = true;
        break;
      }
    }
    const priority = a.priority ?? 0;
    if (a.faded || priority < 0) continue;
    for (const d of discs) {
      if (priority < d.priority && discTouches(d, a.x, a.y, a.width, a.height, gapPx)) {
        a.faded = true;
        break;
      }
    }
  }
}

/** Whether `d` comes within `gapPx` of the box centred on (x, y). */
function discTouches(d: ScreenDisc, x: number, y: number, width: number, height: number, gapPx: number): boolean {
  if (d.r <= 0) return false;
  const dx = Math.max(Math.abs(d.x - x) - width / 2, 0);
  const dy = Math.max(Math.abs(d.y - y) - height / 2, 0);
  return dx * dx + dy * dy < (d.r + gapPx) * (d.r + gapPx);
}

function overlaps(a: LabelBox, b: LabelBox, gapPx: number): boolean {
  return (
    Math.abs(a.x - b.x) * 2 < a.width + b.width + 2 * gapPx &&
    Math.abs(a.y - b.y) * 2 < a.height + b.height + 2 * gapPx
  );
}

/**
 * The centre for a label that sits just past the tip of an arrow on screen,
 * clear of it: `tip` and `back` are the tip and a point behind it, in CSS
 * pixels. An arrow pointing at the camera has no direction on screen, so its
 * label goes above the tip.
 */
export function beyondTip(
  tip: { x: number; y: number },
  back: { x: number; y: number },
  width: number,
  height: number,
  gapPx = 8,
): { x: number; y: number } {
  let dx = tip.x - back.x;
  let dy = tip.y - back.y;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) {
    dx = 0;
    dy = -1;
  } else {
    dx /= len;
    dy /= len;
  }
  // How far the box's edge is from its centre along the arrow's direction.
  const reach = (Math.abs(dx) * width) / 2 + (Math.abs(dy) * height) / 2 + gapPx;
  return { x: tip.x + dx * reach, y: tip.y + dy * reach };
}

export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What the apex label keeps clear of besides the edges of its area. */
export interface ApexLabelAvoid {
  /** Panels over the view, already grown by the clearance the label keeps from them. */
  obstacles?: readonly ScreenRect[];
  /** The arrowhead's box on screen. The usual placements clear it by construction; a label moved off an obstacle is kept `gapPx` from it. */
  arrowhead?: ScreenRect;
}

/**
 * The centre for the apex label, kept inside `area` and off `avoid.obstacles`:
 * past the arrow's tip (`beyondTip`) when it fits there, or just off an
 * obstacle that covers it there. When it doesn't, as
 * when the tip is near the edge it points at or under a panel, it goes beside
 * the arrowhead on its upper side, its far edge level with the tip, rather than
 * being pushed back over the arrow (on its lower side when only that one is
 * clear of the obstacles, or runs less far off the area). A label that still
 * lands on an obstacle moves just past one of its sides, the one nearest where
 * the label wanted to be (below it on a tie), that is clear of every obstacle
 * and the arrowhead; it stays put if there's none.
 * `clearPx` is how far the arrowhead reaches either side of the axis on screen.
 */
export function apexLabelCentre(
  tip: { x: number; y: number },
  back: { x: number; y: number },
  width: number,
  height: number,
  area: ScreenRect,
  clearPx: number,
  avoid: ApexLabelAvoid = {},
  gapPx = 8,
): { x: number; y: number } {
  const hw = width / 2;
  const hh = height / 2;
  const obstacles = avoid.obstacles ?? [];
  const into = (p: { x: number; y: number }) => ({
    x: clamp(p.x, area.left + hw, area.right - hw),
    y: clamp(p.y, area.top + hh, area.bottom - hh),
  });
  const hits = (p: { x: number; y: number }, r: ScreenRect, gap = 0) =>
    p.x + hw > r.left - gap && p.x - hw < r.right + gap && p.y + hh > r.top - gap && p.y - hh < r.bottom + gap;
  const clear = (p: { x: number; y: number }) => obstacles.every((r) => !hits(p, r));
  const inside = (p: { x: number; y: number }) =>
    p.x - hw >= area.left && p.x + hw <= area.right && p.y - hh >= area.top && p.y + hh <= area.bottom;
  // The place just past a side of an obstacle `p` overlaps that's nearest `from` (below it on a tie),
  // inside the area and clear of every obstacle and the arrowhead, or null when there's none.
  const moveOff = (p: { x: number; y: number }, from = p) => {
    let best: { x: number; y: number } | null = null;
    let bestDistance = Infinity;
    for (const r of obstacles) {
      if (!hits(p, r)) continue;
      // Below first, so it wins a tie.
      for (const c of [
        { x: p.x, y: r.bottom + hh },
        { x: r.left - hw, y: p.y },
        { x: r.right + hw, y: p.y },
        { x: p.x, y: r.top - hh },
      ]) {
        const q = into(c);
        if (q.x !== c.x || q.y !== c.y || !clear(q) || (avoid.arrowhead && hits(q, avoid.arrowhead, gapPx))) continue;
        const distance = Math.hypot(q.x - from.x, q.y - from.y);
        if (distance < bestDistance - 0.5) {
          best = q;
          bestDistance = distance;
        }
      }
    }
    return best;
  };
  let at = beyondTip(tip, back, width, height, gapPx);
  if (inside(at) && !clear(at)) {
    // Past the tip but under a panel: moved off it, the label is already beside the tip as it comes out.
    const nudged = moveOff(at);
    if (nudged) return nudged;
  }
  const fits = inside(at) && clear(at);
  const len = Math.hypot(tip.x - back.x, tip.y - back.y);
  if (!fits && len >= 0.5) {
    const dx = (tip.x - back.x) / len;
    const dy = (tip.y - back.y) / len;
    // Across the arrow, toward the top of the screen (for an upright arrow, the left).
    let nx = dy;
    let ny = -dx;
    if (ny > 0 || (ny === 0 && nx > 0)) {
      nx = -nx;
      ny = -ny;
    }
    const aside = Math.abs(nx) * hw + Math.abs(ny) * hh + clearPx + gapPx;
    const behind = Math.abs(dx) * hw + Math.abs(dy) * hh;
    const beside = (side: number) => ({ x: tip.x + side * nx * aside - dx * behind, y: tip.y + side * ny * aside - dy * behind });
    // The side that needs less pulling back into the area, so clamping moves it least toward the arrow.
    const overflow = (p: { x: number; y: number }) => {
      const q = into(p);
      return Math.hypot(p.x - q.x, p.y - q.y);
    };
    const upper = beside(1);
    const lower = beside(-1);
    const upperClear = clear(into(upper));
    at = upperClear !== clear(into(lower)) ? (upperClear ? upper : lower) : overflow(lower) < overflow(upper) ? lower : upper;
  }
  const placed = into(at);
  if (clear(placed)) return placed;
  // Measured from `at`, not `placed`, so the label stays as near its arrow as it can.
  return moveOff(placed, at) ?? placed;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
