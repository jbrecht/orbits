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

/** A label sliding to a new place, and that place. */
export interface PlacedLabel {
  box: LabelBox;
  at: { x: number; y: number };
}

/**
 * `fadeOverlappingLabels`, judging each of `placed` where it was placed rather
 * than where it's drawn on its way there, so a label sliding past others
 * doesn't blink them.
 */
export function fadeFromPlaced(boxes: LabelBox[], discs: readonly RankedDisc[], placed: readonly PlacedLabel[], gapPx = 2): void {
  for (const p of placed) swapPlace(p);
  fadeOverlappingLabels(boxes, gapPx, discs);
  for (const p of placed) swapPlace(p);
}

function swapPlace({ box, at }: PlacedLabel) {
  const { x, y } = box;
  box.x = at.x;
  box.y = at.y;
  at.x = x;
  at.y = y;
}

/** Whether `d` comes within `gapPx` of the box centred on (x, y). */
function discTouches(d: ScreenDisc, x: number, y: number, width: number, height: number, gapPx: number): boolean {
  if (d.r <= 0) return false;
  const dx = Math.max(Math.abs(d.x - x) - width / 2, 0);
  const dy = Math.max(Math.abs(d.y - y) - height / 2, 0);
  return dx * dx + dy * dy < (d.r + gapPx) * (d.r + gapPx);
}

/** Whether a box centred on (x, y) overlaps any of `rects`, which already carry the clearance kept from them. */
function onRect(rects: readonly ScreenRect[], x: number, y: number, w: number, h: number) {
  return rects.some((r) => x + w / 2 > r.left && x - w / 2 < r.right && y + h / 2 > r.top && y - h / 2 < r.bottom);
}

/** Whether a box centred on (x, y) comes within `gapPx` of the box centred on (bx, by). */
function boxesTouch(x: number, y: number, w: number, h: number, bx: number, by: number, bw: number, bh: number, gapPx: number) {
  return Math.abs(x - bx) * 2 < w + bw + 2 * gapPx && Math.abs(y - by) * 2 < h + bh + 2 * gapPx;
}

/** What `placeSunAndEarthLabels` carries from one frame to the next. */
export interface SunEarthLabelState {
  /** Earth's orbit is small on screen, so the two labels sit above and below it as one cluster. */
  cluster: boolean;
  /** In a cluster, Earth's label is below the Sun's rather than above the orbit, to keep off a panel. */
  clusterBelow: boolean;
  /** The spot Earth's label last stepped to off the Sun (see `placeSunAndEarthLabels`), or -1. */
  spot: number;
  /** How long, in seconds, Earth's label has been at `spot`. */
  spotAge: number;
  /** The spot the Sun's label last stepped to out from under Earth (see `placeSunAndEarthLabels`), or -1 while it's in its own place. */
  sunSpot: number;
}

/**
 * Where the Sun's and Earth's discs will be on screen a moment from now, the camera staying put. The Sun's label is
 * taken to stay where it is, though it may step aside meanwhile.
 */
export interface SunEarthAhead {
  /** How far ahead, in seconds. */
  seconds: number;
  sun: ScreenDisc;
  earth: ScreenDisc;
}

/** A line on screen, in CSS pixels, that the Sun's label keeps `r` clear of when it steps aside. An `r` below 0 means it isn't on screen. */
export interface ScreenSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  r: number;
}

/** Which side of the Sun a `SunEarthLabelState.sunSpot` puts its label on: its own place below, above, or left. */
export function sunSpotSide(sunSpot: number): "below" | "above" | "left" {
  return sunSpot < 0 ? "below" : sunSpot === SUN_SPOT_LEFT ? "left" : "above";
}

/** Earth's orbit leaves the cluster once it's this much larger than the size that makes one. */
const CLUSTER_EXIT = 1.25;
/** How long, in seconds, Earth's label holds a spot off the Sun while it stays clear, so it doesn't hop from spot to spot as Earth passes. */
const MIN_SPOT_SECONDS = 0.4;
/**
 * How far ahead Earth's label looks when it chooses a spot off the Sun (see `placeSunAndEarthLabels`): as far as Earth
 * goes in this many seconds at 1×, so a slower or faster playback looks ahead for longer or shorter. And how many
 * moments, evenly spaced through that time, the caller gives it.
 */
export const LOOK_AHEAD_SECONDS = 1.2;
export const LOOK_AHEAD_SAMPLES = 12;
/** How long, in seconds, a spot Earth's label steps to must stay clear, when one does. */
const STAY_SECONDS = 0.3;
/** How far, edge to edge, Earth's label may wait from Earth's disc at a spot off the Sun, when a spot that near is clear: about its own width. */
export const MAX_REACH_PX = 56;
/** The Sun's label tries this many places either side of straight above the Sun, each an eighth of its width farther along. */
const SUN_SHIFTS = 12;
/** The Sun's label's last resort: left of the Sun. Never right, where its path and arrow are. */
const SUN_SPOT_LEFT = 2 * SUN_SHIFTS + 1;

/** The Sun, Earth and their labels' places at one moment, for `placeSunAndEarthLabels`. */
interface SunEarthPlaces {
  sun: ScreenDisc;
  earth: ScreenDisc;
  /** The centre of the Sun's label's own place, and where it is. */
  sunHomeX: number;
  sunHomeY: number;
  sunAtX: number;
  sunAtY: number;
  /** The centre of Earth's label's own place. */
  earthHomeX: number;
  earthHomeY: number;
}

const newPlaces = (): SunEarthPlaces => ({
  sun: { x: 0, y: 0, r: 0 },
  earth: { x: 0, y: 0, r: 0 },
  sunHomeX: 0,
  sunHomeY: 0,
  sunAtX: 0,
  sunAtY: 0,
  earthHomeX: 0,
  earthHomeY: 0,
});

// Scratch for `placeSunAndEarthLabels`, which runs every frame: the places now
// and at a moment ahead, the bounds (left, top, right, bottom) of the Sun's
// disc, the Sun's label, Earth's disc and all three together, and the spot
// being tried.
const placesNow = newPlaces();
const placesAhead = newPlaces();
const shapes = new Float64Array(16);
const spot = { x: 0, y: 0 };
/** How much a spot just clear of a shape may round into it and still count as clear. */
const CLEAR_TOLERANCE_PX = 0.01;

/**
 * Places the Sun's and Earth's labels so neither covers the Sun's disc, its
 * label or Earth. `sun` and `earth` come in centred on their world anchors
 * (the Sun's below it, Earth's above it) and go out centred where they're
 * drawn. `ring` is the box around the ring of Earth's orbit on screen, or null
 * when it isn't wholly in front of the camera.
 *
 * - While Earth's orbit is small on screen, reaching no farther from the Sun
 *   than both labels stacked, so that Earth's label couldn't sit beside Earth
 *   clear of the Sun's label, the two labels sit as one cluster: Earth's
 *   centred above the ring and the Sun's disc, the Sun's below them, so
 *   neither moves as Earth goes round. The cluster ends once the orbit is a
 *   quarter larger than that. Where Earth's label above would touch one of
 *   `obstacles`, it goes below the Sun's label instead, if that's clear and
 *   inside `area` (`state.clusterBelow`).
 * - Otherwise each label keeps at least `gapPx` clear of its own body's disc,
 *   moving only along y, and Earth's label, where it would still cover the
 *   Sun's disc or label, moves to the nearest spot just past a side of the
 *   Sun's disc, the Sun's label, Earth's disc or all three together that is
 *   clear of all three and of `obstacles`, and inside `area`, above winning a
 *   tie. It goes back to its own place once that's clear (unless last frame's
 *   spot, `state.spot`, is within half its height of it). It keeps a spot
 *   while that stays clear for at least `MIN_SPOT_SECONDS` (`dt` is the time
 *   since the last frame), even over going back, and after that until another
 *   is nearer by more than half its height. While any spot within
 *   `MAX_REACH_PX` of Earth's disc, edge to edge, is clear, it takes and keeps
 *   only spots that near. With no spot clear it stays put, and wins the
 *   overlap as Earth's label always does.
 * - `ahead` is where the Sun and Earth will be at moments ahead, in order, as
 *   far as Earth goes in `LOOK_AHEAD_SECONDS` at 1× (up to the first with
 *   either behind the camera). With it, Earth's label moves once, not twice,
 *   as Earth passes the Sun, where it can do so without waiting more than
 *   `MAX_REACH_PX` from Earth. A spot is final when it stays clear and that
 *   near until the last moment before its own place clears (or through all
 *   the moments), and the target is the spot nearest its own place then. It
 *   steps to a final spot when there is one, else to one that stays clear and
 *   near for `STAY_SECONDS`, else to any; among those, to the nearest its own
 *   place now and then together, but to the target when the target is final,
 *   and while it isn't, it keeps a spot that stays clear and near rather than
 *   move there by way of another. It leaves a spot that isn't final for a
 *   final one no more than half its height farther, keeps its spot while its
 *   own place will clear within `STAY_SECONDS`, and goes back early only to a
 *   place that stays clear that long.
 * - The Sun's label, when Earth's disc comes within `gapPx` of its own place,
 *   steps to above the Sun (`state.sunSpot`), so Earth doesn't fade it: straight
 *   above, or the nearest place along from there (left winning a tie), or left
 *   of the Sun, that is inside `area` and clear of Earth's disc, Earth's label
 *   in its own place, and each of `avoid` and `obstacles`. It stays at that
 *   spot until it's no longer clear, as when Earth comes round to it half an
 *   orbit later, and then goes back to its own place, or to another spot while
 *   Earth is still on that: so it moves twice an orbit, however fast Earth
 *   goes round, rather than out and straight back. With no spot clear it
 *   stays in its own place, and the caller starts it there again by setting
 *   `state.sunSpot` to -1.
 *   Earth's label keeps off the Sun's label's own place as well as where it
 *   is, so it never takes the place the Sun's label left.
 */
export function placeSunAndEarthLabels(
  sun: LabelBox,
  earth: LabelBox,
  sunDisc: ScreenDisc,
  earthDisc: ScreenDisc,
  ring: ScreenRect | null,
  area: ScreenRect,
  state: SunEarthLabelState,
  dt: number,
  gapPx = 3,
  avoid: readonly ScreenSegment[] = [],
  ahead: readonly SunEarthAhead[] = [],
  obstacles: readonly ScreenRect[] = [],
): void {
  const both = sun.shown && earth.shown && sunDisc.r > 0 && earthDisc.r > 0;
  if (both && ring) {
    const size = sun.height + earth.height + 2 * gapPx;
    const reach = Math.max(ring.right - ring.left, ring.bottom - ring.top) / 2;
    state.cluster = reach < (state.cluster ? size * CLUSTER_EXIT : size);
  } else {
    state.cluster = false;
  }
  state.clusterBelow &&= state.cluster;
  if (state.cluster) {
    state.spot = -1;
    state.spotAge = 0;
    state.sunSpot = -1;
    const top = Math.min(sunDisc.y - sunDisc.r, ring!.top - earthDisc.r);
    const bottom = Math.max(sunDisc.y + sunDisc.r, ring!.bottom + earthDisc.r);
    sun.x = sunDisc.x;
    sun.y = Math.max(sun.y, bottom + gapPx + sun.height / 2);
    earth.x = sunDisc.x;
    earth.y = top - gapPx - earth.height / 2;
    state.clusterBelow = false;
    if (onRect(obstacles, earth.x, earth.y, earth.width, earth.height)) {
      const below = sun.y + sun.height / 2 + gapPx + earth.height / 2;
      if (below + earth.height / 2 <= area.bottom && !onRect(obstacles, earth.x, below, earth.width, earth.height)) {
        earth.y = below;
        state.clusterBelow = true;
      }
    }
    return;
  }
  // The anchors' offsets from their bodies, which grow and shrink with them.
  const sunDx = sun.x - sunDisc.x;
  const sunDrop = sun.y - sunDisc.y;
  const earthDx = earth.x - earthDisc.x;
  const earthLift = earthDisc.y - earth.y;
  sun.y = sunDisc.y + Math.max(sunDrop, Math.max(sunDisc.r, 0) + gapPx + sun.height / 2);
  earth.y = earthDisc.y - Math.max(earthLift, Math.max(earthDisc.r, 0) + gapPx + earth.height / 2);
  if (!both) {
    state.spot = -1;
    state.spotAge = 0;
    state.sunSpot = -1;
    return;
  }

  const w = earth.width;
  const h = earth.height;
  placeSunLabel(sun, earth, sunDisc, earthDisc, area, state, gapPx, avoid, obstacles);
  const away = state.sunSpot >= 0;
  // Sets `p` to the places for the Sun's and Earth's discs `s` and `e`, and `shapes` to their bounds.
  const placesAt = (p: SunEarthPlaces, s: ScreenDisc, e: ScreenDisc) => {
    const sunScale = sunDisc.r > 0 ? s.r / sunDisc.r : 1;
    const earthScale = earthDisc.r > 0 ? e.r / earthDisc.r : 1;
    copyDisc(p.sun, s);
    copyDisc(p.earth, e);
    p.sunHomeX = s.x + sunDx * sunScale;
    p.sunHomeY = s.y + Math.max(sunDrop * sunScale, Math.max(s.r, 0) + gapPx + sun.height / 2);
    p.earthHomeX = e.x + earthDx * earthScale;
    p.earthHomeY = e.y - Math.max(earthLift * earthScale, Math.max(e.r, 0) + gapPx + h / 2);
    if (away) {
      sunSpotAt(state.sunSpot, sun, s, gapPx);
      p.sunAtX = spot.x;
      p.sunAtY = spot.y;
    }
    setShape(0, s.x - s.r, s.y - s.r, s.x + s.r, s.y + s.r);
    setShape(1, p.sunHomeX - sun.width / 2, p.sunHomeY - sun.height / 2, p.sunHomeX + sun.width / 2, p.sunHomeY + sun.height / 2);
    setShape(2, e.x - e.r, e.y - e.r, e.x + e.r, e.y + e.r);
    setShape(
      3,
      Math.min(shapes[0], shapes[4], shapes[8]),
      Math.min(shapes[1], shapes[5], shapes[9]),
      Math.max(shapes[2], shapes[6], shapes[10]),
      Math.max(shapes[3], shapes[7], shapes[11]),
    );
  };
  // Whether Earth's label centred on (x, y), with `tolerance` taken off the gap, is clear of the Sun's disc, its label
  // (where it is, and its own place) and Earth's disc.
  const clearAt = (p: SunEarthPlaces, x: number, y: number, tolerance: number) =>
    !discTouches(p.sun, x, y, w, h, gapPx - tolerance) &&
    !boxesTouch(x, y, w, h, p.sunHomeX, p.sunHomeY, sun.width, sun.height, gapPx - tolerance) &&
    !(away && boxesTouch(x, y, w, h, p.sunAtX, p.sunAtY, sun.width, sun.height, gapPx - tolerance)) &&
    !discTouches(p.earth, x, y, w, h, gapPx - tolerance);
  // Whether spot i is inside the area and clear, for the places `shapes` was last set for; leaves it in `spot`.
  const usableIn = (p: SunEarthPlaces, i: number) => {
    spotPast(i, p.earthHomeX, p.earthHomeY, w, h, gapPx);
    return (
      spot.x - w / 2 >= area.left &&
      spot.x + w / 2 <= area.right &&
      spot.y - h / 2 >= area.top &&
      spot.y + h / 2 <= area.bottom &&
      !onRect(obstacles, spot.x, spot.y, w, h) &&
      clearAt(p, spot.x, spot.y, CLEAR_TOLERANCE_PX)
    );
  };

  // The moments ahead up to the first with the Sun or Earth behind the camera, and how many of them fall within
  // `STAY_SECONDS`: at least the first, so a slow playback, whose moments are farther apart, still looks that far.
  let n = 0;
  while (n < ahead.length && ahead[n].sun.r > 0 && ahead[n].earth.r > 0) n++;
  let soon = Math.min(n, 1);
  while (soon < n && ahead[soon].seconds <= STAY_SECONDS + 1e-9) soon++;
  // Whether Earth's label's own place stays clear through the moments soon, and the first moment at which it's clear,
  // or -1.
  let homeLasts = true;
  let homeClears = -1;
  for (let k = 0; k < n; k++) {
    placesAt(placesAhead, ahead[k].sun, ahead[k].earth);
    const clear = clearAt(placesAhead, placesAhead.earthHomeX, placesAhead.earthHomeY, CLEAR_TOLERANCE_PX);
    if (k < soon) homeLasts &&= clear;
    if (clear && homeClears < 0) homeClears = k;
  }
  // A spot is final when it stays clear until the label can go back to its own place (or for all the moments ahead),
  // and for `STAY_SECONDS` at least, so moving there is the label's last move before it goes back.
  const finalAfter = homeClears >= 0 ? Math.max(homeClears, soon) : n;
  // The last moment before the label can go back to its own place, or the last moment; -1 with none.
  const judgedAt = (homeClears >= 0 ? homeClears : n) - 1;
  // Whether Earth's label centred on `spot` is within `MAX_REACH_PX` of Earth's disc in `p`, edge to edge; always,
  // while no spot that near is clear now.
  let reachApplies = false;
  const nearEarth = (p: SunEarthPlaces) => {
    if (!reachApplies) return true;
    const dx = Math.max(Math.abs(p.earth.x - spot.x) - w / 2, 0);
    const dy = Math.max(Math.abs(p.earth.y - spot.y) - h / 2, 0);
    return Math.hypot(dx, dy) - p.earth.r <= MAX_REACH_PX;
  };

  placesAt(placesNow, sunDisc, earthDisc);
  const fromX = placesNow.earthHomeX;
  const fromY = placesNow.earthHomeY;
  reachApplies = true;
  let nearSpot = false;
  for (let i = 0; i < 16 && !nearSpot; i++) nearSpot = usableIn(placesNow, i) && nearEarth(placesNow);
  reachApplies = nearSpot;
  // Spot i's standing: 2 when it's final, 1 when it stays clear for `STAY_SECONDS`, 0 when it's clear only now, -1
  // when it isn't clear now. While some spot within `MAX_REACH_PX` of Earth is clear, a spot counts as clear at a
  // moment only while it's that near, except that one too far now is still 0. And how far it is from the label's own
  // place, now and, when it's final, at `judgedAt`, as one distance.
  let tier = -1;
  let score = 0;
  const rate = (i: number) => {
    let clearFor = 0;
    let later = 0;
    for (let k = 0; k < n; k++) {
      placesAt(placesAhead, ahead[k].sun, ahead[k].earth);
      if (!usableIn(placesAhead, i) || !nearEarth(placesAhead)) break;
      clearFor++;
      if (k === judgedAt) later = Math.hypot(spot.x - placesAhead.earthHomeX, spot.y - placesAhead.earthHomeY);
    }
    placesAt(placesNow, sunDisc, earthDisc);
    if (!usableIn(placesNow, i)) {
      tier = -1;
      return;
    }
    const now = Math.hypot(spot.x - fromX, spot.y - fromY);
    tier = !nearEarth(placesNow) ? 0 : clearFor >= finalAfter ? 2 : clearFor >= soon ? 1 : 0;
    score = tier === 2 && judgedAt >= 0 ? (now + later) / 2 : now;
  };

  // The spot nearest the label's own place at `judgedAt`, among those clear and within reach of Earth then: where the
  // label will end up.
  let target = -1;
  if (n > 0) {
    const k = judgedAt;
    if (k >= 0) {
      placesAt(placesAhead, ahead[k].sun, ahead[k].earth);
      let nearest = Infinity;
      for (let i = 0; i < 16; i++) {
        if (!usableIn(placesAhead, i) || !nearEarth(placesAhead)) continue;
        const d = Math.hypot(spot.x - placesAhead.earthHomeX, spot.y - placesAhead.earthHomeY);
        if (d < nearest - 0.5) {
          nearest = d;
          target = i;
        }
      }
    }
  }

  placesAt(placesNow, sunDisc, earthDisc);
  state.spotAge += dt;
  // Where the label is now, if that's still clear.
  const current = state.spot >= 0 && usableIn(placesNow, state.spot) ? state.spot : -1;
  const currentNear = current >= 0 && nearEarth(placesNow);
  let best = -1;
  if (currentNear && state.spotAge < MIN_SPOT_SECONDS) {
    best = current;
  } else if (clearAt(placesNow, fromX, fromY, CLEAR_TOLERANCE_PX) && (current < 0 || homeLasts)) {
    if (current >= 0 && Math.hypot(spot.x - fromX, spot.y - fromY) <= h / 2) best = current;
  } else if (currentNear && homeClears >= 0 && homeClears < soon) {
    best = current;
  } else {
    // The spot with the highest standing and, among those, the lowest score.
    let bestTier = -1;
    let bestScore = Infinity;
    for (let i = 0; i < 16; i++) {
      rate(i);
      if (tier < 0) continue;
      // Spots are tried above first, so above wins a tie.
      if (tier > bestTier || (tier === bestTier && score < bestScore - 0.5)) {
        best = i;
        bestTier = tier;
        bestScore = score;
      }
    }
    // Where the label will end up, when it can step there now and stay. Until it can, a spot that isn't about to
    // close is kept, so the label moves there once rather than by way of another.
    if (bestTier === 2 && target >= 0) {
      rate(target);
      if (tier === 2) {
        best = target;
        bestScore = score;
      } else if (current >= 0) {
        rate(current);
        if (tier > 0) best = current;
      }
    }
    if (best >= 0 && current >= 0 && current !== best) {
      rate(current);
      // A spot about to close gives way to any; otherwise only a final one takes over: one no more than half the
      // label's height farther when this one isn't final, or one nearer by more than that when it is.
      const keep =
        tier > 0 && (bestTier < 2 || (tier < 2 ? bestScore > score + h / 2 : bestScore >= score - h / 2));
      if (keep) best = current;
    }
  }
  if (best !== state.spot) state.spotAge = 0;
  state.spot = best;
  if (best < 0) return;
  placesAt(placesNow, sunDisc, earthDisc);
  spotPast(best, fromX, fromY, w, h, gapPx);
  earth.x = spot.x;
  earth.y = spot.y;
}

function copyDisc(to: ScreenDisc, from: ScreenDisc) {
  to.x = from.x;
  to.y = from.y;
  to.r = from.r;
}

/**
 * Moves the Sun's label out from under Earth's disc, or back (see
 * `placeSunAndEarthLabels`). `sun` and `earth` come in at their own places.
 */
function placeSunLabel(
  sun: LabelBox,
  earth: LabelBox,
  sunDisc: ScreenDisc,
  earthDisc: ScreenDisc,
  area: ScreenRect,
  state: SunEarthLabelState,
  gapPx: number,
  avoid: readonly ScreenSegment[],
  obstacles: readonly ScreenRect[],
): void {
  const w = sun.width;
  const h = sun.height;
  const usable = (i: number) => {
    sunSpotAt(i, sun, sunDisc, gapPx);
    const { x, y } = spot;
    if (x - w / 2 < area.left || x + w / 2 > area.right || y - h / 2 < area.top || y + h / 2 > area.bottom) return false;
    if (onRect(obstacles, x, y, w, h)) return false;
    if (discTouches(earthDisc, x, y, w, h, gapPx)) return false;
    if (boxesTouch(x, y, w, h, earth.x, earth.y, earth.width, earth.height, gapPx)) return false;
    for (const s of avoid) {
      if (segmentTouches(s, x, y, w, h, gapPx)) return false;
    }
    return true;
  };
  let best = -1;
  if (state.sunSpot >= 0 && usable(state.sunSpot)) {
    best = state.sunSpot;
  } else if (discTouches(earthDisc, sun.x, sun.y, w, h, gapPx)) {
    for (let i = 0; i <= SUN_SPOT_LEFT; i++) {
      if (usable(i)) {
        best = i;
        break;
      }
    }
  }
  state.sunSpot = best;
  if (best < 0) return;
  sunSpotAt(best, sun, sunDisc, gapPx);
  sun.x = spot.x;
  sun.y = spot.y;
}

/**
 * Writes to `spot` the centre of the Sun's label at its spot i: 0 is straight
 * above the Sun's disc, 1 and 2 an eighth of the label's width left and right
 * of there, 3 and 4 two eighths, and so on; `SUN_SPOT_LEFT` is left of the disc.
 */
function sunSpotAt(i: number, sun: LabelBox, sunDisc: ScreenDisc, gapPx: number) {
  if (i === SUN_SPOT_LEFT) {
    spot.x = sunDisc.x - sunDisc.r - gapPx - sun.width / 2;
    spot.y = sunDisc.y;
    return;
  }
  const steps = (i + 1) >> 1;
  spot.x = sunDisc.x + ((i & 1 ? -steps : steps) * sun.width) / 8;
  spot.y = sunDisc.y - sunDisc.r - gapPx - sun.height / 2;
}

/** Whether `s` comes within its `r` plus `gapPx` of the box centred on (x, y), taking the box's corners as square. */
function segmentTouches(s: ScreenSegment, x: number, y: number, width: number, height: number, gapPx: number): boolean {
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

function setShape(i: number, left: number, top: number, right: number, bottom: number) {
  shapes[i * 4] = left;
  shapes[i * 4 + 1] = top;
  shapes[i * 4 + 2] = right;
  shapes[i * 4 + 3] = bottom;
}

/**
 * Writes to `spot` the centre of a w × h label just past one side of one of
 * `shapes`, `gapPx` from it, staying level with (x, y) along that side. Spot i
 * is side ⌊i / 4⌋ (above, below, left, right) of shape i mod 4.
 */
function spotPast(i: number, x: number, y: number, w: number, h: number, gapPx: number) {
  const s = (i % 4) * 4;
  spot.x = x;
  spot.y = y;
  switch (i >> 2) {
    case 0:
      spot.y = shapes[s + 1] - gapPx - h / 2;
      break;
    case 1:
      spot.y = shapes[s + 3] + gapPx + h / 2;
      break;
    case 2:
      spot.x = shapes[s] - gapPx - w / 2;
      break;
    default:
      spot.x = shapes[s + 2] + gapPx + w / 2;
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

/** What `easeLabel` carries from one frame to the next for one label. */
export interface LabelEase {
  /** Where the label was drawn last frame, relative to its body. */
  x: number;
  y: number;
  /** How far it still has to slide to where it was placed. */
  dx: number;
  dy: number;
  shown: boolean;
}

/** A jump larger than this, in CSS pixels, isn't slid: the label goes straight there. */
const MAX_SLIDE_PX = 200;

/**
 * Slides a label that jumped to a new place relative to its body, as when it
 * steps off the Sun or joins a cluster, rather than moving it at once: on a
 * frame where `jumped` is set, the label starts from where it was drawn, and
 * the distance left shrinks by `keep` each frame. Otherwise it follows its
 * place exactly, so it never lags its body. `keep` 0 snaps; so does a label
 * hidden last frame, and a jump too large to slide.
 */
export function easeLabel(box: LabelBox, bodyX: number, bodyY: number, ease: LabelEase, jumped: boolean, keep: number): void {
  const tx = box.x - bodyX;
  const ty = box.y - bodyY;
  if (jumped && ease.shown) {
    ease.dx = ease.x - tx;
    ease.dy = ease.y - ty;
  }
  ease.dx *= keep;
  ease.dy *= keep;
  if (!ease.shown || !box.shown || !(Math.hypot(ease.dx, ease.dy) <= MAX_SLIDE_PX)) {
    ease.dx = 0;
    ease.dy = 0;
  }
  ease.shown = box.shown;
  ease.x = tx + ease.dx;
  ease.y = ty + ease.dy;
  box.x = bodyX + ease.x;
  box.y = bodyY + ease.y;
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
