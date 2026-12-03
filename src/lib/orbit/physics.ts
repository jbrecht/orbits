import { PLANETS, type PlanetConfig, type PlanetId } from "./bodies";
import {
  AU_PER_YR_PER_KMS,
  auToUnits,
  GALACTIC_PITCH_AU,
  MAX_ORBITS_PER_SECOND,
  MOON_PERIOD_YR,
  MOON_VISUAL_RADIUS_UNITS,
  REST_YEARS_PER_SECOND,
  SWEEP_SECONDS,
} from "./constants";
import type { Vec3 } from "./cameraFit";
import { ELEMENTS, orbitAt, solveKepler, type Ellipse, type EclipticVec, type Orbits } from "./ephemeris";
import type { OrbitalPlane } from "./sky";
import { isPlanetVisible, sunAtRest, type ViewState } from "./view";

export function sunSpeedKms(pitchAU: number): number {
  return pitchAU / AU_PER_YR_PER_KMS;
}

/** Axial stretch relative to the true galactic speed. */
export function axialScale(pitchAU: number): number {
  return pitchAU / GALACTIC_PITCH_AU;
}

export interface HelixFrame {
  /** World units the Sun travels per Earth year. */
  pitchUnits: number;
  totalLength: number;
  /** The visible helix is centred on the origin. */
  xStart: number;
}

export function helixFrame(pitchAU: number, spanYears: number): HelixFrame {
  const pitchUnits = auToUnits(pitchAU);
  const totalLength = pitchUnits * spanYears;
  return { pitchUnits, totalLength, xStart: -totalLength / 2 };
}

/** The Sun's position along the axis after `years` Earth years. */
export function sunX(frame: HelixFrame, years: number): number {
  return frame.xStart + years * frame.pitchUnits;
}

/**
 * A point on a circle in the ecliptic, round the Sun, going round prograde
 * from `plane.u` (the vernal equinox) by `phaseOffset` at `years` 0: the
 * edge of the ecliptic's disc.
 */
export function orbitOffset(
  plane: OrbitalPlane,
  radiusUnits: number,
  years: number,
  periodYr: number,
  phaseOffset = 0,
): Vec3 {
  const theta = (years / periodYr) * Math.PI * 2 + phaseOffset;
  const c = radiusUnits * Math.cos(theta);
  const s = radiusUnits * Math.sin(theta);
  const { u, v } = plane;
  return [c * u[0] + s * v[0], c * u[1] + s * v[1], c * u[2] + s * v[2]];
}

/** An ecliptic direction turned into the scene, where `plane` places the ecliptic. */
export function eclipticToScene(plane: OrbitalPlane, d: EclipticVec): Vec3 {
  const { u, v, normal: w } = plane;
  return [d[0] * u[0] + d[1] * v[0] + d[2] * w[0], d[0] * u[1] + d[1] * v[1] + d[2] * w[1], d[0] * u[2] + d[1] * v[2] + d[2] * w[2]];
}

/**
 * An orbit placed in the scene, in world units: a body at eccentric anomaly E
 * is `cos E · major + sin E · minor + centre` from the Sun.
 */
export interface SceneEllipse {
  e: number;
  m0: number;
  n: number;
  major: Vec3;
  minor: Vec3;
  /** The ellipse's centre, from the Sun at its focus. */
  centre: Vec3;
}

/** The Moon's orbit round Earth in the scene: the ecliptic's axes and its tilted circle's terms. */
export interface SceneMoon {
  plane: OrbitalPlane;
  lon0: number;
  n: number;
  node0: number;
  nodeRate: number;
  cosI: number;
  sinI: number;
}

export interface SceneOrbits {
  earth: SceneEllipse;
  moon: SceneMoon;
  planets: Readonly<Record<PlanetId, SceneEllipse>>;
}

function sceneEllipse(plane: OrbitalPlane, orbit: Ellipse): SceneEllipse {
  const a = auToUnits(orbit.a);
  const b = a * Math.sqrt(1 - orbit.e * orbit.e);
  const p = eclipticToScene(plane, orbit.p);
  const q = eclipticToScene(plane, orbit.q);
  return {
    e: orbit.e,
    m0: orbit.m0,
    n: orbit.n,
    major: [a * p[0], a * p[1], a * p[2]],
    minor: [b * q[0], b * q[1], b * q[2]],
    centre: [-a * orbit.e * p[0], -a * orbit.e * p[1], -a * orbit.e * p[2]],
  };
}

/** Every body's orbit (from `orbitsAt`) placed against the sky, with the ecliptic where `plane` puts it. */
export function sceneOrbits(plane: OrbitalPlane, orbits: Orbits): SceneOrbits {
  const planets = {} as Record<PlanetId, SceneEllipse>;
  for (const id of Object.keys(orbits.planets) as PlanetId[]) planets[id] = sceneEllipse(plane, orbits.planets[id]);
  const { lon0, n, node0, nodeRate, inclination } = orbits.moon;
  return {
    earth: sceneEllipse(plane, orbits.earth),
    moon: { plane, lon0, n, node0, nodeRate, cosI: Math.cos(inclination), sinI: Math.sin(inclination) },
    planets,
  };
}

/**
 * Where a body is `years` after the epoch: Earth's or a planet's offset from
 * the Sun, or the Moon's from Earth, written into `out`.
 */
export function bodyOffset(orbits: SceneOrbits, body: "earth" | "moon" | PlanetConfig, years: number, out: Vec3 = [0, 0, 0]): Vec3 {
  if (body === "moon") return moonOffset(orbits.moon, years, out);
  const o = body === "earth" ? orbits.earth : orbits.planets[body.id];
  const ecc = solveKepler(o.m0 + o.n * years, o.e);
  const c = Math.cos(ecc);
  const s = Math.sin(ecc);
  for (let i = 0; i < 3; i++) out[i] = c * o.major[i] + s * o.minor[i] + o.centre[i];
  return out;
}

const offsetAt: Vec3 = [0, 0, 0];

/**
 * Whether a planet is south of the ecliptic `years` after the epoch, with
 * `orbits` placed by `plane`. Earth never is: its orbit is the ecliptic, and
 * the few thousandths of a degree its elements drift from it mean nothing.
 */
export function southOfEcliptic(orbits: SceneOrbits, plane: OrbitalPlane, body: "earth" | PlanetConfig, years: number): boolean {
  if (body === "earth") return false;
  const [x, y, z] = bodyOffset(orbits, body, years, offsetAt);
  const n = plane.normal;
  return x * n[0] + y * n[1] + z * n[2] < 0;
}

const earthAt: Vec3 = [0, 0, 0];

/**
 * Where a body is in the scene `years` into the span, with the Sun at
 * `sunX(frame, years)` and the Moon beside Earth: the point its path passes
 * through then, written into `out`.
 */
export function bodyPosition(orbits: SceneOrbits, frame: HelixFrame, body: "earth" | "moon" | PlanetConfig, years: number, out: Vec3 = [0, 0, 0]): Vec3 {
  bodyOffset(orbits, body, years, out);
  if (body === "moon") {
    bodyOffset(orbits, "earth", years, earthAt);
    for (let i = 0; i < 3; i++) out[i] += earthAt[i];
  }
  out[0] += sunX(frame, years);
  return out;
}

function moonOffset(m: SceneMoon, years: number, out: Vec3): Vec3 {
  const node = m.node0 + m.nodeRate * years;
  const arg = m.lon0 + m.n * years - node;
  const cn = Math.cos(node);
  const sn = Math.sin(node);
  const ca = Math.cos(arg);
  const sa = Math.sin(arg);
  const x = MOON_VISUAL_RADIUS_UNITS * (cn * ca - sn * sa * m.cosI);
  const y = MOON_VISUAL_RADIUS_UNITS * (sn * ca + cn * sa * m.cosI);
  const z = MOON_VISUAL_RADIUS_UNITS * sa * m.sinI;
  const { u, v, normal: w } = m.plane;
  for (let i = 0; i < 3; i++) out[i] = x * u[i] + y * v[i] + z * w[i];
  return out;
}

/**
 * How much faster than its mean rate a body goes round at perihelion, where
 * it's fastest: √(1 + e) / (1 − e)^1.5.
 */
export function perihelionSpeedUp(e: number): number {
  return Math.sqrt(1 + e) / (1 - e) ** 1.5;
}

/** How far from the Sun a planet, or Earth, gets: its aphelion, in world units. */
export function aphelionUnits(id: PlanetId | "earth", epochMs: number): number {
  const { a, e } = orbitAt(id, epochMs);
  return auToUnits(a * (1 + e));
}

type PhaseInputs = Pick<ViewState, "pitchAU" | "spanYears">;
type PlaybackInputs = PhaseInputs & Pick<ViewState, "playbackSpeed" | "showMoon" | "showInnerPlanets" | "showOuterPlanets">;

/**
 * The body drawn that turns fastest, and how long it would take to go round at
 * its fastest, at perihelion, in Earth years: Earth, unless the Moon or a
 * faster planet is shown. The Moon goes round its circle at one rate.
 */
export function fastestBody(view: PlaybackInputs): { name: string; turnYr: number } {
  let body = view.showMoon
    ? { name: "the Moon", turnYr: MOON_PERIOD_YR }
    : { name: "Earth", turnYr: 1 / perihelionSpeedUp(ELEMENTS.earth.at2000[1]) };
  for (const p of PLANETS) {
    const turnYr = p.periodYr / perihelionSpeedUp(ELEMENTS[p.id].at2000[1]);
    if (isPlanetVisible(view, p) && turnYr < body.turnYr) body = { name: p.name, turnYr };
  }
  return body;
}

function uncappedRate(view: PlaybackInputs): number {
  return sunAtRest(view.pitchAU) ? REST_YEARS_PER_SECOND : view.spanYears / SWEEP_SECONDS;
}

function rateCap(view: PlaybackInputs): number {
  return MAX_ORBITS_PER_SECOND * fastestBody(view).turnYr;
}

/**
 * Earth years played a second. At 1× one sweep of the span takes
 * `SWEEP_SECONDS` (with the Sun at rest, a year takes 1 / `REST_YEARS_PER_SECOND` s),
 * slowed so the fastest body drawn never turns faster than `MAX_ORBITS_PER_SECOND`,
 * even at perihelion.
 * Other speeds scale that, so a slower one always slows what 1× plays, and a
 * faster one stops at the cap.
 */
export function playbackRate(view: PlaybackInputs): number {
  const cap = rateCap(view);
  return Math.min(Math.min(uncappedRate(view), cap) * view.playbackSpeed, cap);
}

/** The name of the body playback is slowed for, or null when it runs at the speed chosen. */
export function playbackSlowedFor(view: PlaybackInputs): string | null {
  return uncappedRate(view) * view.playbackSpeed > playbackRate(view) ? fastestBody(view).name : null;
}

/**
 * Moves playback on by `dtSeconds`, starting the span over at its end. With
 * the Sun at rest the span plays no part, and playback never starts over.
 */
export function advancePlayback(phase: number, dtSeconds: number, view: PlaybackInputs): number {
  const next = phase + dtSeconds * playbackRate(view);
  return sunAtRest(view.pitchAU) ? next : next % view.spanYears;
}

/**
 * The phase once the speed or span changes. It's a date, so it stays put while
 * the span reaches it; once the span doesn't (or it's before the span's start,
 * as the intro's opening is), it goes back to today, as at the end of
 * playback. At rest it isn't a place along the span: it runs on from wherever it was.
 */
export function carryPhase(phase: number, next: PhaseInputs): number {
  if (sunAtRest(next.pitchAU)) return phase;
  return phase >= 0 && phase < next.spanYears ? phase : 0;
}

/**
 * How much of a path of `segments` (evenly spaced in time over `years`) is
 * drawn with playback at `phase`: while the Sun moves, `count` segments, up to
 * its body, the last of them (`partial`, or -1 when none is) cut short to end
 * where the body is, so the path trails behind it and never reaches ahead; at
 * rest, all of them, since each path is then a whole orbit. Written into `out` when given.
 */
export function trailEnd(
  phase: number,
  years: number,
  segments: number,
  atRest: boolean,
  out: TrailSpan = { count: 0, partial: -1 },
): TrailSpan {
  const at = atRest ? segments : (phase / years) * segments;
  const whole = Math.floor(at);
  const cut = at > 0 && at < segments && at - whole >= 1e-9;
  out.count = at <= 0 ? 0 : Math.min(cut ? whole + 1 : whole, segments);
  out.partial = cut ? whole : -1;
  return out;
}

/** What `trailEnd` draws of a path: `count` segments, the last of them, `partial` (or -1 for none), cut short at the body. */
export interface TrailSpan {
  count: number;
  partial: number;
}

/** How far the Sun's axis runs past each end of the helix, and its arrowhead's length. */
export function axisExtension(totalLength: number): { extend: number; arrowSize: number } {
  return { extend: Math.max(5, totalLength * 0.03), arrowSize: Math.max(0.7, totalLength * 0.008) };
}

/**
 * With the Sun at rest there's no helix for the axis to run past: it reaches a
 * little beyond the outermost orbit drawn and the ecliptic's disc, each way,
 * so it shows at any scale.
 */
export function restAxisReach(view: ViewState): number {
  return Math.max(axisExtension(0).extend, outermostOrbit(view) * 1.25);
}

/** The radius of the ecliptic's disc, drawn with the Sun at rest: a little wider than the outermost orbit's aphelion. */
export function eclipticDiscRadius(view: ViewState): number {
  return outermostOrbit(view) * 1.19;
}

/** How far from the Sun the outermost body shown gets, at its aphelion: the Moon goes round Earth, so it reaches past Earth's orbit. */
function outermostOrbit(view: ViewState): number {
  let radius = aphelionUnits("earth", view.epoch) + (view.showMoon ? MOON_VISUAL_RADIUS_UNITS : 0);
  for (const p of PLANETS) if (isPlanetVisible(view, p)) radius = Math.max(radius, aphelionUnits(p.id, view.epoch));
  return radius;
}

/** How far the axis and its arrowhead (centred on the axis's end) reach past the helix. */
export function axisOverhang(totalLength: number): number {
  const { extend, arrowSize } = axisExtension(totalLength);
  return extend + arrowSize / 2;
}
