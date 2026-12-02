import {
  ARROWHEAD_RADIUS,
  EARTH_GLOW_RADIUS,
  EARTH_LABEL_LIFT,
  EARTH_RING_HALF_WIDTH,
  MOON_LABEL_LIFT,
  MOON_SPHERE_RADIUS,
  PLANET_LABEL_GAP,
  PLANETS,
  SUN_GLOW_RADIUS,
  SUN_LABEL_DROP,
  planetReach,
  type PlanetConfig,
} from "./bodies";
import { MOON_VISUAL_RADIUS_UNITS, RADIUS_UNITS } from "./constants";
import { orbitsAt } from "./ephemeris";
import { axisExtension, axisOverhang, bodyOffset, eclipticDiscRadius, helixFrame, restAxisReach, orbitOffset, sceneOrbits, sunX, type HelixFrame, type SceneOrbits } from "./physics";
import { orbitalPlane, type OrbitalPlane, type Sky } from "./sky";
import { velocityArrows, VELOCITY_LABEL_REACH } from "./velocities";
import { axisShown, isPlanetVisible, sunAtRest, velocitiesShown, type ViewState } from "./view";

export type Vec3 = [number, number, number];

export interface Bounds {
  min: Vec3;
  max: Vec3;
  /**
   * When set, the camera fits these points, each with room `pad` around it,
   * rather than the box's corners. A box's corners reach far past a tilted
   * ring or a helix seen at an angle, so the scene would otherwise be framed small.
   */
  points?: FitPoint[];
  /** When set, the fit keeps the camera's line of sight through this point rather than centring what it fits on screen. */
  lookThrough?: Vec3;
}

export interface FitPoint {
  p: Vec3;
  pad: number;
  /** What the point is on, for `bodyPoints`, and for `covers` to tell a label's anchor. */
  on?: "axis" | "sun" | "path" | "label" | "ring" | "disc" | "arrow";
}

const ARC_SAMPLES = 96;

/**
 * A box around everything drawn for this view: the Sun's axis and arrow (or,
 * with the Sun at rest, its velocity arrows, room for their labels and the axis
 * beside them, when they're shown), each visible path, the bodies' spheres on
 * them and their labels' anchors, and the
 * ring of Earth's orbit that moves with the Sun (with the Sun at rest, the edge
 * of the ecliptic's disc instead). A path shorter than one orbit
 * only covers its arc, so a short span with the outer planets isn't framed as
 * full circles. A label reaches past its anchor by about half its height, which
 * the margin `FIT_FILL` leaves holds.
 * The box also carries the points it was made from, for the camera to fit in
 * place of its corners.
 * Without `axisBehind`, the box leaves out the axis behind the path's start:
 * looking down the path from behind, it's end-on and shows nothing, and
 * framing it would keep the nearest orbits small.
 */
export function sceneBounds(view: ViewState, axisBehind = true, sky: Sky = view.skyFrame): Bounds {
  const atRest = sunAtRest(view.pitchAU);
  const frame = helixFrame(view.pitchAU, view.spanYears);
  const plane = orbitalPlane(sky);
  const xReach = atRest ? restAxisReach(view) : frame.totalLength / 2 + axisOverhang(frame.totalLength);
  const xMin = axisBehind ? -xReach : frame.xStart;
  const axis = axisShown(view);
  const bounds: Bounds = {
    min: [Math.min(axis ? xMin : frame.xStart, frame.xStart - SUN_GLOW_RADIUS), -SUN_GLOW_RADIUS, -SUN_GLOW_RADIUS],
    max: [axis ? xReach : frame.xStart + SUN_GLOW_RADIUS, SUN_GLOW_RADIUS, SUN_GLOW_RADIUS],
  };
  // The ends of the axis as framed (from the Sun, without `axisBehind`), and the Sun's sphere where its path starts and ends.
  const sunEnd = atRest ? frame.xStart : frame.xStart + frame.totalLength;
  const points: FitPoint[] = [
    ...(axis
      ? [
          { p: [xMin, 0, 0], pad: 0, on: "axis" },
          { p: [xReach, 0, 0], pad: 0, on: "axis" },
        ] satisfies FitPoint[]
      : []),
    { p: [frame.xStart, 0, 0], pad: SUN_GLOW_RADIUS, on: "sun" },
  ];
  if (!atRest) {
    points.push({ p: [sunEnd, 0, 0], pad: SUN_GLOW_RADIUS, on: "sun" });
    // The arrowhead's base, whose rim reaches out from the axis.
    const { arrowSize } = axisExtension(frame.totalLength);
    addPoint(bounds, points, [xReach - arrowSize, 0, 0], arrowSize * ARROWHEAD_RADIUS, "axis");
  }
  for (const x of [frame.xStart, sunEnd]) addPoint(bounds, points, [x, -SUN_LABEL_DROP, 0], 0, "label");

  // With the Moon on, Earth's room covers the Moon, and its label, wherever it is around Earth.
  const earthPad = view.showMoon ? Math.max(EARTH_GLOW_RADIUS, MOON_VISUAL_RADIUS_UNITS + MOON_SPHERE_RADIUS) : EARTH_GLOW_RADIUS;
  const earthLabels: Label[] = [{ lift: EARTH_LABEL_LIFT, pad: 0 }];
  if (view.showMoon) earthLabels.push({ lift: MOON_LABEL_LIFT, pad: MOON_VISUAL_RADIUS_UNITS });
  const span = (periodYr: number) => (atRest ? periodYr : view.spanYears);
  const orbits = sceneOrbits(plane, orbitsAt(view.epoch));
  addPath(bounds, points, frame, orbits, "earth", 1, span(1), earthPad, earthLabels);
  for (const p of PLANETS) {
    if (!isPlanetVisible(view, p)) continue;
    const labels = [{ lift: p.sphereRadius + PLANET_LABEL_GAP, pad: 0 }];
    addPath(bounds, points, frame, orbits, p, p.periodYr, span(p.periodYr), planetReach(p), labels);
  }
  // The ring reaches farthest back where the Sun's path starts and farthest forward where it ends.
  if (!atRest) {
    for (const years of [0, view.spanYears]) addRing(bounds, points, sunX(frame, years), plane, orbits.earth.centre);
  } else {
    for (const { tip, dir, headLength } of velocitiesShown(view) ? velocityArrows(sky) : []) {
      addPoint(bounds, points, tip, headLength * ARROWHEAD_RADIUS, "arrow");
      addPoint(bounds, points, tip.map((t, i) => t + dir[i] * VELOCITY_LABEL_REACH) as Vec3, 0, "label");
    }
    addDiscEdge(bounds, points, frame.xStart, plane, eclipticDiscRadius(view));
  }
  bounds.points = points;
  return bounds;
}

/**
 * The box round the paths traced over their first `years` (and the axis, labels
 * and ring that go with them), where they lie along the whole span's helix: the
 * box `sceneBounds` makes for a span that long, moved back to the span's start.
 * For the intro's camera to frame what's been traced so far.
 */
export function tracedBounds(view: ViewState, years: number, sky: Sky = view.skyFrame): Bounds {
  const traced = sceneBounds({ ...view, spanYears: years }, true, sky);
  const dx = helixFrame(view.pitchAU, view.spanYears).xStart - helixFrame(view.pitchAU, years).xStart;
  return {
    min: [traced.min[0] + dx, traced.min[1], traced.min[2]],
    max: [traced.max[0] + dx, traced.max[1], traced.max[2]],
    points: traced.points!.map((q) => ({ ...q, p: [q.p[0] + dx, q.p[1], q.p[2]] })),
  };
}

/**
 * Points on the Sun's sphere where its path starts and ends, and on each
 * visible path with the room its body needs: what `sceneBounds` samples, less
 * the axis, the labels' anchors, Earth's moving ring, the ecliptic's disc and the velocity arrows.
 */
export function bodyPoints(view: ViewState, sky: Sky = view.skyFrame): FitPoint[] {
  return sceneBounds(view, true, sky).points!.filter((q) => q.on === "sun" || q.on === "path");
}

/** Earth's moving ring, around `centre` from the Sun at `x`: Earth's orbit's centre. */
function addRing(bounds: Bounds, points: FitPoint[], x: number, plane: OrbitalPlane, centre: Vec3) {
  for (let i = 0; i < ARC_SAMPLES; i++) {
    const offset = orbitOffset(plane, RADIUS_UNITS, i / ARC_SAMPLES, 1);
    offset[0] += x + centre[0];
    offset[1] += centre[1];
    offset[2] += centre[2];
    addPoint(bounds, points, offset, EARTH_RING_HALF_WIDTH, "ring");
  }
}

/** The edge of the ecliptic's disc, drawn with the Sun at rest, about a fifth wider than the outermost orbit. */
function addDiscEdge(bounds: Bounds, points: FitPoint[], x: number, plane: OrbitalPlane, radius: number) {
  for (let i = 0; i < ARC_SAMPLES; i++) {
    const offset = orbitOffset(plane, radius, i / ARC_SAMPLES, 1);
    offset[0] += x;
    addPoint(bounds, points, offset, 0, "disc");
  }
}

function addPoint(bounds: Bounds, points: FitPoint[], p: Vec3, pad: number, on: FitPoint["on"]) {
  points.push({ p, pad, on });
  for (let axis = 0; axis < 3; axis++) {
    bounds.min[axis] = Math.min(bounds.min[axis], p[axis] - pad);
    bounds.max[axis] = Math.max(bounds.max[axis], p[axis] + pad);
  }
}

/** A label's anchor, `lift` above a body, with room `pad` around it for wherever the label may be. */
interface Label {
  lift: number;
  pad: number;
}

/**
 * Grows `bounds` to cover a path over the span, plus `pad`, and the labels'
 * anchors all along it. Along the Sun's
 * path a body gets one period further each orbit, so its path reaches farthest
 * back in its first orbit and farthest forward in its last; across the path,
 * any one orbit reaches as far as all of them. Sampling the first and last
 * orbits (or the whole span, when it's shorter) covers every direction.
 */
function addPath(
  bounds: Bounds,
  points: FitPoint[],
  frame: HelixFrame,
  orbits: SceneOrbits,
  body: "earth" | PlanetConfig,
  periodYr: number,
  spanYears: number,
  pad: number,
  labels: Label[],
) {
  const window = Math.min(periodYr, spanYears);
  for (const start of window < spanYears ? [0, spanYears - window] : [0]) {
    for (let i = 0; i <= ARC_SAMPLES; i++) {
      const years = start + (i / ARC_SAMPLES) * window;
      const offset = bodyOffset(orbits, body, years);
      offset[0] += sunX(frame, years);
      addPoint(bounds, points, offset, pad, "path");
      for (const label of labels) addPoint(bounds, points, [offset[0], offset[1] + label.lift, offset[2]], label.pad, "label");
    }
  }
}

export interface FitOptions {
  /** The camera's angles around its target, as `OrbitCameraController` uses them. */
  theta: number;
  phi: number;
  /** Vertical field of view, in degrees. */
  fovDeg: number;
  /** Width over height of the whole canvas. */
  aspect: number;
  /** The share of the canvas's height the fit fills: the band above the control bar (and below the panels at the top, when they'd cover something), which the camera's view offset centres. */
  visibleFraction: number;
  /** The share of the visible area the box may fill. */
  fill: number;
}

/**
 * The target and camera distance at which every corner of `bounds` (or every
 * one of its points, with its pad) falls inside the visible area, seen from the
 * given angles, as close as it can be. What it fits is centred on screen: its
 * farthest reaches left and right, and up and down, land equally far in from
 * the visible area's edges (the camera's line of sight stays through
 * `bounds.lookThrough` instead, when set). The target is on that line of sight,
 * level with the middle of what it fits in depth, for the camera to turn about.
 */
export function fitBounds(bounds: Bounds, o: FitOptions): { target: Vec3; distance: number } {
  // Unit vector from the target to the camera, and the camera's right and up vectors.
  const sinPhi = Math.sin(o.phi);
  const back: Vec3 = [sinPhi * Math.sin(o.theta), Math.cos(o.phi), sinPhi * Math.cos(o.theta)];
  const rightLen = Math.hypot(back[0], back[2]);
  const right: Vec3 = [back[2] / rightLen, 0, -back[0] / rightLen];
  const up = cross(back, right);

  const tanHalf = Math.tan((o.fovDeg * Math.PI) / 360) * o.fill;
  const tanV = tanHalf * o.visibleFraction;
  const tanH = tanHalf * o.aspect;

  const points: FitPoint[] =
    bounds.points ??
    Array.from({ length: 8 }, (_, corner) => ({
      p: [0, 1, 2].map((i) => ((corner >> i) & 1 ? bounds.max[i] : bounds.min[i])) as Vec3,
      pad: 0,
    }));
  // Each point in the camera's frame: across, up and toward the camera.
  const across = points.map(({ p }) => dot(p, right));
  const upward = points.map(({ p }) => dot(p, up));
  const depth = points.map(({ p }) => dot(p, back));

  // The camera is at `c` across, `cUp` up and `cBack` toward itself. A point's pad is a sphere around it, which fits
  // when its centre is at least `pad` inside each side of the view: a plane through the camera at slope `tan`. A
  // point fits on the side it leans to when `c + tan · cBack ≥ q + pad·√(1+tan²) + tan · depth`, so the camera is
  // nearest with each side's highest such bound met exactly; the axis that needs it further back sets `cBack`.
  const sides = (q: number[], tan: number) => {
    const k = Math.sqrt(1 + tan * tan);
    let hi = -Infinity, lo = -Infinity;
    points.forEach(({ pad }, i) => {
      hi = Math.max(hi, q[i] + pad * k + tan * depth[i]);
      lo = Math.max(lo, -q[i] + pad * k + tan * depth[i]);
    });
    return { hi, lo, k };
  };
  const h = sides(across, tanH);
  const v = sides(upward, tanV);
  const look = bounds.lookThrough;
  const lookAcross = look ? dot(look, right) : 0;
  const lookUp = look ? dot(look, up) : 0;
  const backFor = (s: { hi: number; lo: number }, tan: number, fixed: number | null) =>
    fixed === null ? (s.hi + s.lo) / (2 * tan) : Math.max(s.hi - fixed, s.lo + fixed) / tan;
  const cBack = Math.max(backFor(h, tanH, look ? lookAcross : null), backFor(v, tanV, look ? lookUp : null));

  // At that distance, the place across (or up) where what's fitted reaches as far each way on screen. Between the
  // ends of the range where everything fits, how far it reaches on one side falls as the other's rises.
  const centred = (q: number[], tan: number, s: { hi: number; lo: number; k: number }) => {
    let a = s.hi - tan * cBack;
    let b = tan * cBack - s.lo;
    const imbalance = (c: number) => {
      let pos = -Infinity, neg = -Infinity;
      points.forEach(({ pad }, i) => {
        const d = cBack - depth[i];
        pos = Math.max(pos, (q[i] - c + pad * s.k) / d);
        neg = Math.max(neg, (c - q[i] + pad * s.k) / d);
      });
      return pos - neg;
    };
    for (let i = 0; i < 60 && b - a > 1e-9 * Math.max(1, Math.abs(a)); i++) {
      const mid = (a + b) / 2;
      if (imbalance(mid) > 0) a = mid;
      else b = mid;
    }
    return (a + b) / 2;
  };
  const cAcross = look ? lookAcross : centred(across, tanH, h);
  const cUp = look ? lookUp : centred(upward, tanV, v);

  const targetBack = (Math.min(...depth) + Math.max(...depth)) / 2;
  const target = [0, 1, 2].map((i) => cAcross * right[i] + cUp * up[i] + targetBack * back[i]) as Vec3;
  return { target, distance: cBack - targetBack };
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
