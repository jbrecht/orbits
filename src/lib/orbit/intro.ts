import { PLANETS, type PlanetGroup } from "./bodies";
import type { Vec3 } from "./cameraFit";
import { sunSpeedKms } from "./physics";
import { DEFAULT_ANGLES, type CameraAngles } from "./scene/OrbitCameraController";
import { angleBetween, blendedVelocity, blendForPitch, fromScene, orbitalPlane, slerp, toScene, turnShare, type Sky } from "./sky";
import { narrationClipSeconds, type NarrationLineId } from "./narrationManifest";
import { formatKms, PRESETS, type SkyFrameId, type ViewState } from "./view";

/**
 * The first-visit intro: a timeline the scene plays by itself, from the
 * planets going round a Sun held still to the helices they trace as it moves
 * against nearby stars and then round the galaxy. Times are in seconds from its
 * start, on the scene's own clock, which stops while the intro is paused or
 * the tab is hidden.
 *
 * It's built in acts that each start where the Sun's path starts, so playback
 * goes back to the start of the span only as one subtitle gives way to the next
 * (their times as written, before the narration holds any part):
 * - Opening (0–24.5 s): the Sun at rest and every planet, seen Face-on, paused
 *   for a moment and then going round as the camera closes in on the inner
 *   planets, until it swings round to the Angled view; the outer planets fade
 *   out as it does.
 * - Nearby stars (24.5–44.5 s): the Sun speeds up to its speed against nearby
 *   stars, taking the planets along, and their trajectories, seen from rest, are
 *   helices, traced as they go.
 * - Outer planets (44.5–68.5 s): the outer planets come back, the span grows from 2
 *   to 50 years, and the camera pulls back to take in their helices.
 * - The galaxy (68.5–87.5 s): the Sun speeds up to its speed round the galaxy,
 *   turning from Hercules toward Cygnus as it does, and the helices stretch
 *   out; the camera frames what's been traced so far, so the screen stays full.
 * - Then it stops there, behind the choice to watch again or explore, until
 *   the outro (`outroAt`) brings the Sun back to nearby stars, with Earth and
 *   the inner planets over 2 years.
 *
 * Labels show only in the shots before the Sun moves, each for its first few
 * seconds (`LABEL_SECONDS`), then fade, so they don't get in the way.
 */

/** The subtitles, in the order they're shown. */
export type SubtitleId = "picture" | "sizes" | "notStill" | "nearbyStars" | "outerPlanets" | "galaxy";

const LSR_PITCH = PRESETS.find((p) => p.id === "lsr")!.pitchAU;
const GALACTIC_PITCH = PRESETS.find((p) => p.id === "galactic")!.pitchAU;
/** Earth years a second at rest: half the app's (`REST_YEARS_PER_SECOND`), like everything else in the intro, so there's time to take it in. */
const REST_RATE = 0.1;

/** The span drawn while the Sun is at rest and moving against nearby stars, and the one the intro hands over; and the one the outer planets' act grows it to. */
export const INTRO_SPAN_YEARS = 2;
export const INTRO_END_SPAN_YEARS = 50;

/** When each thing happens, in seconds from the start, before the narration holds any part (`introTimeline`). */
const BASE_TIMES = {
  /** Playback starts. */
  play: 3,
  /** The camera closes in on the inner planets, still Face-on, once the first shot's labels have faded, slowly enough that Jupiter stays in view while the sizes line names it. */
  closeIn: [3, 14.5],
  /** The camera swings from Face-on to Angled, once the sizes line is done. */
  turn: [14.5, 22.5],
  /** The outer planets fade out as the swing begins; the ecliptic's disc and its circle on the sky too, which only explain Face-on. */
  outerFadeOut: [14.5, 17.5],
  discFade: [14.5, 18.5],
  /** The Sun starts moving, on today's date, at the start of its path. */
  move: 24.5,
  /** It reaches its speed against nearby stars. */
  lsrRamp: [24.5, 32.5],
  /** The axis and arrowhead fade in as it starts. */
  axisFade: [24.5, 26.1],
  /** The outer planets' act: playback starts the span over, and they fade back in. */
  outer: 44.5,
  outerFadeIn: [44.5, 48.5],
  /** Mercury, Venus and Mars fade out meanwhile, leaving Earth's helix among the outer planets'. */
  innerFadeOut: [44.5, 48.5],
  /** The span grows to `INTRO_END_SPAN_YEARS`. */
  spanGrowth: [45.5, 64.5],
  /** The camera pulls back from the inner planets to take in every planet. */
  zoomOut: [44.5, 65.5],
  /** Playback starts the span over for the galaxy's act. */
  galaxy: 68.5,
  /** The Sun speeds up to its speed round the galaxy, turning as it does. */
  galacticRamp: [69.5, 81.5],
  /** The choice between watching again and exploring appears, and everything stops. */
  choice: 87.5,
} as const;

/** Each subtitle, and when it shows, before the narration holds any part. */
const BASE_SUBTITLES: readonly (readonly [SubtitleId, number, number])[] = [
  ["picture", 0.8, 6.5],
  ["sizes", 7, 14.5],
  ["notStill", 21.5, 25.7],
  ["nearbyStars", 26.5, 42.7],
  ["outerPlanets", 45.5, 66.7],
  ["galaxy", 69.5, 86.9],
];

/** How long after its subtitle appears a line is spoken, where it shouldn't start with it: the outer planets' once they're partway back in. */
const VOICE_DELAY: Partial<Record<SubtitleId, number>> = { outerPlanets: 1 };

/** How long a part runs on after its line has been spoken, so its subtitle doesn't go with the last syllable. */
export const VOICE_TAIL = 0.3;

type Times = { -readonly [K in keyof typeof BASE_TIMES]: (typeof BASE_TIMES)[K] extends number ? number : readonly [number, number] };

/** When everything in the intro happens, with each part held as long as its spoken line needs. */
export interface IntroTimeline {
  times: Times;
  subtitles: readonly (readonly [SubtitleId, number, number])[];
  /** When each line starts to be spoken: its subtitle's start, or later by `VOICE_DELAY`; the choice's as it appears. */
  voice: Record<NarrationLineId, number>;
  /** How long each part is held past its subtitle's end, so its line ends `VOICE_TAIL` before the subtitle does. */
  holds: Record<SubtitleId, number>;
}

/**
 * The timeline for spoken lines `clipSeconds` long. A part whose line runs
 * longer than its subtitle's window is held at the window's end: everything
 * from there on happens later by as much, and anything under way there (the
 * swing to Angled, say) is stretched to cover it, running slower rather than
 * stopping. A part with a shorter line, or none, keeps its length, so without
 * clips this is the timeline as written.
 */
export function introTimeline(clipSeconds: Partial<Record<NarrationLineId, number>> = {}): IntroTimeline {
  const holds = {} as Record<SubtitleId, number>;
  const points: (readonly [number, number])[] = [];
  for (const [id, from, to] of BASE_SUBTITLES) {
    const clip = clipSeconds[id];
    holds[id] = clip === undefined ? 0 : Math.max(0, (VOICE_DELAY[id] ?? 0) + clip + VOICE_TAIL - (to - from));
    if (holds[id] > 0) points.push([to, holds[id]]);
  }
  const shift = (t: number) => points.reduce((at, [point, hold]) => (point <= t ? at + hold : at), t);
  const times = Object.fromEntries(
    Object.entries(BASE_TIMES).map(([key, value]) => [key, typeof value === "number" ? shift(value) : [shift(value[0]), shift(value[1])]]),
  ) as unknown as Times;
  const subtitles = BASE_SUBTITLES.map(([id, from, to]) => [id, shift(from), shift(to)] as const);
  const voice = Object.fromEntries(subtitles.map(([id, from]) => [id, from + (VOICE_DELAY[id] ?? 0)])) as Record<NarrationLineId, number>;
  voice.choice = times.choice;
  return { times, subtitles, voice, holds };
}

/** The intro as it plays: held for the narration's clips as they were last generated. */
export const INTRO_TIMELINE = introTimeline(narrationClipSeconds());

/** When each thing happens, in seconds from the start. */
export const INTRO_TIMES = INTRO_TIMELINE.times;

/** How long the outro takes to bring the Sun back to nearby stars. */
export const OUTRO_SECONDS = 6;

/** How long a shot's labels show before fading, and how long they take to fade. */
export const LABEL_SECONDS = 3;
const LABEL_FADE_SECONDS = 1;
/**
 * The shots with labels, by when they start: Face-on, and Angled at nearby stars, as the swing settles a
 * second before it ends, so they're readable for a while before the Sun moves. None after: they'd get in
 * the way of the helices.
 */
const labelShots = (T: Times) => [0, T.turn[1] - 1];
/** The outro's share of the way to fading the outer planets out: the hand-over has only the inner planets. */
const OUTRO_OUTER_FADE = [0, 3] as const;
/** And to fading Mercury, Venus and Mars back in, as the hand-over has them. */
const OUTRO_INNER_FADE = [OUTRO_SECONDS - 3, OUTRO_SECONDS] as const;
/** The least the camera frames while it tracks the trail, in years, so it doesn't close in on the Sun at each restart. */
export const TRACK_MIN_YEARS = INTRO_SPAN_YEARS;

/** One moment of the intro: what the scene draws, where the Sun is along its path, and where the camera looks from. */
export interface IntroFrame {
  pitchAU: number;
  spanYears: number;
  /** Drawn while `outerFade` is above 0. */
  showOuterPlanets: boolean;
  /** How much the outer planets show, from 0 to 1. */
  outerFade: number;
  /** And Mercury, Venus and Mars: Earth shows throughout. */
  showInnerPlanets: boolean;
  innerFade: number;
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
  /** Whether the camera frames only what's been traced so far (at least `TRACK_MIN_YEARS`), rather than the whole span. */
  track: boolean;
  /** How much of the ecliptic's disc, and its circle on the sky, is drawn, from 0 to 1. */
  discFade: number;
  /** How much of the Sun's axis and arrowhead is drawn, from 0 to 1. */
  axisFade: number;
  /** How much the body labels show, from 0 to 1. */
  labels: number;
  subtitle: SubtitleId | null;
  /** The line being spoken: from its voice's start (`IntroTimeline.voice`) to its subtitle's end, or the choice's from its start. */
  voice: NarrationLineId | null;
  choice: boolean;
}

/** The intro at `t` seconds from its start; from the choice on, it stays as it was then. */
export function introAt(time: number, timeline: IntroTimeline = INTRO_TIMELINE): IntroFrame {
  const T = timeline.times;
  const t = Math.min(time, T.choice);
  const { pitchAU, sky, skyFrame } = sunAt(t, T);
  const moving = t >= T.move;
  const spanYears = t < T.outer ? INTRO_SPAN_YEARS : spanAt(t, T);
  const outerFade = t < T.outer ? 1 - ease(between(t, T.outerFadeOut)) : ease(between(t, T.outerFadeIn));
  const innerFade = 1 - ease(between(t, T.innerFadeOut));
  return {
    pitchAU,
    spanYears,
    showOuterPlanets: outerFade > 0,
    outerFade,
    showInnerPlanets: innerFade > 0,
    innerFade,
    isPlaying: t >= T.play && t < T.choice,
    sky,
    skyFrame,
    phase: phaseAt(t, spanYears, T),
    look: lookAt(t, sky, T),
    // Every planet Face-on, closing in on the inner planets, most of the way before the swing and the rest through it, then pulling back out.
    zoom: t < T.outer ? (1 - CLOSE_IN * ease(between(t, T.closeIn))) * (1 - ease(between(t, T.turn))) : ease(between(t, T.zoomOut)),
    track: t >= T.galaxy,
    discFade: moving ? 0 : 1 - ease(between(t, T.discFade)),
    axisFade: moving ? ease(between(t, T.axisFade)) : 0,
    // The second shot's labels are gone by the time the Sun moves, however short that leaves them.
    labels: shotLabels(t, labelShots(T)) * (1 - ease(between(t, [T.move - LABEL_FADE_SECONDS, T.move]))),
    subtitle: timeline.subtitles.find(([, from, to]) => t >= from && t < to)?.[0] ?? null,
    voice: t >= T.choice ? "choice" : (timeline.subtitles.find(([id, , to]) => t >= timeline.voice[id] && t < to)?.[0] ?? null),
    choice: t >= T.choice,
  };
}

/** The Sun's speed, and the way it heads: at rest, then nearby stars' speed, then turning to the galaxy's. */
function sunAt(t: number, T: Times): { pitchAU: number; sky: Sky; skyFrame: SkyFrameId } {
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

/** How far the camera closes in on the inner planets before the swing, as a share of the zoom. */
const CLOSE_IN = 0.7;

function spanAt(t: number, T: Times): number {
  return INTRO_SPAN_YEARS + (INTRO_END_SPAN_YEARS - INTRO_SPAN_YEARS) * ease(between(t, T.spanGrowth));
}

/** How much a label shows at `t`: fully for `LABEL_SECONDS` from the start of the latest of `shots`, fading in quickly and out slowly. */
function shotLabels(t: number, shots: readonly number[]): number {
  const start = shots.filter((s) => s <= t).at(-1);
  if (start === undefined) return 0;
  const into = t - start;
  const fadeIn = start === 0 ? 1 : ease(between(into, [0, 0.4]));
  return fadeIn * (1 - ease(between(into, [LABEL_SECONDS, LABEL_SECONDS + LABEL_FADE_SECONDS])));
}

/**
 * Where every body is, in Earth years from the epoch. At rest it runs at half
 * the app's rate, starting far enough before today to reach it as the Sun
 * starts moving; each act after that starts the span over and sweeps it once,
 * a held act a little slower.
 */
function phaseAt(t: number, spanYears: number, T: Times): number {
  if (t < T.move) return -REST_RATE * (T.move - Math.max(t, T.play));
  // The share of the act gone, times the span: always short of the span's end until the act's.
  if (t < T.outer) return INTRO_SPAN_YEARS * ((t - T.move) / (T.outer - T.move));
  if (t < T.galaxy) return spanYears * ((t - T.outer) / (T.galaxy - T.outer));
  // The galaxy's act ends just short of the span's end, as the choice stops everything.
  return INTRO_END_SPAN_YEARS * ((t - T.galaxy) / (T.choice - T.galaxy + GALAXY_ACT_OVERRUN));
}

/** How far past the choice the galaxy's act would end, in seconds, so the trail is nearly full when everything stops. */
const GALAXY_ACT_OVERRUN = 1;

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
function lookAt(t: number, sky: Sky, T: Times): Vec3 {
  if (t < T.galacticRamp[0]) return slerp(FACE_ON, ANGLED_LSR, swing(between(t, T.turn)));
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

/**
 * The outro, `seconds` after Start exploring: the Sun slowing and turning back
 * to nearby stars over the hand-over's 2-year span, traced afresh from its
 * start at `endRate` (the app's own rate for the view it hands over), so the
 * app carries on from where it leaves off. The labels and the controls come
 * back in its last second.
 */
export interface OutroFrame {
  pitchAU: number;
  sky: Sky;
  skyFrame: SkyFrameId;
  look: Vec3;
  phase: number;
  /** As in `IntroFrame`: the outer planets fade out, and the camera closes in on the inner ones. */
  showOuterPlanets: boolean;
  outerFade: number;
  showInnerPlanets: boolean;
  innerFade: number;
  zoom: number;
  /** The page's labels, which come back with the controls. */
  labels: number;
  /** The control bar fades in from here, as the scene reaches what it will show. */
  showControls: boolean;
}

export function outroAt(seconds: number, endRate: number): OutroFrame {
  const u = ease(between(seconds, [0, OUTRO_SECONDS]));
  const { pitchAU, sky } = turningSun(GALACTIC_PITCH, LSR_PITCH, u);
  const lastSecond = OUTRO_SECONDS - 1;
  const outerFade = 1 - ease(between(seconds, OUTRO_OUTER_FADE));
  const innerFade = ease(between(seconds, OUTRO_INNER_FADE));
  return {
    pitchAU,
    sky,
    skyFrame: sky === "galactic" ? "galactic" : "lsr",
    look: angledFor(sky),
    phase: Math.min(endRate * Math.min(seconds, OUTRO_SECONDS), INTRO_SPAN_YEARS * 0.99),
    showOuterPlanets: outerFade > 0,
    outerFade,
    showInnerPlanets: innerFade > 0,
    innerFade,
    zoom: 1 - u,
    labels: ease(between(seconds, [lastSecond, OUTRO_SECONDS])),
    showControls: seconds >= lastSecond,
  };
}

/** How much of each thing the intro fades shows, from 0 to 1. */
export interface IntroFades {
  /** The ecliptic's disc, and its circle on the sky. */
  disc: number;
  /** The Sun's axis and arrowhead. */
  axis: number;
  /** The body labels. */
  labels: number;
  /** The label at the arrow's tip. */
  apex: number;
  /** Each group of planets: their spheres, paths and labels. */
  inner: number;
  outer: number;
}

/** Outside the intro nothing is faded. */
export const NO_FADES: Readonly<IntroFades> = { disc: 1, axis: 1, labels: 1, apex: 1, inner: 1, outer: 1 };

/** What `frame` fades. The arrow's label never shows: the labels only show before the Sun moves, and the arrow only once it does. */
export function introFades(frame: IntroFrame): IntroFades {
  return { disc: frame.discFade, axis: frame.axisFade, labels: frame.labels, apex: 0, inner: frame.innerFade, outer: frame.outerFade };
}

/** What the outro fades: the Sun moves throughout, so the disc stays out and the axis in; the page's labels, the arrow's too, come back with the controls. */
export function outroFades(frame: OutroFrame): IntroFades {
  return { disc: 0, axis: 1, labels: frame.labels, apex: frame.labels, inner: frame.innerFade, outer: frame.outerFade };
}

/**
 * How much a label shows under `fades`: the arrow's tip's by `apex`, a velocity
 * arrow's always (the intro never draws them), a planet's by the labels' and
 * its group's, and the Sun's and Earth's by the labels'.
 */
export function labelFade(kind: "apex" | "velocity" | "body", group: PlanetGroup | null, fades: Readonly<IntroFades>): number {
  if (kind === "apex") return fades.apex;
  if (kind === "velocity") return 1;
  return group ? fades.labels * fades[group] : fades.labels;
}

/** What the scene draws during the intro, from the view it started from: the velocity arrows and True Sizes off (its subtitles say the bodies are drawn far larger than they are), the planets while they show. */
export function introView(base: ViewState, frame: Pick<IntroFrame, "pitchAU" | "spanYears" | "isPlaying" | "skyFrame" | "showOuterPlanets" | "showInnerPlanets">): ViewState {
  return {
    ...base,
    pitchAU: frame.pitchAU,
    spanYears: frame.spanYears,
    showOuterPlanets: frame.showOuterPlanets,
    showInnerPlanets: frame.showInnerPlanets,
    isPlaying: frame.isPlaying,
    skyFrame: frame.skyFrame,
    preset: null,
    showVelocities: false,
    trueSize: false,
  };
}

/** The view the outro draws `seconds` in, for the page's view `base`: at its end, the view `introEndView` hands over, so the scene needn't rebuild the paths then. */
export function outroView(base: ViewState, o: OutroFrame): ViewState {
  return introView(base, { pitchAU: o.pitchAU, spanYears: INTRO_SPAN_YEARS, isPlaying: true, skyFrame: o.skyFrame, showOuterPlanets: o.showOuterPlanets, showInnerPlanets: o.showInnerPlanets });
}

/** The view a first visit's intro hands over on Start exploring or Skip: back at nearby stars, with Earth and the inner planets over 2 years. */
export function introEndView(view: ViewState): ViewState {
  return {
    ...view,
    pitchAU: LSR_PITCH,
    preset: "lsr",
    skyFrame: "lsr",
    spanYears: INTRO_SPAN_YEARS,
    showInnerPlanets: true,
    showOuterPlanets: false,
    showVelocities: false,
  };
}

/**
 * How the intro's camera reaches its next goal: `"cut"` straight there when
 * playback starts the span over (the bodies jump anyway, and a glide back along
 * the path would sweep across empty sky); `"glide"` when the Sun starts moving
 * (what's framed changes from the ecliptic's disc to the axis); else `"follow"`.
 */
export function cameraMove(wasAtRest: boolean, atRest: boolean, lastPhase: number, phase: number): "cut" | "glide" | "follow" {
  if (wasAtRest !== atRest) return "glide";
  if (!atRest && phase < lastPhase) return "cut";
  return "follow";
}

const NEPTUNE = PLANETS.find((p) => p.id === "neptune")!;

/** A speed as the help gives it, with a no-break space, so a subtitle's line never ends between the number and its unit. */
const speed = (pitchAU: number) => formatKms(sunSpeedKms(pitchAU)).replace(" ", "\u00a0");

/** Each subtitle's words; the speeds come from the presets, as the help's do. */
export const SUBTITLE_TEXT: Record<SubtitleId, string> = {
  picture: "This is how we usually picture the planets: going round a Sun that stands still.",
  sizes: "The planets are drawn far larger than they are: next to their orbits, even Jupiter would be too small to see.",
  notStill: "But the Sun isn’t still.",
  nearbyStars: `Measured against the stars around it, the Sun moves at ${speed(LSR_PITCH)} toward Hercules, taking the planets along. From the point of view of an observer at rest, their trajectories would appear to be helices.`,
  outerPlanets: `The farther out a planet, the longer its year, and the farther apart its coils: one turn of Neptune’s, the violet line, takes ${Math.round(NEPTUNE.periodYr)} years.`,
  galaxy: `Measured against the center of the Milky Way, the Sun moves at ${speed(GALACTIC_PITCH)}, toward Cygnus rather than Hercules. The helices stretch out almost straight.`,
};

export const CHOICE_TEXT = "Now try it yourself: change the Sun’s speed, the time span and the view.";

/** Where `t` is between `range`'s ends, from 0 to 1. */
function between(t: number, [from, to]: readonly [number, number]): number {
  return Math.min(1, Math.max(0, (t - from) / (to - from)));
}

/** Smoothstep: eased in and out. */
function ease(u: number): number {
  return u * u * (3 - 2 * u);
}
