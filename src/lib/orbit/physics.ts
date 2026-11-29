import { PLANETS } from "./bodies";
import {
  AU_PER_YR_PER_KMS,
  auToUnits,
  GALACTIC_PITCH_AU,
  MOON_VISUAL_RADIUS_UNITS,
  RADIUS_UNITS,
  REST_YEARS_PER_SECOND,
  SWEEP_SECONDS,
} from "./constants";
import type { Vec3 } from "./cameraFit";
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
 * going round prograde from `plane.u` at `phaseOffset` 0 and `years` 0.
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

/** Playback speed scales with the span so one sweep takes `sweepSeconds`. */
export function advancePhase(
  phase: number,
  dtSeconds: number,
  spanYears: number,
  sweepSeconds: number,
): number {
  return (phase + (dtSeconds * spanYears) / sweepSeconds) % spanYears;
}

type PhaseInputs = Pick<ViewState, "pitchAU" | "spanYears">;

/**
 * Moves playback on by `dtSeconds`. With the Sun at rest the span plays no
 * part: playback runs at a fixed rate and never starts over.
 */
export function advancePlayback(phase: number, dtSeconds: number, view: PhaseInputs): number {
  if (sunAtRest(view.pitchAU)) return phase + dtSeconds * REST_YEARS_PER_SECOND;
  return advancePhase(phase, dtSeconds, view.spanYears, SWEEP_SECONDS);
}

/** Keeps the relative progress along the helix when the span changes. */
export function rescalePhase(phase: number, prevSpan: number, nextSpan: number): number {
  return (phase / prevSpan) * nextSpan;
}

/**
 * The phase once the speed or span changes. At rest it isn't a place along the
 * span: it runs on unwrapped from wherever it was, so a span change leaves it
 * be, and it folds back into the span once the Sun moves again.
 */
export function carryPhase(phase: number, prev: PhaseInputs, next: PhaseInputs): number {
  if (sunAtRest(next.pitchAU)) return phase;
  if (sunAtRest(prev.pitchAU)) return phase % next.spanYears;
  if (next.spanYears !== prev.spanYears) return rescalePhase(phase, prev.spanYears, next.spanYears);
  return phase;
}

/** How far the Sun's axis runs past each end of the helix, and its arrowhead's length. */
export function axisExtension(totalLength: number): { extend: number; arrowSize: number } {
  return { extend: Math.max(5, totalLength * 0.03), arrowSize: Math.max(0.7, totalLength * 0.008) };
}

/**
 * With the Sun at rest there's no helix for the axis to run past: it reaches a
 * little beyond the outermost orbit drawn, each way, so it shows at any scale.
 */
export function restAxisReach(view: ViewState): number {
  let radius = RADIUS_UNITS + (view.showMoon ? MOON_VISUAL_RADIUS_UNITS : 0);
  for (const p of PLANETS) if (isPlanetVisible(view, p)) radius = Math.max(radius, auToUnits(p.radiusAU));
  return Math.max(axisExtension(0).extend, radius * 1.15);
}

/** How far the axis and its arrowhead (centred on the axis's end) reach past the helix. */
export function axisOverhang(totalLength: number): number {
  const { extend, arrowSize } = axisExtension(totalLength);
  return extend + arrowSize / 2;
}
