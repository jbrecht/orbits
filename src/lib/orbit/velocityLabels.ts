import type { Vec3 } from "./cameraFit";
import type { LabelBox, ScreenDisc, ScreenRect } from "./labelLayout";
import type { VelocityArrow } from "./velocities";

/**
 * A velocity arrow whose tip lands less than this far outside the Sun on
 * screen, in CSS pixels, isn't drawn, and nor is its label: seen end-on or from
 * far out, its head would read as an unlabelled body. One that passes is still
 * drawn only while it's named (`velocityArrowShown`).
 */
export const MIN_DRAWN_ARROW_PX = 12;
/** How long a velocity arrow and its label take to fade out when hidden, and back in, in seconds. */
export const ARROW_FADE_OUT_SECONDS = 0.15;
export const ARROW_FADE_IN_SECONDS = 0.25;
/** How far a velocity arrow's label keeps from the other arrows, the labels already placed and the obstacles it's given. */
export const VELOCITY_CLEARANCE_PX = 4;
/** How far a label keeps from its own arrowhead. */
const LABEL_GAP_PX = 8;
/** How many times farther from any other arrowhead than from its own a label must be, once that's more than the clearance. */
const NEARER_RATIO = 1.25;
/** Half the width of an arrow's shaft on screen. */
const SHAFT_HALF_PX = 1;
/** Rings of spots tried around an arrowhead, each half a label's height farther out than the last. */
const RINGS = 5;
/** Spots on each ring, either side of straight past the tip, in steps of 11.25°, all the way round. */
const STEPS = 16;
/** How long a spot, and the arrow's head, must be going to stay clear for a hidden label to show during playback. */
export const LOOK_AHEAD_SECONDS = 2;
/** How long a label hidden during playback, when something covered it or its arrow's head, stays hidden at the least, so it never blinks. */
export const MIN_HIDDEN_SECONDS = 1;

/**
 * Whether a label `own` px from its own head and `other` px from the nearest
 * other head reads as its own head's: the farther out, the more nearer it must be.
 */
export function clearlyNearer(own: number, other: number): boolean {
  return other >= Math.max(own + VELOCITY_CLEARANCE_PX, NEARER_RATIO * own);
}

/** The farthest a label of `height` goes from its own arrowhead: the outermost ring. */
export function labelReach(height: number): number {
  return LABEL_GAP_PX + ((RINGS - 1) * height) / 2;
}

/** A line on screen, in CSS pixels, `r` wide either side. An `r` below 0 means it isn't on screen. */
export interface ScreenSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  r: number;
}

/** Whether `s` comes within its `r` plus `gapPx` of the box centred on (x, y), taking the box's corners as square. */
export function segmentTouches(s: ScreenSegment, x: number, y: number, width: number, height: number, gapPx: number): boolean {
  if (!(s.r >= 0)) return false;
  const hw = width / 2 + s.r + gapPx;
  const hh = height / 2 + s.r + gapPx;
  // The part of the segment inside the grown box, as a range of t from 0 (its start) to 1.
  let t0 = 0;
  let t1 = 1;
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  for (let side = 0; side < 4; side++) {
    const p = side === 0 ? -dx : side === 1 ? dx : side === 2 ? -dy : dy;
    const q = side === 0 ? s.x1 - (x - hw) : side === 1 ? x + hw - s.x1 : side === 2 ? s.y1 - (y - hh) : y + hh - s.y1;
    if (p === 0) {
      if (q <= 0) return false;
    } else if (p < 0) {
      t0 = Math.max(t0, q / p);
    } else {
      t1 = Math.min(t1, q / p);
    }
  }
  return t0 < t1;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

/** A velocity arrow as it lands on screen, in CSS pixels. */
export interface VelocityArrowOnScreen {
  /** Where it leaves the Sun. */
  start: ScreenPoint;
  tip: ScreenPoint;
  /** Where its head meets its shaft. */
  base: ScreenPoint;
  /** A point four head lengths back from the tip, which gives its direction on screen even when it points nearly at the camera. */
  back: ScreenPoint;
  /** About how far the head reaches either side of the arrow. */
  clearPx: number;
  /** Its tip's depth, as `project` gives it. */
  depth: number;
  /** Its start and tip are both in front of the camera. */
  inFront: boolean;
  /** Its tip lands far enough outside the Sun to see which way it points, or it runs off past the camera. */
  drawn: boolean;
  /** Drawn, with its tip and its head in front of the camera, so a label can be placed by it. */
  labelled: boolean;
}

/** A world point to CSS pixels, with its normalized depth: above 1 is behind the camera. */
export type Project = (p: Vec3) => { x: number; y: number; z: number };

/**
 * Where `arrow` lands on screen; `headRadius` is how far its head reaches either
 * side of it, in world units, and `sun` is the Sun on screen: an arrow
 * pointing toward or away from the camera lands on it, where what shows of it
 * reads as part of the Sun, or its head as an unlabelled body.
 */
export function velocityArrowOnScreen(arrow: VelocityArrow, headRadius: number, project: Project, sun: ScreenDisc): VelocityArrowOnScreen {
  const { tip, dir, headLength } = arrow;
  const along = (t: number): Vec3 => [tip[0] - dir[0] * t, tip[1] - dir[1] * t, tip[2] - dir[2] * t];
  const s = project(arrow.start);
  const t = project(tip);
  const b = project(along(headLength));
  const k = project(along(headLength * 4));
  const point = (p: { x: number; y: number }) => ({ x: p.x, y: p.y });
  const inFront = s.z <= 1 && t.z <= 1;
  // Exact side-on, and smaller as the arrow turns toward the camera, which the label's gap covers at ordinary zoom.
  const clearPx = (Math.hypot(t.x - k.x, t.y - k.y) * headRadius) / (headLength * 4);
  const outside = sun.r > 0 ? Math.hypot(t.x - sun.x, t.y - sun.y) - sun.r : Math.hypot(t.x - s.x, t.y - s.y);
  const drawn = !inFront || outside >= MIN_DRAWN_ARROW_PX;
  return {
    start: point(s),
    tip: point(t),
    base: point(b),
    back: point(k),
    clearPx,
    depth: t.z,
    inFront,
    drawn,
    labelled: drawn && t.z <= 1 && b.z <= 1 && k.z <= 1,
  };
}

/**
 * Whether `a` is drawn: only while it's named, so no coloured line is left
 * unexplained. `named` is whether its label shows this frame. It's drawn
 * unnamed only where no label could name it: with labels off (`labelsOn`
 * false), or with its head unseen, behind the camera, outside `view` (the
 * canvas above the control bar) or under one of `panels`.
 */
export function velocityArrowShown(
  a: VelocityArrowOnScreen,
  named: boolean,
  labelsOn: boolean,
  view: ScreenRect,
  panels: readonly ScreenRect[],
): boolean {
  if (!a.drawn) return false;
  if (named || !labelsOn || !a.labelled) return true;
  const x = (a.tip.x + a.base.x) / 2;
  const y = (a.tip.y + a.base.y) / 2;
  if (x < view.left || x > view.right || y < view.top || y > view.bottom) return true;
  return panels.some((r) => x > r.left && x < r.right && y > r.top && y < r.bottom);
}

/** `opacity` a step of `dt` seconds nearer 1 when `shown`, or 0 when not. */
export function fadeToward(opacity: number, shown: boolean, dt: number): number {
  return shown ? Math.min(1, opacity + dt / ARROW_FADE_IN_SECONDS) : Math.max(0, opacity - dt / ARROW_FADE_OUT_SECONDS);
}

/** The arrow's direction on screen, a unit vector; straight up when it points at the camera. */
function direction(a: VelocityArrowOnScreen): ScreenPoint {
  const dx = a.tip.x - a.back.x;
  const dy = a.tip.y - a.back.y;
  const len = Math.hypot(dx, dy);
  return len < 0.5 ? { x: 0, y: -1 } : { x: dx / len, y: dy / len };
}

/** The arrow's head on screen: its tip and the two ends of its base. */
export function headCorners(a: VelocityArrowOnScreen): [ScreenPoint, ScreenPoint, ScreenPoint] {
  const d = direction(a);
  const r = a.clearPx;
  return [a.tip, { x: a.base.x - d.y * r, y: a.base.y + d.x * r }, { x: a.base.x + d.y * r, y: a.base.y - d.x * r }];
}

/** The arrow's shaft on screen, from the Sun to its head. */
function shaftSegment(a: VelocityArrowOnScreen): ScreenSegment {
  return { x1: a.start.x, y1: a.start.y, x2: a.base.x, y2: a.base.y, r: SHAFT_HALF_PX };
}

/** How far the point (px, py) is from the box centred on (x, y), `hw` and `hh` from its centre to its sides. */
function pointToBox(px: number, py: number, x: number, y: number, hw: number, hh: number): number {
  return Math.hypot(Math.max(Math.abs(px - x) - hw, 0), Math.max(Math.abs(py - y) - hh, 0));
}

function pointToSegment(px: number, py: number, p: ScreenPoint, q: ScreenPoint): number {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.min(1, Math.max(0, ((px - p.x) * dx + (py - p.y) * dy) / len2)) : 0;
  return Math.hypot(px - p.x - t * dx, py - p.y - t * dy);
}

const edge: ScreenSegment = { x1: 0, y1: 0, x2: 0, y2: 0, r: 0 };

/** How far the segment from `p` to `q` is from the box centred on (x, y): 0 when they cross. */
function segmentToBox(p: ScreenPoint, q: ScreenPoint, x: number, y: number, hw: number, hh: number): number {
  edge.x1 = p.x;
  edge.y1 = p.y;
  edge.x2 = q.x;
  edge.y2 = q.y;
  if (segmentTouches(edge, x, y, hw * 2, hh * 2, 0)) return 0;
  return Math.min(
    pointToBox(p.x, p.y, x, y, hw, hh),
    pointToBox(q.x, q.y, x, y, hw, hh),
    pointToSegment(x - hw, y - hh, p, q),
    pointToSegment(x + hw, y - hh, p, q),
    pointToSegment(x - hw, y + hh, p, q),
    pointToSegment(x + hw, y + hh, p, q),
  );
}

/** How far the box centred on (x, y) is from the head with `corners`, along its outline. */
export function boxToHead(x: number, y: number, hw: number, hh: number, corners: readonly ScreenPoint[]): number {
  return Math.min(
    segmentToBox(corners[0], corners[1], x, y, hw, hh),
    segmentToBox(corners[1], corners[2], x, y, hw, hh),
    segmentToBox(corners[2], corners[0], x, y, hw, hh),
  );
}

/** What a velocity label carries from one frame to the next during playback: the spot it holds, if any, or how long it has been hidden. */
export interface VelocityLabelHold {
  /** The spot's ring, or -1 when it holds none. */
  ring: number;
  step: number;
  /** Which side of the arrow, against its direction on screen turned a quarter-turn anticlockwise, so it holds as the arrow turns. */
  side: number;
  /** While it holds no spot, how long since it lost the one it held (`cover`), in seconds of playback; Infinity when it hasn't. */
  hiddenFor: number;
  /** The spot it holds is to be checked against what's ahead (`recheckHolds`). */
  recheck: boolean;
}

export const newHold = (): VelocityLabelHold => ({ ring: -1, step: 0, side: 1, hiddenFor: Infinity, recheck: false });

/** Takes the label's spot away, as something covers it or its arrow's head, or a check finds they won't stay clear, for `MIN_HIDDEN_SECONDS` at the least. */
function cover(hold: VelocityLabelHold) {
  hold.ring = -1;
  hold.hiddenFor = 0;
  hold.recheck = false;
}

/**
 * Has every label shown checked against what's ahead when next placed, as
 * playback starts or its speed changes: it keeps its spot, where it is, only
 * if that and its arrow's head will stay clear, like one hidden, and is
 * otherwise hidden as one covered is. So what's drawn while playing doesn't
 * depend on what was drawn while paused, or at another speed, and no label
 * moves as Play is pressed. While nothing ahead can be told (the camera is
 * moving), the check waits, and the label keeps its spot.
 */
export function recheckHolds(holds: readonly VelocityLabelHold[]): void {
  for (const hold of holds) hold.recheck = hold.ring >= 0;
}

/** Tells when playback starts or its speed changes: the moments `recheckHolds` is for. */
export class PlaybackWatch {
  private playing = false;
  private speed = NaN;

  /** Whether playback, now `playing` at `speed`, has just started or changed speed. */
  update(playing: boolean, speed: number): boolean {
    const changed = playing && (!this.playing || speed !== this.speed);
    this.playing = playing;
    this.speed = speed;
    return changed;
  }
}

/**
 * What moves over a stretch of the playback to come: everywhere each body
 * label, and the sphere of Earth and of each planet shown, will be during it. A box with its left past its
 * right, or a disc of radius 0 or less, stands for nothing.
 */
export interface VelocityLabelAhead {
  /** The body labels, already grown by the clearance a velocity label keeps from them. */
  obstacles: readonly ScreenRect[];
  /** The body labels that won't be faded, as drawn: an arrowhead under one can't be seen. */
  covering: readonly ScreenRect[];
  /** Earth's sphere, then each planet's, with Jupiter's band and Saturn's rings. */
  discs: readonly ScreenDisc[];
  /** Earth's sphere, the one an arrowhead is hidden behind (see `VelocityLabelScene.coveringDiscs`). */
  coveringDiscs: readonly ScreenDisc[];
}

/** What a velocity label keeps clear of, besides the edges of its area and the arrows. */
export interface VelocityLabelAvoid {
  /** Panels and labels, already grown by the clearance the label keeps from them. */
  obstacles: readonly ScreenRect[];
  /** The bodies' spheres on screen (the planets' with Jupiter's band and Saturn's rings); a radius of 0 or less means it's not on screen. */
  discs?: readonly ScreenDisc[];
  /** The playback to come, stretch by stretch, out to `LOOK_AHEAD_SECONDS`: during playback a label takes a spot only if it's clear through them all. */
  ahead?: readonly VelocityLabelAhead[];
  /** Nothing ahead can be told (the camera is moving), so during playback a label takes no spot. */
  unsettled?: boolean;
  /** Spots other labels hold, grown by the clearance: a label takes no spot over one, so one coming back never pushes another out. */
  reserved?: readonly ScreenRect[];
}

/**
 * The centre for arrow `i`'s label, a `width` × `height` box: the nearest of
 * the spots tried around its head that's inside `area`, clear of `avoid` and
 * of every drawn arrow, and clearly nearer its own head than any other; or
 * null when there's none. Spots go round the head in rings, each farther out,
 * starting straight past the tip and stepping round either side toward the Sun,
 * on the side away from the nearest other head first (the upper side when that's
 * a tie), out to `labelReach`. With `hold`, while `playing`, the label never
 * moves: it keeps the spot it holds for as long as that's clear, whatever nearer
 * one opens, and is hidden once it's covered (or, when `hold.recheck` asks, once
 * it won't stay clear), for `MIN_HIDDEN_SECONDS` at the
 * least, counting `dt` seconds a frame. Hidden, it takes the nearest spot only
 * if `avoid.ahead` says that will stay clear, so it never shows for a moment
 * between two bodies passing. Paused, it goes straight to the nearest spot, so
 * it follows the camera as that turns.
 */
export function velocityLabelCentre(
  arrows: readonly VelocityArrowOnScreen[],
  i: number,
  width: number,
  height: number,
  area: ScreenRect,
  avoid: VelocityLabelAvoid,
  hold?: VelocityLabelHold,
  dt = 0,
  playing = true,
): ScreenPoint | null {
  const a = arrows[i];
  const hw = width / 2;
  const hh = height / 2;
  const { x: dx, y: dy } = direction(a);
  // Across the arrow, toward the top of the screen (for an upright arrow, the left).
  let nx = dy;
  let ny = -dx;
  // Holds store a side against (dy, −dx), which doesn't flip as the arrow turns through upright.
  let flip = 1;
  if (ny > 0 || (ny === 0 && nx > 0)) {
    nx = -nx;
    ny = -ny;
    flip = -1;
  }
  const cx = (a.tip.x + a.base.x) / 2;
  const cy = (a.tip.y + a.base.y) / 2;
  const headHalf = Math.hypot(a.tip.x - a.base.x, a.tip.y - a.base.y) / 2;
  const own = headCorners(a);
  const otherHeads: ScreenPoint[][] = [];
  const shafts: ScreenSegment[] = [];
  for (let j = 0; j < arrows.length; j++) {
    // Whatever of an arrow is behind the camera lands on screen as nonsense, so it's no obstacle.
    if (!arrows[j].drawn) continue;
    if (arrows[j].inFront) shafts.push(shaftSegment(arrows[j]));
    if (j !== i && arrows[j].labelled) otherHeads.push(headCorners(arrows[j]));
  }
  const { obstacles, discs = [] } = avoid;
  const lookAhead = playing && hold !== undefined;
  const ahead = lookAhead ? (avoid.ahead ?? []) : [];
  const reserved = lookAhead ? (avoid.reserved ?? []) : [];
  const unsettled = lookAhead && avoid.unsettled === true;
  const nearestOther = (x: number, y: number) => {
    let best = Infinity;
    for (const h of otherHeads) best = Math.min(best, boxToHead(x, y, hw, hh, h));
    return best;
  };
  const offBoxes = (boxes: readonly ScreenRect[], x: number, y: number) =>
    boxes.every((r) => x + hw <= r.left || x - hw >= r.right || y + hh <= r.top || y - hh >= r.bottom);
  const offDiscs = (ds: readonly ScreenDisc[], x: number, y: number) =>
    ds.every((d) => !(d.r > 0) || pointToBox(d.x, d.y, x, y, hw, hh) >= d.r + VELOCITY_CLEARANCE_PX);
  /** Whether a spot that fits now may be taken: during playback, only one that will stay clear and that no other label holds. */
  const stays = (x: number, y: number) =>
    !unsettled && offBoxes(reserved, x, y) && ahead.every((m) => offBoxes(m.obstacles, x, y) && offDiscs(m.discs, x, y));
  const fits = (x: number, y: number) =>
    x - hw >= area.left &&
    x + hw <= area.right &&
    y - hh >= area.top &&
    y + hh <= area.bottom &&
    offBoxes(obstacles, x, y) &&
    offDiscs(discs, x, y) &&
    shafts.every((s) => !segmentTouches(s, x, y, width, height, VELOCITY_CLEARANCE_PX)) &&
    clearlyNearer(boxToHead(x, y, hw, hh, own), nearestOther(x, y));
  const spot = { x: 0, y: 0 };
  const spotAt = (ring: number, step: number, side: number) => {
    const angle = (step * Math.PI) / STEPS;
    const ux = Math.cos(angle) * dx + side * Math.sin(angle) * nx;
    const uy = Math.cos(angle) * dy + side * Math.sin(angle) * ny;
    // How far the head and the label reach toward each other along u, so they're kept the gap apart on it.
    const reach =
      Math.abs(ux * dx + uy * dy) * headHalf +
      Math.abs(ux * nx + uy * ny) * a.clearPx +
      Math.abs(ux) * hw +
      Math.abs(uy) * hh +
      LABEL_GAP_PX +
      (ring * height) / 2;
    spot.x = cx + ux * reach;
    spot.y = cy + uy * reach;
    return spot;
  };

  if (hold && playing) {
    if (hold.ring >= 0) {
      const held = spotAt(hold.ring, hold.step, hold.side * flip);
      if (!fits(held.x, held.y)) {
        cover(hold);
        return null;
      }
      // What's ahead can't be told yet: the check waits, and the label with it.
      if (hold.recheck && unsettled) return { x: held.x, y: held.y };
      const kept = !hold.recheck || stays(held.x, held.y);
      hold.recheck = false;
      if (kept) return { x: held.x, y: held.y };
      cover(hold);
      return null;
    }
    hold.hiddenFor += dt;
    if (hold.hiddenFor < MIN_HIDDEN_SECONDS) return null;
  }

  // The nearest spot that fits and, during playback, will stay clear.
  let best: { ring: number; step: number; side: number; x: number; y: number } | null = null;
  for (let ring = 0; ring < RINGS && !best; ring++) {
    for (let step = 0; step <= STEPS && !best; step++) {
      let foundFrom = -Infinity;
      for (const side of step === 0 || step === STEPS ? [1] : [1, -1]) {
        const { x, y } = spotAt(ring, step, side);
        if (!fits(x, y) || !stays(x, y)) continue;
        const from = nearestOther(x, y);
        if (from > foundFrom + 0.5) {
          best = { ring, step, side, x, y };
          foundFrom = from;
        }
      }
    }
  }
  if (!hold) return best && { x: best.x, y: best.y };

  hold.recheck = false;
  hold.ring = best ? best.ring : -1;
  if (!best) return null;
  hold.step = best.step;
  hold.side = best.side * flip;
  return { x: best.x, y: best.y };
}

/** What `placeVelocityLabels` places the labels clear of, besides the arrows. */
export interface VelocityLabelScene {
  /** Where labels may go. */
  area: ScreenRect;
  /** Panels and the body labels shown, already grown by `VELOCITY_CLEARANCE_PX`. */
  obstacles: readonly ScreenRect[];
  /** The bodies' spheres on screen, the planets' with Jupiter's band and Saturn's rings. */
  discs?: readonly ScreenDisc[];
  /** The body labels shown and not faded, as drawn over the canvas: an arrowhead under one can't be seen, so its arrow goes unlabelled. */
  covering?: readonly ScreenRect[];
  /** Bodies' discs on screen that hide an arrowhead behind them, or that it would be taken for part of. */
  coveringDiscs?: readonly ScreenDisc[];
  /** The playback to come (see `VelocityLabelAvoid.ahead`): a hidden label shows only if its arrow's head, too, will stay uncovered through it. */
  ahead?: readonly VelocityLabelAhead[];
  /** Nothing ahead can be told (see `VelocityLabelAvoid.unsettled`). */
  unsettled?: boolean;
}

const under = (boxes: readonly ScreenRect[], x: number, y: number) => boxes.some((r) => x > r.left && x < r.right && y > r.top && y < r.bottom);
const behind = (discs: readonly ScreenDisc[], x: number, y: number) => discs.some((d) => d.r > 0 && Math.hypot(x - d.x, y - d.y) < d.r);

/**
 * Places each velocity arrow's label by its own head (see `velocityLabelCentre`),
 * longest arrow first, each keeping clear of those already placed, so neighbours
 * stack rather than fade. A label with no clear spot is hidden, as is one whose
 * arrow isn't drawn, points behind the camera, or has its head under a body label that isn't faded or behind a disc.
 * An arrow whose label has no clear spot, or whose head is covered, goes with its label
 * (`velocityArrowShown`), though it still counts as an obstacle here, so hiding one arrow
 * never brings another back.
 * `labels[i]` is arrow `i`'s, as it was left last frame, and `holds[i]`, when given, what
 * it carries between frames (see `velocityLabelCentre`). With holds, while `playing`, a
 * hidden label shows only where `scene.ahead` says its spot and its arrow's head will
 * stay clear, never over a spot another label holds, and no sooner than `MIN_HIDDEN_SECONDS`
 * after it or its head was covered; and one `recheckHolds` marked stays only if they will.
 */
export function placeVelocityLabels(
  arrows: readonly VelocityArrowOnScreen[],
  labels: readonly (LabelBox | undefined)[],
  longestFirst: readonly number[],
  scene: VelocityLabelScene,
  show: boolean,
  holds?: readonly VelocityLabelHold[],
  dt = 0,
  playing = true,
): void {
  const obstacles = [...scene.obstacles];
  const ahead = scene.ahead ?? [];
  // Where each label still holding a spot was left: placed, it joins the obstacles instead.
  const held = new Map<number, ScreenRect>();
  if (playing && holds) {
    for (const i of longestFirst) {
      const label = labels[i];
      if (label?.shown && (holds[i]?.ring ?? -1) >= 0) held.set(i, grownBox(label, VELOCITY_CLEARANCE_PX));
    }
  }
  for (const i of longestFirst) {
    const label = labels[i];
    if (!label) continue;
    const arrow = arrows[i];
    const hold = holds?.[i];
    held.delete(i);
    label.depth = arrow.depth;
    const hx = (arrow.tip.x + arrow.base.x) / 2;
    const hy = (arrow.tip.y + arrow.base.y) / 2;
    const covered = under(scene.covering ?? [], hx, hy) || behind(scene.coveringDiscs ?? [], hx, hy);
    // Hidden during playback, it waits for a head that will stay uncovered, as for a spot that will stay clear;
    // and one being checked as playback starts is hidden unless its head will.
    const waiting = playing && hold !== undefined && hold.ring < 0;
    const checked = waiting || (playing && hold !== undefined && hold.recheck && !scene.unsettled);
    const soonCovered = checked && ahead.some((m) => under(m.covering, hx, hy) || behind(m.coveringDiscs, hx, hy));
    let at: ScreenPoint | null = null;
    if (!show || !arrow.labelled) {
      if (hold) Object.assign(hold, newHold());
    } else if (covered || soonCovered) {
      // Something passing over its head, like its spot being covered.
      if (hold && waiting) hold.hiddenFor += dt;
      else if (hold) cover(hold);
    } else {
      const avoid = { obstacles, discs: scene.discs, ahead, unsettled: scene.unsettled, reserved: [...held.values()] };
      at = velocityLabelCentre(arrows, i, label.width, label.height, scene.area, avoid, hold, dt, playing);
    }
    label.shown = at !== null;
    if (!at) continue;
    label.x = at.x;
    label.y = at.y;
    obstacles.push(grownBox(label, VELOCITY_CLEARANCE_PX));
  }
}

/** The box of `label`, grown by `by` on every side. */
export function grownBox({ x, y, width, height }: { x: number; y: number; width: number; height: number }, by: number): ScreenRect {
  return { left: x - width / 2 - by, top: y - height / 2 - by, right: x + width / 2 + by, bottom: y + height / 2 + by };
}
