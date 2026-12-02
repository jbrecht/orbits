import { PLANETS } from "./bodies";
import type { Vec3 } from "./cameraFit";
import { sunSpeedKms } from "./physics";
import { DEFAULT_ANGLES, type CameraAngles } from "./scene/OrbitCameraController";
import { angleBetween, blendedVelocity, blendForPitch, fromScene, orbitalPlane, slerp, toScene, turnShare, type Sky } from "./sky";
import { formatKms, PRESETS, type SkyFrameId, type ViewState } from "./view";

/**
 * The first-visit intro: a timeline the scene plays by itself, from the
 * planets going round a Sun held still to the helices they trace as it moves
 * against nearby stars and then round the galaxy. Times are in seconds from its
 * start, on the scene's own clock, which stops while the intro is paused or
 * the tab is hidden.
 *
 * It's built in acts that each start where the Sun's path starts, so playback
 * goes back to the start of the span only as one subtitle gives way to the next:
 * - Opening (0–21 s): the Sun at rest, Earth and the inner planets, seen
 *   Face-on, paused for a moment and then going round, until the camera swings
 *   round to the Angled view.
 * - Nearby stars (21–41 s): the Sun speeds up to its speed against nearby
 *   stars, and the orbits stretch into helices, traced as the planets go.
 * - Outer planets (41–65 s): the outer planets join, the span grows from 2
 *   to 50 years, and the camera pulls back from the inner planets to take them in.
 * - The galaxy (65–85 s): the Sun speeds up to its speed round the galaxy,
 *   turning from Hercules toward Cygnus as it does, and the helices stretch out.
 * - Then it holds there, behind the choice to watch again or explore, until
 *   the outro (`outroAt`) brings the Sun back to nearby stars.
 */

/** The subtitles, in the order they're shown. */
export type SubtitleId = "picture" | "notStill" | "nearbyStars" | "outerPlanets" | "galaxy";

const LSR_PITCH = PRESETS.find((p) => p.id === "lsr")!.pitchAU;
const GALACTIC_PITCH = PRESETS.find((p) => p.id === "galactic")!.pitchAU;
/** Earth years a second at rest: half the app's (`REST_YEARS_PER_SECOND`), like everything else in the intro, so there's time to take it in. */
const REST_RATE = 0.1;

/** The span drawn while the Sun is at rest and moving against nearby stars, and the one the outer planets' act grows it to. */
export const INTRO_SPAN_YEARS = 2;
export const INTRO_END_SPAN_YEARS = 50;

/** When each thing happens, in seconds from the start. */
export const INTRO_TIMES = {
  /** Playback starts. */
  play: 3,
  /** The camera swings from Face-on to Angled. */
  turn: [11, 19],
  /** The ecliptic's disc and its circle on the sky fade out, before the Sun moves. */
  discFade: [19.2, 20.8],
  /** The Sun starts moving, on today's date, at the start of its path. */
  move: 21,
  /** It reaches its speed against nearby stars. */
  lsrRamp: [21, 29],
  /** The axis and arrowhead fade in as it starts. */
  axisFade: [21, 22.6],
  /** The label at the arrow's tip is shown. */
  apexLabel: 24.6,
  /** The outer planets join, and playback starts the span over. */
  outer: 41,
  /** The span grows to `INTRO_END_SPAN_YEARS`. */
  spanGrowth: [42, 61],
  /** The camera pulls back from the inner planets to take in every planet. */
  zoomOut: [45, 62],
  /** Playback starts the span over for the galaxy's act. */
  galaxy: 65,
  /** The Sun speeds up to its speed round the galaxy, turning as it does. */
  galacticRamp: [66, 78],
  /** The choice between watching again and exploring appears. */
  choice: 84,
  /** From here the galaxy's act repeats. */
  hold: 85,
} as const;

const SUBTITLES: readonly (readonly [SubtitleId, number, number])[] = [
  ["picture", 0.8, 12],
  ["notStill", 18, 22.2],
  ["nearbyStars", 23, 39.2],
  ["outerPlanets", 42, 63.2],
  ["galaxy", 66, 83.2],
];

/** How long the outro takes to bring the Sun back to nearby stars. */
export const OUTRO_SECONDS = 6;

/** One moment of the intro: what the scene draws, where the Sun is along its path, and where the camera looks from. */
export interface IntroFrame {
  pitchAU: number;
  spanYears: number;
  showOuterPlanets: boolean;
  isPlaying: boolean;
  /** Which way the sky is turned: a frame, or a direction between them while the Sun turns. */
  sky: Sky;
  /** The frame the arrow's label names. */
  skyFrame: SkyFrameId;
  /** Earth years since the epoch: where every body is. */
  phase: number;
  /** From the camera's target toward the camera, in the scene: a unit vector. */
  look: Vec3;
  /** How much of the fit takes in the outer planets: 0 frames the inner planets alone, 1 everything drawn. */
  zoom: number;
  /** How much of the ecliptic's disc, and its circle on the sky, is drawn, from 0 to 1. */
  discFade: number;
  /** How much of the Sun's axis and arrowhead is drawn, from 0 to 1. */
  axisFade: number;
  apexLabel: boolean;
  subtitle: SubtitleId | null;
  choice: boolean;
}

/** The intro at `t` seconds from its start. */
export function introAt(t: number): IntroFrame {
  const T = INTRO_TIMES;
  const { pitchAU, sky, skyFrame } = sunAt(t);
  const moving = t >= T.move;
  const spanYears = t < T.outer ? INTRO_SPAN_YEARS : spanAt(t);
  return {
    pitchAU,
    spanYears,
    showOuterPlanets: t >= T.outer,
    isPlaying: t >= T.play,
    sky,
    skyFrame,
    phase: phaseAt(t, spanYears),
    look: lookAt(t, sky),
    zoom: t < T.outer ? 0 : ease(between(t, T.zoomOut)),
    discFade: moving ? 0 : 1 - ease(between(t, T.discFade)),
    axisFade: moving ? ease(between(t, T.axisFade)) : 0,
    apexLabel: t >= T.apexLabel && (typeof sky === "string"),
    subtitle: SUBTITLES.find(([, from, to]) => t >= from && t < to)?.[0] ?? null,
    choice: t >= T.choice,
  };
}

/** The Sun's speed, and the way it heads: at rest, then nearby stars' speed, then turning to the galaxy's. */
function sunAt(t: number): { pitchAU: number; sky: Sky; skyFrame: SkyFrameId } {
  const T = INTRO_TIMES;
  if (t < T.galacticRamp[0]) return { pitchAU: t < T.move ? 0 : LSR_PITCH * ease(between(t, T.lsrRamp)), sky: "lsr", skyFrame: "lsr" };
  if (t >= T.galacticRamp[1]) return { pitchAU: GALACTIC_PITCH, sky: "galactic", skyFrame: "galactic" };
  return { ...turningSun(LSR_PITCH, GALACTIC_PITCH, ease(between(t, T.galacticRamp))), skyFrame: "lsr" };
}

/**
 * The Sun's speed a share `u` of the way from `from` to `to` (each one of the
 * two frames' speeds), evenly in its logarithm, so the helix lengthens by the
 * same ratio every second; and the way it heads at that speed, from the blend of
 * the two velocities (`blendForPitch`). Driven by its speed rather than the
 * blend, the turn, most of which comes at low speed, is spread over the ramp.
 */
function turningSun(from: number, to: number, u: number): { pitchAU: number; sky: Sky } {
  const pitchAU = Math.exp(Math.log(from) + (Math.log(to) - Math.log(from)) * u);
  if (u <= 0) return { pitchAU: from, sky: from === LSR_PITCH ? "lsr" : "galactic" };
  if (u >= 1) return { pitchAU: to, sky: to === LSR_PITCH ? "lsr" : "galactic" };
  return { pitchAU, sky: blendedVelocity(blendForPitch(pitchAU)).apex };
}

function spanAt(t: number): number {
  return INTRO_SPAN_YEARS + (INTRO_END_SPAN_YEARS - INTRO_SPAN_YEARS) * ease(between(t, INTRO_TIMES.spanGrowth));
}

/**
 * Where every body is, in Earth years from the epoch. At rest it runs at the
 * app's usual rate, starting far enough before today to reach it as the Sun
 * starts moving; each act after that starts the span over and sweeps it once.
 */
function phaseAt(t: number, spanYears: number): number {
  const T = INTRO_TIMES;
  if (t < T.move) return -REST_RATE * (T.move - Math.max(t, T.play));
  if (t < T.outer) return REST_RATE * (t - T.move);
  // The share of the act gone, times the span as it grows: always short of the span's end until the act's.
  if (t < T.galaxy) return spanYears * ((t - T.outer) / (T.galaxy - T.outer));
  const actSeconds = T.hold - T.galaxy;
  const into = t < T.hold ? t - T.galaxy : (t - T.hold) % actSeconds;
  return INTRO_END_SPAN_YEARS * (into / actSeconds);
}

/** Earth years a second while the intro holds at the galaxy's act: the span, once per act. */
export const HOLD_RATE = INTRO_END_SPAN_YEARS / (INTRO_TIMES.hold - INTRO_TIMES.galaxy);

/** From the camera's target toward the camera, for angles round it. */
export function lookFrom({ theta, phi }: CameraAngles): Vec3 {
  return [Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta)];
}

/** The angles round the target that look from `look`. */
export function anglesFrom(look: Vec3): CameraAngles {
  return { theta: Math.atan2(look[0], look[2]), phi: Math.acos(Math.max(-1, Math.min(1, look[1]))) };
}

/** Face-on at nearby stars: down onto the ecliptic from its north, as the View button sees it. */
const FACE_ON = orbitalPlane("lsr").normal;
const ANGLED_LSR = lookFrom(DEFAULT_ANGLES.lsr);
/** Each frame's Angled view, as a direction among the stars, for the camera to turn with the sky. */
const ANGLED_ON_SKY = { lsr: fromScene("lsr", ANGLED_LSR), galactic: fromScene("galactic", lookFrom(DEFAULT_ANGLES.galactic)) };

/**
 * Where the camera looks from: Face-on, then swinging to Angled, then, while
 * the Sun turns, from the direction among the stars the same share of the way
 * from one frame's Angled view to the other's, so it ends on the galaxy's.
 */
function lookAt(t: number, sky: Sky): Vec3 {
  if (t < INTRO_TIMES.galacticRamp[0]) return slerp(FACE_ON, ANGLED_LSR, swing(between(t, INTRO_TIMES.turn)));
  return angledFor(sky);
}

/** The Angled view for the Sun heading toward `sky`: between the frames', as much as the Sun has turned. */
function angledFor(sky: Sky): Vec3 {
  const share = typeof sky === "string" ? (sky === "lsr" ? 0 : 1) : turnShare(sky);
  return toScene(sky, slerp(ANGLED_ON_SKY.lsr, ANGLED_ON_SKY.galactic, share));
}

/**
 * The share of the swing from Face-on to Angled made a share `u` of the way
 * through it: eased at both ends, and warped so the camera passes edge-on to
 * the orbits halfway through, where it moves fastest, rather than lingering
 * there as it slows. Face-on is the ecliptic's pole, so the camera's height
 * above the orbits falls evenly along the arc, and it crosses them a quarter
 * turn along.
 */
function swing(u: number): number {
  const crossing = Math.PI / 2 / angleBetween(FACE_ON, ANGLED_LSR);
  // Where smoothstep reaches `crossing`, found by bisection; then a gentle warp sends u = 0.5 there.
  let lo = 0, hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (ease(mid) < crossing) lo = mid;
    else hi = mid;
  }
  const bend = Math.max(-0.9, Math.min(0.9, 4 * (lo - 0.5)));
  return ease(u + bend * u * (1 - u));
}

/** The outro a share of `seconds` into it: the Sun slowing and turning back to nearby stars, and playback slowing from the intro's rate to `endRate`. */
export interface OutroFrame {
  pitchAU: number;
  sky: Sky;
  skyFrame: SkyFrameId;
  look: Vec3;
  /** Earth years a second. */
  rate: number;
  done: boolean;
}

/** The outro `seconds` after Start exploring is pressed, slowing playback to `endRate` (the app's own, for the view it hands over). */
export function outroAt(seconds: number, endRate: number): OutroFrame {
  const u = ease(between(seconds, [0, OUTRO_SECONDS]));
  const { pitchAU, sky } = turningSun(GALACTIC_PITCH, LSR_PITCH, u);
  return {
    pitchAU,
    sky,
    skyFrame: sky === "galactic" ? "galactic" : "lsr",
    look: angledFor(sky),
    rate: HOLD_RATE + (endRate - HOLD_RATE) * u,
    done: seconds >= OUTRO_SECONDS,
  };
}

/** What the scene draws during the intro, from the view it started from: the Moon and the velocity arrows off, Earth and the inner planets on. */
export function introView(base: ViewState, frame: Pick<IntroFrame, "pitchAU" | "spanYears" | "showOuterPlanets" | "isPlaying" | "skyFrame">): ViewState {
  return {
    ...base,
    pitchAU: frame.pitchAU,
    spanYears: frame.spanYears,
    showOuterPlanets: frame.showOuterPlanets,
    isPlaying: frame.isPlaying,
    skyFrame: frame.skyFrame,
    preset: null,
    showMoon: false,
    showInnerPlanets: true,
    showVelocities: false,
  };
}

/** The view a first visit's intro hands over on Start exploring or Skip: back at nearby stars, with every planet over 50 years. */
export function introEndView(view: ViewState): ViewState {
  return {
    ...view,
    pitchAU: LSR_PITCH,
    preset: "lsr",
    skyFrame: "lsr",
    spanYears: INTRO_END_SPAN_YEARS,
    showMoon: false,
    showInnerPlanets: true,
    showOuterPlanets: true,
    showVelocities: false,
  };
}

const NEPTUNE = PLANETS.find((p) => p.id === "neptune")!;

/** Each subtitle's words; the speeds come from the presets, as the help's do. */
export const SUBTITLE_TEXT: Record<SubtitleId, string> = {
  picture: "This is how we usually picture the planets: going round a Sun that stands still.",
  notStill: "But the Sun isn’t still.",
  nearbyStars: `Measured against the stars around it, the Sun moves at ${formatKms(sunSpeedKms(LSR_PITCH))} toward Hercules, taking the planets along. Their orbits stretch into helices.`,
  outerPlanets: `The farther out a planet, the longer its year, and the farther apart its coils: one turn of Neptune’s takes ${Math.round(NEPTUNE.periodYr)} years.`,
  galaxy: `Measured against the center of the Milky Way, the Sun moves at ${formatKms(sunSpeedKms(GALACTIC_PITCH))}, toward Cygnus rather than Hercules. The helices stretch out almost straight.`,
};

export const CHOICE_TEXT = "Now try it yourself: change the Sun’s speed, the time span and the view.";

/** Whether the intro has been seen, kept in localStorage under this key; the script in `layout.tsx` reads it before the page paints. */
export const INTRO_SEEN_KEY = "orbits.introSeen";

/** Where `t` is between `range`'s ends, from 0 to 1. */
function between(t: number, [from, to]: readonly [number, number]): number {
  return Math.min(1, Math.max(0, (t - from) / (to - from)));
}

/** Smoothstep: eased in and out. */
function ease(u: number): number {
  return u * u * (3 - 2 * u);
}
