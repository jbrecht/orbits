import { PLANETS, type PlanetConfig, type PlanetId } from "./bodies";
import {
  AU_PER_YR_PER_KMS,
  auToUnits,
  EARTH_ORBIT_SEEN_PX,
  GALACTIC_PITCH_AU,
  MAX_ORBITS_PER_SECOND,
  ORBIT_SEEN_SHARE,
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

export interface SceneOrbits {
  earth: SceneEllipse;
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
  return { earth: sceneEllipse(plane, orbits.earth), planets };
}

/**
 * Where a body is `years` after the epoch: its offset from the Sun, written
 * into `out`.
 */
export function bodyOffset(orbits: SceneOrbits, body: "earth" | PlanetConfig, years: number, out: Vec3 = [0, 0, 0]): Vec3 {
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

/**
 * Where a body is in the scene `years` into the span, with the Sun at
 * `sunX(frame, years)`: the point its path passes through then, written into
 * `out`.
 */
export function bodyPosition(orbits: SceneOrbits, frame: HelixFrame, body: "earth" | PlanetConfig, years: number, out: Vec3 = [0, 0, 0]): Vec3 {
  bodyOffset(orbits, body, years, out);
  out[0] += sunX(frame, years);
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
export type PlaybackInputs = PhaseInputs & Pick<ViewState, "playbackSpeed" | "showInnerPlanets" | "showOuterPlanets">;

/**
 * How many times a second a body may go round when its orbit is drawn `width`
 * wide: `MAX_ORBITS_PER_SECOND` from `seen` up (in the same measure), and more
 * in proportion below it, without limit where it isn't drawn at all.
 */
export function turnsAllowed(width: number, seen: number): number {
  return MAX_ORBITS_PER_SECOND * Math.max(1, seen / Math.max(width, 0));
}

/** How large the scene is drawn where the bodies are. */
export interface Drawn {
  /** The share of the view's height a world unit covers on screen. */
  unitShare: number;
  /** The view's height, in CSS pixels. */
  viewHeight: number;
}

/** Each body that can hold playback back: how long a turn takes at its fastest, at perihelion, in Earth years, and how wide its orbit is, in world units. */
const TURNING_BODIES = [{ name: "Earth", id: "earth" as PlanetId | "earth", periodYr: 1 }, ...PLANETS.map((p) => ({ name: p.name, id: p.id, periodYr: p.periodYr }))].map(({ name, id, periodYr }) => {
  const [a, e] = ELEMENTS[id].at2000;
  return { name, planet: PLANETS.find((p) => p.id === id), turnYr: periodYr / perihelionSpeedUp(e), orbitUnits: 2 * auToUnits(a) };
});

/**
 * The most Earth years a second `body` lets playback run, the scene drawn as
 * `drawn`: a planet by its orbit's share of the view's height
 * (`ORBIT_SEEN_SHARE`), Earth by its orbit's width in pixels
 * (`EARTH_ORBIT_SEEN_PX`), for its label.
 */
function maxRate(body: (typeof TURNING_BODIES)[number], drawn: Drawn | undefined): number {
  if (!drawn) return MAX_ORBITS_PER_SECOND * body.turnYr;
  const share = body.orbitUnits * drawn.unitShare;
  return (body.planet ? turnsAllowed(share, ORBIT_SEEN_SHARE) : turnsAllowed(share * drawn.viewHeight, EARTH_ORBIT_SEEN_PX)) * body.turnYr;
}

/** The one of `TURNING_BODIES` drawn that holds playback back the most. */
function capping(view: PlaybackInputs, drawn: Drawn | undefined): (typeof TURNING_BODIES)[number] {
  let body = TURNING_BODIES[0];
  let rate = maxRate(body, drawn);
  for (let i = 1; i < TURNING_BODIES.length; i++) {
    const other = TURNING_BODIES[i];
    if (!isPlanetVisible(view, other.planet!)) continue;
    const otherRate = maxRate(other, drawn);
    if (otherRate < rate) {
      body = other;
      rate = otherRate;
    }
  }
  return body;
}

/**
 * The body drawn that holds playback back the most: how long it would take to
 * go round at its fastest, at perihelion, in Earth years, and the most years a
 * second it lets playback run (`turnsAllowed`). Without `drawn` every orbit
 * counts as drawn wide, and the body is the one that turns fastest: Earth,
 * unless a faster planet is shown.
 */
export function cappingBody(view: PlaybackInputs, drawn?: Drawn): { name: string; turnYr: number; maxRate: number } {
  const body = capping(view, drawn);
  return { name: body.name, turnYr: body.turnYr, maxRate: maxRate(body, drawn) };
}

function uncappedRate(view: PlaybackInputs): number {
  return sunAtRest(view.pitchAU) ? REST_YEARS_PER_SECOND : view.spanYears / SWEEP_SECONDS;
}

/** How playback runs: Earth years a second, and the name of the body it's slowed for, or null when it runs at the speed chosen. */
export interface Playback {
  rate: number;
  slowedFor: string | null;
}

/**
 * How playback runs for `view` with the scene drawn as `drawn`, written
 * to `out` when given, so `frame()` asks without allocating. At 1× one sweep
 * of the span takes `SWEEP_SECONDS` (with the Sun at rest, a year takes
 * 1 / `REST_YEARS_PER_SECOND` s), slowed so no body drawn turns faster than
 * it's allowed (`cappingBody`), even at perihelion. Other speeds scale that,
 * so a slower one always slows what 1× plays, and a faster one stops at the cap.
 */
export function playbackAt(view: PlaybackInputs, drawn: Drawn | undefined, out: Playback = { rate: 0, slowedFor: null }): Playback {
  const body = capping(view, drawn);
  const cap = maxRate(body, drawn);
  const chosen = uncappedRate(view) * view.playbackSpeed;
  out.rate = Math.min(Math.min(uncappedRate(view), cap) * view.playbackSpeed, cap);
  out.slowedFor = chosen > out.rate ? body.name : null;
  return out;
}

/** Earth years played a second (`playbackAt`). */
export function playbackRate(view: PlaybackInputs, drawn?: Drawn): number {
  return playbackAt(view, drawn).rate;
}

/** The name of the body playback is slowed for, or null when it runs at the speed chosen (`playbackAt`). */
export function playbackSlowedFor(view: PlaybackInputs, drawn?: Drawn): string | null {
  return playbackAt(view, drawn).slowedFor;
}

/**
 * Moves playback on by `dtSeconds`, starting the span over at its end. With
 * the Sun at rest the span plays no part, and playback never starts over.
 */
export function advancePlayback(phase: number, dtSeconds: number, view: PlaybackInputs, drawn?: Drawn): number {
  return phaseAfter(phase, dtSeconds * playbackRate(view, drawn), view);
}

/** The phase `years` on from `phase`: past the span's end it starts over, unless the Sun is at rest. */
export function phaseAfter(phase: number, years: number, view: PhaseInputs): number {
  return sunAtRest(view.pitchAU) ? phase + years : (phase + years) % view.spanYears;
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

/** How far from the Sun the outermost body shown gets, at its aphelion. */
function outermostOrbit(view: ViewState): number {
  let radius = aphelionUnits("earth", view.epoch);
  for (const p of PLANETS) if (isPlanetVisible(view, p)) radius = Math.max(radius, aphelionUnits(p.id, view.epoch));
  return radius;
}

/** How far the axis and its arrowhead (centred on the axis's end) reach past the helix. */
export function axisOverhang(totalLength: number): number {
  const { extend, arrowSize } = axisExtension(totalLength);
  return extend + arrowSize / 2;
}
