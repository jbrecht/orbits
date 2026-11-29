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
  /** Output: the label overlaps one that wins over it (see `fadeOverlappingLabels`) and is itself not faded. */
  faded: boolean;
}

const byPriorityThenDepth = (a: LabelBox, b: LabelBox) => (b.priority ?? 0) - (a.priority ?? 0) || a.depth - b.depth;

/**
 * Marks each shown label that overlaps a winning, unfaded one as faded: a
 * higher priority wins, then the nearer label. Sorts `boxes` in place, winners
 * first, so callers can stack them in that order.
 */
export function fadeOverlappingLabels(boxes: LabelBox[], gapPx = 2): void {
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
  }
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

/**
 * The centre for the apex label, kept inside `area`: past the arrow's tip
 * (`beyondTip`) when it fits there. When it doesn't, as when the tip is near
 * the edge it points at, it goes beside the arrowhead on its upper side, its
 * far edge level with the tip, rather than being pushed back over the arrow
 * (on its lower side when that runs less far off the area).
 * `clearPx` is how far the arrowhead reaches either side of the axis on screen.
 */
export function apexLabelCentre(
  tip: { x: number; y: number },
  back: { x: number; y: number },
  width: number,
  height: number,
  area: ScreenRect,
  clearPx: number,
  gapPx = 8,
): { x: number; y: number } {
  const hw = width / 2;
  const hh = height / 2;
  const inside = (p: { x: number; y: number }) =>
    p.x - hw >= area.left && p.x + hw <= area.right && p.y - hh >= area.top && p.y + hh <= area.bottom;
  let at = beyondTip(tip, back, width, height, gapPx);
  const fits = inside(at);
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
    const overflow = (p: { x: number; y: number }) =>
      Math.hypot(p.x - clamp(p.x, area.left + hw, area.right - hw), p.y - clamp(p.y, area.top + hh, area.bottom - hh));
    const upper = beside(1);
    const lower = beside(-1);
    at = overflow(lower) < overflow(upper) ? lower : upper;
  }
  return { x: clamp(at.x, area.left + hw, area.right - hw), y: clamp(at.y, area.top + hh, area.bottom - hh) };
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
