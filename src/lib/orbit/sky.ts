import type { Vec3 } from "./cameraFit";
import { PRESETS, type SkyFrameId } from "./view";

/** The stars in `public/stars.bin` (built by `scripts/build-stars.mjs`), brightest first. */
export interface StarCatalog {
  count: number;
  /** Unit vectors in galactic coordinates: x toward the Galactic centre, y toward l = 90°, z toward the north galactic pole. */
  directions: Float32Array;
  magnitudes: Float32Array;
  /** B−V colour index, NaN when the catalogue has none. */
  colors: Float32Array;
}

const RECORD_BYTES = 10;

export function decodeStars(buffer: ArrayBuffer): StarCatalog {
  const view = new DataView(buffer);
  const count = Math.floor(buffer.byteLength / RECORD_BYTES);
  const directions = new Float32Array(count * 3);
  const magnitudes = new Float32Array(count);
  const colors = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const o = i * RECORD_BYTES;
    for (let axis = 0; axis < 3; axis++) directions[i * 3 + axis] = view.getInt16(o + axis * 2, true) / 32767;
    magnitudes[i] = view.getInt16(o + 6, true) / 100;
    const bv = view.getInt16(o + 8, true);
    colors[i] = bv === -32768 ? NaN : bv / 100;
  }
  return { count, directions, magnitudes, colors };
}

/** Stars fainter than this aren't drawn: about the naked-eye limit under a dark sky. */
export const FAINTEST_MAGNITUDE = 6.5;

/** Drawn sizes in CSS pixels, by brightness. The first group whose limit a star is brighter than holds it. */
export const STAR_SIZE_GROUPS: { brighterThan: number; sizePx: number }[] = [
  { brighterThan: 1.5, sizePx: 5 },
  { brighterThan: 3.5, sizePx: 3.5 },
  { brighterThan: FAINTEST_MAGNITUDE + 0.01, sizePx: 2.5 },
];

/** How bright a star is drawn, 0–1: linear in magnitude (which is already logarithmic, like the eye). */
export function starIntensity(magnitude: number): number {
  const t = (magnitude - -1.5) / (FAINTEST_MAGNITUDE - -1.5);
  return Math.min(1, Math.max(0.22, 1 - 0.78 * t));
}

/** Approximate colours of stars by B−V, from blue-white O and B stars to orange M stars. */
const BV_COLORS: [number, Vec3][] = [
  [-0.4, [0.62, 0.71, 1.0]],
  [0.0, [0.8, 0.85, 1.0]],
  [0.3, [0.94, 0.94, 1.0]],
  [0.6, [1.0, 0.96, 0.91]],
  [1.0, [1.0, 0.87, 0.73]],
  [1.5, [1.0, 0.77, 0.55]],
  [2.0, [1.0, 0.7, 0.45]],
];

/** A star's tint, before its intensity is applied. Stars with no colour index are drawn white. */
export function starColor(bv: number): Vec3 {
  if (Number.isNaN(bv)) return [1, 1, 1];
  if (bv <= BV_COLORS[0][0]) return BV_COLORS[0][1];
  for (let i = 1; i < BV_COLORS.length; i++) {
    const [b1, c1] = BV_COLORS[i];
    if (bv <= b1) {
      const [b0, c0] = BV_COLORS[i - 1];
      const t = (bv - b0) / (b1 - b0);
      return [0, 1, 2].map((k) => c0[k] + (c1[k] - c0[k]) * t) as Vec3;
    }
  }
  return BV_COLORS[BV_COLORS.length - 1][1];
}

/** A direction in galactic coordinates from longitude and latitude in degrees. */
export function galactic(lDeg: number, bDeg: number): Vec3 {
  const l = (lDeg * Math.PI) / 180;
  const b = (bDeg * Math.PI) / 180;
  return [Math.cos(b) * Math.cos(l), Math.cos(b) * Math.sin(l), Math.sin(b)];
}

/**
 * Where the Sun is heading in each frame, in galactic coordinates:
 * relative to nearby stars, the standard solar apex in Hercules (l 56°, b +23°,
 * near Vega); around the Galaxy, the direction of galactic rotation in Cygnus.
 * As galactic longitude and latitude in degrees, and as unit vectors.
 */
export const SOLAR_APEX_LB: Record<SkyFrameId, readonly [l: number, b: number]> = {
  lsr: [56, 23],
  galactic: [90, 0],
};
export const SOLAR_APEX: Record<SkyFrameId, Vec3> = {
  lsr: galactic(...SOLAR_APEX_LB.lsr),
  galactic: galactic(...SOLAR_APEX_LB.galactic),
};

/** Shown at the arrow's tip: where among the stars it points. */
export const APEX_LABELS: Record<SkyFrameId, string> = {
  lsr: "Toward Hercules, near Vega",
  galactic: "Toward Cygnus, near Deneb",
};

const NORTH_GALACTIC_POLE: Vec3 = [0, 0, 1];

/**
 * Which way the sky is turned: to a frame's apex, or to any direction the Sun
 * heads in (in galactic coordinates, a unit vector), as while the intro turns
 * it from one frame's apex to the other's.
 */
export type Sky = SkyFrameId | Vec3;

/** Where the Sun heads against `sky`, in galactic coordinates. */
export function apexOf(sky: Sky): Vec3 {
  return typeof sky === "string" ? SOLAR_APEX[sky] : sky;
}

/**
 * The scene's x, y and z axes in galactic coordinates, so the sky can be turned
 * to match: x (the Sun's path) points at the apex and y (up) as close
 * to the north galactic pole as it can.
 */
export function skyAxes(sky: Sky): [Vec3, Vec3, Vec3] {
  const x = apexOf(sky);
  const along = dot(NORTH_GALACTIC_POLE, x);
  const y = normalize(NORTH_GALACTIC_POLE.map((v, i) => v - along * x[i]) as Vec3);
  return [x, y, cross(x, y)];
}

/** A direction in galactic coordinates as it lies in the scene, with the sky turned by `skyAxes(sky)`. */
export function toScene(sky: Sky, g: Vec3): Vec3 {
  return skyAxes(sky).map((axis) => dot(axis, g)) as Vec3;
}

/** A direction in the scene, with the sky turned by `skyAxes(sky)`, in galactic coordinates: `toScene` undone. */
export function fromScene(sky: Sky, v: Vec3): Vec3 {
  const [x, y, z] = skyAxes(sky);
  return [0, 1, 2].map((k) => v[0] * x[k] + v[1] * y[k] + v[2] * z[k]) as Vec3;
}

/** The ecliptic's north pole and the north celestial pole, in galactic coordinates (J2000). */
export const ECLIPTIC_NORTH_POLE = galactic(96.38, 29.81);
const NORTH_CELESTIAL_POLE = galactic(122.93, 27.13);

/** The ecliptic, which Earth's orbit lies in and the others close to: in scene coordinates from `orbitalPlane`, in galactic coordinates for `ECLIPTIC`. */
export interface OrbitalPlane {
  /** Toward the vernal equinox, where ecliptic longitude is 0. */
  u: Vec3;
  /** A quarter turn on from `u`, the way the planets go round. */
  v: Vec3;
  /** Ecliptic north, `u × v`. */
  normal: Vec3;
}

const VERNAL_EQUINOX = normalize(cross(NORTH_CELESTIAL_POLE, ECLIPTIC_NORTH_POLE));

/** The ecliptic in galactic coordinates, where the stars are: `SkyField` draws its circle from this. */
export const ECLIPTIC: OrbitalPlane = {
  u: VERNAL_EQUINOX,
  v: cross(ECLIPTIC_NORTH_POLE, VERNAL_EQUINOX),
  normal: ECLIPTIC_NORTH_POLE,
};

/** The ecliptic as placed against the sky `skyAxes(sky)` turns to. */
export function orbitalPlane(sky: Sky): OrbitalPlane {
  return { u: toScene(sky, ECLIPTIC.u), v: toScene(sky, ECLIPTIC.v), normal: toScene(sky, ECLIPTIC.normal) };
}

/** How far the orbits lean from perpendicular to the Sun's path, in degrees. */
export function orbitTiltDeg(sky: Sky): number {
  return (Math.acos(orbitalPlane(sky).normal[0]) * 180) / Math.PI;
}

/** The Sun's velocity against nearby stars and against the galaxy's centre, in AU a year along galactic x, y and z. */
function frameVelocity(frame: SkyFrameId): Vec3 {
  const pitch = PRESETS.find((p) => p.id === frame)!.pitchAU;
  return SOLAR_APEX[frame].map((c) => c * pitch) as Vec3;
}

/**
 * The Sun's velocity a share `s` of the way from its velocity against nearby
 * stars (0) to its velocity against the galaxy's centre (1): their weighted
 * sum, so its speed and direction change together, and each step between is
 * its velocity against an observer moving at `s` of the difference. Its speed
 * rises steadily from one frame's to the other's, but most of the 40° turn
 * comes early, while it's still slow.
 */
export function blendedVelocity(s: number): { apex: Vec3; pitchAU: number } {
  const a = frameVelocity("lsr");
  const b = frameVelocity("galactic");
  const v = a.map((c, i) => c + (b[i] - c) * s) as Vec3;
  const pitchAU = Math.hypot(...v);
  return { apex: v.map((c) => c / pitchAU) as Vec3, pitchAU };
}

/** The share `s` of the blend (see `blendedVelocity`) at which the Sun moves at `pitchAU`, between the two frames' speeds. */
export function blendForPitch(pitchAU: number): number {
  const a = frameVelocity("lsr");
  const d = frameVelocity("galactic").map((c, i) => c - a[i]) as Vec3;
  // |a + s·d|² = pitch², for the root in [0, 1].
  const qa = dot(d, d);
  const qb = 2 * dot(a, d);
  const qc = dot(a, a) - pitchAU * pitchAU;
  const s = (-qb + Math.sqrt(Math.max(0, qb * qb - 4 * qa * qc))) / (2 * qa);
  return Math.min(1, Math.max(0, s));
}

/** How much of the turn from nearby stars' apex to the galaxy's `apex` has made, from 0 to 1. */
export function turnShare(apex: Vec3): number {
  const full = angleBetween(SOLAR_APEX.lsr, SOLAR_APEX.galactic);
  return Math.min(1, angleBetween(SOLAR_APEX.lsr, apex) / full);
}

/** The angle between two unit vectors, in radians. */
export function angleBetween(a: Vec3, b: Vec3): number {
  return Math.acos(Math.min(1, Math.max(-1, dot(a, b))));
}

/** The unit vector a share `t` of the way along the great circle from unit vector `a` to `b`. */
export function slerp(a: Vec3, b: Vec3, t: number): Vec3 {
  const angle = angleBetween(a, b);
  if (angle < 1e-9) return [...a];
  const wa = Math.sin((1 - t) * angle) / Math.sin(angle);
  const wb = Math.sin(t * angle) / Math.sin(angle);
  return normalize([a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb]);
}

// Declarations, not arrow functions, so the constants above can call them.
function dot(a: Vec3, b: Vec3) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(...v);
  return [v[0] / len, v[1] / len, v[2] / len];
}
