import { PLANETS } from "./bodies";
import { MOON_VISUAL_RADIUS_UNITS, RADIUS_UNITS, auToUnits } from "./constants";
import { axisOverhang, helixFrame, orbitOffset, sunX, type HelixFrame } from "./physics";
import { orbitalPlane, type OrbitalPlane } from "./sky";
import { isPlanetVisible, type ViewState } from "./view";

export type Vec3 = [number, number, number];

export interface Bounds {
  min: Vec3;
  max: Vec3;
}

/** Room for the bodies' spheres around their paths. Saturn's rings reach farthest: 2.35 × its 0.78 radius. */
export const SPHERE_PAD = 1.85;
const ARC_SAMPLES = 96;

/**
 * A box around everything the helix group draws for this view: the Sun's axis
 * and arrow, and each visible path. A path shorter than one orbit only covers
 * its arc, so a short span with the outer planets isn't framed as full circles.
 * Without `axisBehind`, the box leaves out the axis behind the path's start:
 * looking down the path from behind, it's end-on and shows nothing, and
 * framing it would keep the nearest orbits small.
 */
export function sceneBounds(view: ViewState, axisBehind = true): Bounds {
  const frame = helixFrame(view.pitchAU, view.spanYears);
  const plane = orbitalPlane(view.skyFrame);
  const xReach = frame.totalLength / 2 + axisOverhang(frame.totalLength);
  const xMin = axisBehind ? -xReach : -frame.totalLength / 2;
  const bounds: Bounds = { min: [xMin, -SPHERE_PAD, -SPHERE_PAD], max: [xReach, SPHERE_PAD, SPHERE_PAD] };

  const earthPad = SPHERE_PAD + (view.showMoon ? MOON_VISUAL_RADIUS_UNITS : 0);
  addPath(bounds, frame, plane, RADIUS_UNITS, 1, 0, view.spanYears, earthPad);
  for (const p of PLANETS) {
    if (!isPlanetVisible(view, p)) continue;
    addPath(bounds, frame, plane, auToUnits(p.radiusAU), p.periodYr, p.phaseOffset, view.spanYears, SPHERE_PAD);
  }
  return bounds;
}

/**
 * Grows `bounds` to cover a path over the span, plus `pad`. Along the Sun's
 * path a body gets one period further each orbit, so its path reaches farthest
 * back in its first orbit and farthest forward in its last; across the path,
 * any one orbit reaches as far as all of them. Sampling the first and last
 * orbits (or the whole span, when it's shorter) covers every direction.
 */
function addPath(
  bounds: Bounds,
  frame: HelixFrame,
  plane: OrbitalPlane,
  radius: number,
  periodYr: number,
  phaseOffset: number,
  spanYears: number,
  pad: number,
) {
  const window = Math.min(periodYr, spanYears);
  for (const start of [0, spanYears - window]) {
    for (let i = 0; i <= ARC_SAMPLES; i++) {
      const years = start + (i / ARC_SAMPLES) * window;
      const offset = orbitOffset(plane, radius, years, periodYr, phaseOffset);
      offset[0] += sunX(frame, years);
      for (let axis = 0; axis < 3; axis++) {
        bounds.min[axis] = Math.min(bounds.min[axis], offset[axis] - pad);
        bounds.max[axis] = Math.max(bounds.max[axis], offset[axis] + pad);
      }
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
 * `bounds` falls inside the visible area, seen from the given angles.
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
  for (let corner = 0; corner < 8; corner++) {
    const c: Vec3 = [0, 1, 2].map((i) => ((corner >> i) & 1 ? bounds.max[i] : bounds.min[i]) - target[i]) as Vec3;
    const towardCamera = dot(c, back);
    distance = Math.max(
      distance,
      towardCamera + Math.abs(dot(c, right)) / tanH,
      towardCamera + Math.abs(dot(c, up)) / tanV,
    );
  }
  return { target, distance };
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
