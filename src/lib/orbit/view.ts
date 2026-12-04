import { PLANETS, type PlanetConfig } from "./bodies";
import { GALACTIC_PITCH_AU, SIDEREAL_YEAR_DAYS } from "./constants";
import type { CameraView } from "./scene/OrbitCameraController";

/** The frames the sky can be turned to: each has an apex the Sun is heading for. */
export type SkyFrameId = "galactic" | "lsr";
export type PresetId = SkyFrameId | "heliocentric";

export interface Preset {
  id: PresetId;
  label: string;
  pitchAU: number;
  /** The sky frame the preset turns to; null keeps the last one. */
  skyFrame: SkyFrameId | null;
}

const LSR_PITCH_AU = 4.11;

export const PRESETS: readonly Preset[] = [
  { id: "galactic", label: "Galactic Orbit", pitchAU: GALACTIC_PITCH_AU, skyFrame: "galactic" },
  { id: "lsr", label: "Nearby Stars (LSR)", pitchAU: LSR_PITCH_AU, skyFrame: "lsr" },
  { id: "heliocentric", label: "Heliocentric", pitchAU: 0, skyFrame: null },
];

/**
 * The Sun held still (Heliocentric): each path is one closed orbit, the arrow
 * is hidden (velocity arrows can show the Sun's real motions instead) and
 * playback runs on without starting over.
 */
export function sunAtRest(pitchAU: number): boolean {
  return pitchAU === 0;
}

/**
 * Whether each planet's path is drawn fainter south of the ecliptic: with the
 * Sun at rest, but never in the intro, whose opening shows the orbits before
 * anything can explain the cue.
 */
export function southCueShown(view: Pick<ViewState, "pitchAU">, inIntro: boolean): boolean {
  return sunAtRest(view.pitchAU) && !inIntro;
}

/** Whether the Sun's velocity arrows are drawn: turned on in Settings, and only with the Sun at rest. */
export function velocitiesShown(view: Pick<ViewState, "pitchAU" | "showVelocities">): boolean {
  return view.showVelocities && sunAtRest(view.pitchAU);
}

/** Whether the Sun's dashed axis is drawn: always while it moves, and at rest only beside the velocity arrows, one of which runs along it. */
export function axisShown(view: Pick<ViewState, "pitchAU" | "showVelocities">): boolean {
  return !sunAtRest(view.pitchAU) || view.showVelocities;
}

/**
 * Whether a view is offered at this Sun speed. Angled, Along Path and Side are
 * views of the Sun's path, so they need the Sun moving; Face-on looks down onto
 * the closed orbits, so it needs the Sun at rest.
 */
export function viewOffered(view: CameraView, pitchAU: number): boolean {
  return (view === "faceOn") === sunAtRest(pitchAU);
}

/**
 * The pressed view once the Sun's speed is `pitchAU`: itself while it's still
 * offered, or else the view that takes its place, Face-on at rest and Angled
 * moving. No view pressed stays none, so a camera the user turned keeps its angle.
 */
export function viewAtSpeed(view: CameraView | null, pitchAU: number): CameraView | null {
  if (view === null || viewOffered(view, pitchAU)) return view;
  return sunAtRest(pitchAU) ? "faceOn" : "angled";
}

export const CUSTOM_FRAME_NAME = "Custom Speed";

/** Everything the user can change. The scene reads it; the UI writes it. */
export interface ViewState {
  pitchAU: number;
  spanYears: number;
  isPlaying: boolean;
  /** How fast playback runs, as a multiple of its usual rate: one of `PLAYBACK_SPEEDS`. */
  playbackSpeed: number;
  showInnerPlanets: boolean;
  showOuterPlanets: boolean;
  showSymbols: boolean;
  showNames: boolean;
  /** The Sun's velocity arrows, drawn only with the Sun at rest (`velocitiesShown`). */
  showVelocities: boolean;
  /** True Sizes: the Sun and planets drawn at their real radii against their orbits, each a dot where that's under a pixel. */
  trueSize: boolean;
  /** null once the pitch slider moves off a preset; Heliocentric whenever it reaches 0. */
  preset: PresetId | null;
  /** The frame the sky is turned to, so the arrow points at its apex: the last preset chosen that has one. */
  skyFrame: SkyFrameId;
  /** The moment t = 0 stands for, in ms since 1970 (UTC): when the page loaded. Every body starts where it really was then. */
  epoch: number;
}

export const INITIAL_VIEW: ViewState = {
  // Galactic speed stretches the helix almost straight; the LSR coils are easy to see.
  pitchAU: LSR_PITCH_AU,
  spanYears: 2,
  isPlaying: true,
  playbackSpeed: 1,
  showInnerPlanets: false,
  showOuterPlanets: false,
  showSymbols: false,
  showNames: true,
  showVelocities: false,
  trueSize: false,
  preset: "lsr",
  skyFrame: "lsr",
  // A fixed date (J2000.0) for prerendering and tests; the page replaces it with the moment it loads.
  epoch: Date.UTC(2000, 0, 1, 12),
};

/** The playback speeds offered, slowest first. */
export const PLAYBACK_SPEEDS: readonly number[] = [0.25, 0.5, 1, 2, 4];

/** The next speed up (`by` 1) or down (−1), staying at the fastest or slowest; with `wrap`, going round to the other end. */
export function stepPlaybackSpeed(speed: number, by: 1 | -1, wrap = false): number {
  const n = PLAYBACK_SPEEDS.length;
  const i = PLAYBACK_SPEEDS.indexOf(speed) + by;
  if (wrap) return PLAYBACK_SPEEDS[(i + n) % n];
  return PLAYBACK_SPEEDS[Math.min(Math.max(i, 0), n - 1)];
}

const SPEED_FRACTIONS: Record<number, string> = { 0.25: "¼", 0.5: "½" };

export function formatPlaybackSpeed(speed: number): string {
  return `${SPEED_FRACTIONS[speed] ?? speed}×`;
}

/** Whether the paths must be rebuilt: the pitch, span, visibility (the velocity arrows' too), the bodies' sizes (the velocity arrows start at the Sun's edge), the sky frame they're tilted to or the date they start at changed. */
export function helixInputsChanged(a: ViewState, b: ViewState): boolean {
  return (
    a.pitchAU !== b.pitchAU ||
    a.spanYears !== b.spanYears ||
    a.showInnerPlanets !== b.showInnerPlanets ||
    a.showOuterPlanets !== b.showOuterPlanets ||
    a.showVelocities !== b.showVelocities ||
    a.trueSize !== b.trueSize ||
    a.skyFrame !== b.skyFrame ||
    a.epoch !== b.epoch
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The date drawn `years` after `epoch`, in the viewer's own time zone, as e.g. `01 Dec 2026`, in any locale: 11 characters, up to the year 9999. */
export function formatDrawnDate(epoch: number, years: number): string {
  const d = new Date(epoch + years * SIDEREAL_YEAR_DAYS * 86400000);
  return `${String(d.getDate()).padStart(2, "0")} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** The Sun's speed as shown everywhere: whole km/s from 100 up, one decimal below. */
export function formatKms(kms: number): string {
  return `${kms >= 100 ? kms.toFixed(0) : kms.toFixed(1)} km/s`;
}

export function isPlanetVisible(view: Pick<ViewState, "showInnerPlanets" | "showOuterPlanets">, planet: PlanetConfig): boolean {
  return planet.group === "inner" ? view.showInnerPlanets : view.showOuterPlanets;
}

/** The scene's accessible name: which bodies are drawn, and their paths, and when they're at their real sizes. */
export function describeScene(view: ViewState): string {
  const atRest = sunAtRest(view.pitchAU);
  const bodies = ["Earth"];
  for (const p of PLANETS) if (isPlanetVisible(view, p)) bodies.push(p.name);
  const list = bodies.length === 1 ? bodies[0] : `${bodies.slice(0, -1).join(", ")} and ${bodies.at(-1)}`;
  const sizes = view.trueSize ? ", with the Sun and planets drawn at their real sizes" : "";
  if (atRest) {
    const arrows = view.showVelocities
      ? ". Arrows from the Sun show its motion relative to nearby stars, the galaxy, the Local Group and the cosmic microwave background."
      : "";
    return `${bodies.length === 1 ? "Orbit" : "Orbits"} of ${list} around the Sun, which is held still${sizes}${arrows}`;
  }
  const paths = bodies.length === 1 ? "path" : "paths";
  return `Helical ${paths} of ${list} around the Sun’s straight path, over ${view.spanYears} ${view.spanYears === 1 ? "year" : "years"}${sizes}`;
}

export function formatBodyLabel(view: ViewState, symbol: string, name: string): string {
  if (view.showSymbols && view.showNames) return `${symbol} ${name}`;
  if (view.showSymbols) return symbol;
  if (view.showNames) return name;
  return "";
}

export function labelsVisible(view: ViewState): boolean {
  return view.showSymbols || view.showNames;
}
