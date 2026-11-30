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
} from "./bodies";
import { MOON_VISUAL_RADIUS_UNITS, RADIUS_UNITS, auToUnits } from "./constants";
import { startLongitudes } from "./ephemeris";
import { axisOverhang, eclipticDiscRadius, helixFrame, restAxisReach, orbitOffset, sunX, type HelixFrame } from "./physics";
import { orbitalPlane, type OrbitalPlane } from "./sky";
import { velocityArrows, VELOCITY_LABEL_REACH } from "./velocities";
import { isPlanetVisible, sunAtRest, type ViewState } from "./view";

export type Vec3 = [number, number, number];

export interface Bounds {
  min: Vec3;
  max: Vec3;
  /**
   * When set, the camera fits these points, each with room `pad` around it,
   * rather than the box's corners. A box's corners reach far past a tilted
   * ring, so a scene of closed rings would otherwise be framed small.
   */
  points?: FitPoint[];
}

export interface FitPoint {
  p: Vec3;
  pad: number;
  /** What the point is on, for `bodyPoints`. */
  on?: "axis" | "sun" | "path" | "label" | "ring" | "disc" | "arrow";
}

const ARC_SAMPLES = 96;

/**
 * A box around everything drawn for this view: the Sun's axis and arrow (or,
 * with the Sun at rest, its velocity arrows and room for their labels), each
 * visible path, the bodies' spheres on them and their labels' anchors, and the
 * ring of Earth's orbit that moves with the Sun (with the Sun at rest, the edge
 * of the ecliptic's disc instead). A path shorter than one orbit
 * only covers its arc, so a short span with the outer planets isn't framed as
 * full circles. A label reaches past its anchor by about half its height, which
 * the margin `FIT_FILL` leaves holds.
 * With `samplePoints` (by default with the Sun at rest), the box also carries the
 * points it was made from, for the camera to fit in place of its corners.
 * Without `axisBehind`, the box leaves out the axis behind the path's start:
 * looking down the path from behind, it's end-on and shows nothing, and
 * framing it would keep the nearest orbits small.
 */
export function sceneBounds(view: ViewState, axisBehind = true, samplePoints = sunAtRest(view.pitchAU)): Bounds {
  const atRest = sunAtRest(view.pitchAU);
  const frame = helixFrame(view.pitchAU, view.spanYears);
  const plane = orbitalPlane(view.skyFrame);
  const xReach = atRest ? restAxisReach(view) : frame.totalLength / 2 + axisOverhang(frame.totalLength);
  const xMin = axisBehind ? -xReach : frame.xStart;
  const bounds: Bounds = {
    min: [Math.min(xMin, frame.xStart - SUN_GLOW_RADIUS), -SUN_GLOW_RADIUS, -SUN_GLOW_RADIUS],
    max: [xReach, SUN_GLOW_RADIUS, SUN_GLOW_RADIUS],
  };
  // The ends of the axis as framed (from the Sun, without `axisBehind`), and the Sun's sphere where its path starts.
  const points: FitPoint[] | undefined = samplePoints
    ? [
        { p: [xMin, 0, 0], pad: 0, on: "axis" },
        { p: [xReach, 0, 0], pad: 0, on: "axis" },
        { p: [frame.xStart, 0, 0], pad: SUN_GLOW_RADIUS, on: "sun" },
      ]
    : undefined;
  const sunEnd = atRest ? frame.xStart : frame.xStart + frame.totalLength;
  for (const x of [frame.xStart, sunEnd]) addPoint(bounds, points, [x, -SUN_LABEL_DROP, 0], 0, "label");

  // With the Moon on, Earth's room covers the Moon, and its label, wherever it is around Earth.
  const earthPad = view.showMoon ? Math.max(EARTH_GLOW_RADIUS, MOON_VISUAL_RADIUS_UNITS + MOON_SPHERE_RADIUS) : EARTH_GLOW_RADIUS;
  const earthLabels: Label[] = [{ lift: EARTH_LABEL_LIFT, pad: 0 }];
  if (view.showMoon) earthLabels.push({ lift: MOON_LABEL_LIFT, pad: MOON_VISUAL_RADIUS_UNITS });
  const span = (periodYr: number) => (atRest ? periodYr : view.spanYears);
  const start = startLongitudes(view.epoch);
  addPath(bounds, points, frame, plane, RADIUS_UNITS, 1, start.earth, span(1), earthPad, earthLabels);
  for (const p of PLANETS) {
    if (!isPlanetVisible(view, p)) continue;
    const labels = [{ lift: p.sphereRadius + PLANET_LABEL_GAP, pad: 0 }];
    addPath(bounds, points, frame, plane, auToUnits(p.radiusAU), p.periodYr, start.planets[p.id], span(p.periodYr), planetReach(p), labels);
  }
  // The ring reaches farthest back where the Sun's path starts and farthest forward where it ends.
  if (!atRest) {
    for (const years of [0, view.spanYears]) addRing(bounds, points, sunX(frame, years), plane);
  } else {
    for (const { tip, dir, headLength } of velocityArrows(view.skyFrame)) {
      addPoint(bounds, points, tip, headLength * ARROWHEAD_RADIUS, "arrow");
      addPoint(bounds, points, tip.map((t, i) => t + dir[i] * VELOCITY_LABEL_REACH) as Vec3, 0, "label");
    }
    addDiscEdge(bounds, points, frame.xStart, plane, eclipticDiscRadius(view));
  }
  if (points) bounds.points = points;
  return bounds;
}

/**
 * Points on the Sun's sphere where its path starts and ends, and on each
 * visible path with the room its body needs: what `sceneBounds` samples, less
 * the axis, the labels' anchors, Earth's moving ring, the ecliptic's disc and the velocity arrows.
 */
export function bodyPoints(view: ViewState): FitPoint[] {
  const points = sceneBounds(view, true, true).points!.filter((q) => q.on === "sun" || q.on === "path");
  if (!sunAtRest(view.pitchAU)) {
    const frame = helixFrame(view.pitchAU, view.spanYears);
    points.push({ p: [frame.xStart + frame.totalLength, 0, 0], pad: SUN_GLOW_RADIUS, on: "sun" });
  }
  return points;
}

function addRing(bounds: Bounds, points: FitPoint[] | undefined, x: number, plane: OrbitalPlane) {
  for (let i = 0; i < ARC_SAMPLES; i++) {
    const offset = orbitOffset(plane, RADIUS_UNITS, i / ARC_SAMPLES, 1);
    offset[0] += x;
    addPoint(bounds, points, offset, EARTH_RING_HALF_WIDTH, "ring");
  }
}

/** The edge of the ecliptic's disc, drawn with the Sun at rest, about a fifth wider than the outermost orbit. */
function addDiscEdge(bounds: Bounds, points: FitPoint[] | undefined, x: number, plane: OrbitalPlane, radius: number) {
  for (let i = 0; i < ARC_SAMPLES; i++) {
    const offset = orbitOffset(plane, radius, i / ARC_SAMPLES, 1);
    offset[0] += x;
    addPoint(bounds, points, offset, 0, "disc");
  }
}

function addPoint(bounds: Bounds, points: FitPoint[] | undefined, p: Vec3, pad: number, on: FitPoint["on"]) {
  points?.push({ p, pad, on });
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
  points: FitPoint[] | undefined,
  frame: HelixFrame,
  plane: OrbitalPlane,
  radius: number,
  periodYr: number,
  phaseOffset: number,
  spanYears: number,
  pad: number,
  labels: Label[],
) {
  const window = Math.min(periodYr, spanYears);
  for (const start of window < spanYears ? [0, spanYears - window] : [0]) {
    for (let i = 0; i <= ARC_SAMPLES; i++) {
      const years = start + (i / ARC_SAMPLES) * window;
      const offset = orbitOffset(plane, radius, years, periodYr, phaseOffset);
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
  /** The share of the canvas's height not covered by the control bar. */
  visibleFraction: number;
  /** The share of the visible area the box may fill. */
  fill: number;
}

/**
 * The target (the box's centre) and camera distance at which every corner of
 * `bounds` (or every one of its points, with its pad) falls inside the
 * visible area, seen from the given angles.
 */
export function fitBounds(bounds: Bounds, o: FitOptions): { target: Vec3; distance: number } {
  const target: Vec3 = [0, 1, 2].map((i) => (bounds.min[i] + bounds.max[i]) / 2) as Vec3;
  // Unit vector from the target to the camera, and the camera's right and up vectors.
  const sinPhi = Math.sin(o.phi);
  const back: Vec3 = [sinPhi * Math.sin(o.theta), Math.cos(o.phi), sinPhi * Math.cos(o.theta)];
  const rightLen = Math.hypot(back[0], back[2]);
  const right: Vec3 = [back[2] / rightLen, 0, -back[0] / rightLen];
  const up = cross(back, right);

  const tanHalf = Math.tan((o.fovDeg * Math.PI) / 360) * o.fill;
  const tanV = tanHalf * o.visibleFraction;
  const tanH = tanHalf * o.aspect;

  let distance = 0;
  // A point's pad is a sphere around it, which fits when its centre is at least
  // `pad` inside each side of the view: a plane through the camera at slope `tan`.
  const padH = Math.sqrt(1 + tanH * tanH);
  const padV = Math.sqrt(1 + tanV * tanV);
  const fit = (c: Vec3, pad: number) => {
    const towardCamera = dot(c, back);
    distance = Math.max(
      distance,
      towardCamera + (Math.abs(dot(c, right)) + pad * padH) / tanH,
      towardCamera + (Math.abs(dot(c, up)) + pad * padV) / tanV,
    );
  };
  if (bounds.points) {
    for (const { p, pad } of bounds.points) fit([p[0] - target[0], p[1] - target[1], p[2] - target[2]], pad);
  } else {
    for (let corner = 0; corner < 8; corner++) {
      fit([0, 1, 2].map((i) => ((corner >> i) & 1 ? bounds.max[i] : bounds.min[i]) - target[i]) as Vec3, 0);
    }
  }
  return { target, distance };
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
