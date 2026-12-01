import { PLANETS, type PlanetConfig } from "./bodies";
import {
  AU_PER_YR_PER_KMS,
  auToUnits,
  GALACTIC_PITCH_AU,
  MAX_ORBITS_PER_SECOND,
  MOON_PERIOD_YR,
  MOON_VISUAL_RADIUS_UNITS,
  RADIUS_UNITS,
  REST_YEARS_PER_SECOND,
  SWEEP_SECONDS,
} from "./constants";
import type { Vec3 } from "./cameraFit";
import type { StartLongitudes } from "./ephemeris";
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
 * A body's offset from the Sun (or the Moon's from Earth) in the orbital plane,
 * going round prograde from `plane.u` (the vernal equinox) by `phaseOffset`,
 * its ecliptic longitude at `years` 0.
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

/**
 * Where a body is `years` after the epoch whose longitudes are `start`: Earth's
 * or a planet's offset from the Sun, or the Moon's from Earth.
 */
export function bodyOffset(plane: OrbitalPlane, start: StartLongitudes, body: "earth" | "moon" | PlanetConfig, years: number): Vec3 {
  if (body === "earth") return orbitOffset(plane, RADIUS_UNITS, years, 1, start.earth);
  if (body === "moon") return orbitOffset(plane, MOON_VISUAL_RADIUS_UNITS, years, MOON_PERIOD_YR, start.moon);
  return orbitOffset(plane, auToUnits(body.radiusAU), years, body.periodYr, start.planets[body.id]);
}

type PhaseInputs = Pick<ViewState, "pitchAU" | "spanYears">;
type PlaybackInputs = PhaseInputs & Pick<ViewState, "playbackSpeed" | "showMoon" | "showInnerPlanets" | "showOuterPlanets">;

/** The body drawn with the shortest period (in Earth years): Earth, unless the Moon or a faster planet is shown. */
export function fastestBody(view: PlaybackInputs): { name: string; periodYr: number } {
  let body = view.showMoon ? { name: "the Moon", periodYr: MOON_PERIOD_YR } : { name: "Earth", periodYr: 1 };
  for (const p of PLANETS) if (isPlanetVisible(view, p) && p.periodYr < body.periodYr) body = p;
  return body;
}

function uncappedRate(view: PlaybackInputs): number {
  return sunAtRest(view.pitchAU) ? REST_YEARS_PER_SECOND : view.spanYears / SWEEP_SECONDS;
}

function rateCap(view: PlaybackInputs): number {
  return MAX_ORBITS_PER_SECOND * fastestBody(view).periodYr;
}

/**
 * Earth years played a second. At 1× one sweep of the span takes
 * `SWEEP_SECONDS` (with the Sun at rest, a year takes 1 / `REST_YEARS_PER_SECOND` s),
 * slowed so the fastest body drawn never turns more than `MAX_ORBITS_PER_SECOND`.
 * Other speeds scale that, so a slower one always slows what 1× plays, and a
 * faster one stops at the cap.
 */
export function playbackRate(view: PlaybackInputs): number {
  const cap = rateCap(view);
  return Math.min(Math.min(uncappedRate(view), cap) * view.playbackSpeed, cap);
}

/**
 * How far playback at 1× goes on from `phase` in `seconds`, in years, stopping
 * at the end of the span, where it starts over, unless the Sun is at rest.
 */
export function playbackAhead(phase: number, seconds: number, view: PlaybackInputs): number {
  const years = Math.min(uncappedRate(view), rateCap(view)) * seconds;
  return sunAtRest(view.pitchAU) ? years : Math.max(0, Math.min(years, view.spanYears - phase));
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
 * the span reaches it; once the span doesn't, it goes back to today, as at the
 * end of playback. At rest it isn't a place along the span: it runs on from
 * wherever it was.
 */
export function carryPhase(phase: number, next: PhaseInputs): number {
  if (sunAtRest(next.pitchAU)) return phase;
  return phase < next.spanYears ? phase : 0;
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

/** The radius of the ecliptic's disc, drawn with the Sun at rest: a little wider than the outermost orbit. */
export function eclipticDiscRadius(view: ViewState): number {
  return outermostOrbit(view) * 1.19;
}

/** How far from the Sun the outermost body shown goes: the Moon goes round Earth, so it reaches past Earth's orbit. */
function outermostOrbit(view: ViewState): number {
  let radius = RADIUS_UNITS + (view.showMoon ? MOON_VISUAL_RADIUS_UNITS : 0);
  for (const p of PLANETS) if (isPlanetVisible(view, p)) radius = Math.max(radius, auToUnits(p.radiusAU));
  return radius;
}

/** How far the axis and its arrowhead (centred on the axis's end) reach past the helix. */
export function axisOverhang(totalLength: number): number {
  const { extend, arrowSize } = axisExtension(totalLength);
  return extend + arrowSize / 2;
}
