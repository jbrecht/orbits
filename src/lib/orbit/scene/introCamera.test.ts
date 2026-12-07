import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tracedBounds, type FitPoint } from "../cameraFit";
import {
  anglesFrom,
  cameraMove,
  introAt,
  introEndView,
  introTimeline,
  introView,
  INTRO_TIMELINE,
  outroAt,
  outroView,
  OUTRO_SECONDS,
  TRACK_MIN_YEARS,
  VOICE_TAIL,
  type IntroFrame,
  type IntroTimeline,
} from "../intro";
import { bodyPosition, helixFrame, playbackRate, sceneOrbits, sunX } from "../physics";
import { EARTH_SPHERE_RADIUS, PLANETS, SUN_SPHERE_RADIUS, planetReach } from "../bodies";
import { orbitsAt } from "../ephemeris";
import { NARRATION } from "../narrationManifest";
import { orbitalPlane, type Sky } from "../sky";
import { INITIAL_VIEW, sunAtRest, type ViewState } from "../view";
import { topPanels, viewBand, viewInsets } from "../viewBand";
import { fitFlipped, introGoal, type IntroGoal } from "./introCamera";
import { OrbitCameraController, viewAngles, viewBounds, type FitWindow, type Placement } from "./OrbitCameraController";

// The intro's camera goal, stepped through its timeline as OrbitScene.stepIntro does, on the pages
// arrowheadsClear.test.ts fits: the info panel and the Help button at the top, grown by OrbitScene's 12 px margin
// before a fit, and the control bar's top 189 px above the bottom (hidden while the intro plays, but still
// measured, so fits leave its room). Until the choice, the intro's corner, mute at the Help button's place and Skip
// intro to its left, reaches further left: 176 px wide, measured in headless Chrome at 1440×900. At the choice only mute
// is left there, the Help button's size. The label sizes are those
// arrowheadsClear tries: labels off, the size used before they're measured, and one wider than any measured.
//
// It's the goal that's checked, with the camera placed on it. After a jump the scene's camera glides to the
// goal over about a second (`follow`), and where it is meanwhile isn't checked here.
const MARGIN = 12;
const LABEL_SIZES = [
  { width: 0, height: 0 },
  { width: 80, height: 24 },
  { width: 200, height: 32 },
];
type LabelSize = (typeof LABEL_SIZES)[number];
const PAGES = [
  { width: 1440, height: 900 },
  { width: 1440, height: 745 },
  { width: 1280, height: 720 },
].map(({ width, height }) => ({
  width,
  height,
  barTop: height - 189,
  panels: [
    { left: 20, top: 20, right: 379, bottom: 147 },
    { left: width - 56, top: 20, right: width - 20, bottom: 56 },
  ],
  skipIntro: { left: width - 196, top: 20, right: width - 20, bottom: 56 },
}));
type Page = (typeof PAGES)[number];
// J2000, as INITIAL_VIEW has it, and a load date: the page's view as a first visit starts the intro from it.
const BASES: ViewState[] = [INITIAL_VIEW, { ...INITIAL_VIEW, epoch: Date.UTC(2026, 11, 1) }];
const STEP = 0.1;

let camera: THREE.PerspectiveCamera;
let controls: OrbitCameraController;

beforeEach(() => {
  const target = { addEventListener() {}, removeEventListener() {} };
  vi.stubGlobal("window", target);
  camera = new THREE.PerspectiveCamera(45, 1, 0.1, 30000);
  controls = new OrbitCameraController(camera, target as unknown as HTMLElement);
});

afterEach(() => vi.unstubAllGlobals());

/** The panels over the top of `page`: with Skip intro until the choice. */
const panelsOn = (page: Page, skipIntro: boolean) => (skipIntro ? [...page.panels, page.skipIntro] : page.panels);

/** The window OrbitScene fits in on `page`. */
function fitWindow(page: Page, labelSize: LabelSize, skipIntro: boolean): FitWindow {
  const { width, height } = page;
  camera.aspect = width / height;
  const grown = panelsOn(page, skipIntro).map((r) => ({ left: r.left - MARGIN, top: r.top - MARGIN, right: r.right + MARGIN, bottom: r.bottom + MARGIN }));
  return { width, height, insets: viewInsets(height, page.barTop, grown), panels: topPanels(height, grown), labelSize };
}

/** One frame of the intro or the outro: what `stepIntro` gives `frameIntro`, and how the camera gets to its goal. */
interface Frame {
  at: string;
  view: ViewState;
  sky: Sky;
  zoom: number;
  track: boolean;
  phase: number;
  /** How much the body labels show, from 0 to 1, and whether this is the outro. */
  labels: number;
  outro: boolean;
  /** Whether Skip intro is up: until the choice. */
  skipIntro: boolean;
  goal: IntroGoal;
  /** Whether the scene cuts or glides to this goal rather than following it: the goal may leap. */
  jump: boolean;
  /** Where the scene's camera is, having cut to the goal or followed it as `frameIntro` does, a `STEP` at a time. */
  camera: Placement;
}

/** Every frame of the intro to the choice and then of the outro, `STEP` apart, from the page's view `base` on `page`. */
function* frames(base: ViewState, page: Page, labelSize: LabelSize, timeline: IntroTimeline = INTRO_TIMELINE): Generator<Frame> {
  let last: Frame | null = null;
  const frame = (at: string, view: ViewState, timeline: Pick<IntroFrame, "sky" | "look" | "zoom" | "track" | "phase" | "labels">, outro: boolean, skipIntro: boolean): Frame => {
    const { sky, look, zoom, track, phase, labels } = timeline;
    const goal = introGoal(controls, view, sky, anglesFrom(look), zoom, track, phase, fitWindow(page, labelSize, skipIntro));
    // The first frame snaps.
    const move = last ? cameraMove(sunAtRest(last.view.pitchAU), sunAtRest(view.pitchAU), last.phase, phase) : "cut";
    const jump = move !== "follow" || fitFlipped(last?.goal ?? null, goal);
    if (!last || move === "cut") {
      controls.stopFollowing();
      controls.place(goal.placement);
    } else {
      controls.follow(goal.placement, STEP, jump ? last.camera : undefined);
    }
    last = { at, view, sky, zoom, track, phase, labels, outro, skipIntro, goal, jump, camera: controls.placement() };
    return last;
  };
  for (let i = 0; i <= Math.round(timeline.times.choice / STEP); i++) {
    const f = introAt(i * STEP, timeline);
    yield frame(`intro ${(i * STEP).toFixed(1)} s`, introView(base, f), f, false, !f.choice);
  }
  // By the outro the page's view is the one it hands over, whose rate the scene traces at.
  const endRate = playbackRate(introEndView(base));
  for (let i = 1; i <= Math.round(OUTRO_SECONDS / STEP); i++) {
    const o = outroAt(i * STEP, endRate);
    yield frame(`outro ${(i * STEP).toFixed(1)} s`, outroView(base, o), { ...o, track: false }, true, false);
  }
}

/** How far the camera moves from `a` to `b`, as the largest of: its target's move as a share of its distance, its distance's log ratio, its turn in radians, and its shift as a share of the view's height. */
function moved(a: Placement, b: Placement, height: number): number {
  const target = Math.hypot(b.target[0] - a.target[0], b.target[1] - a.target[1], b.target[2] - a.target[2]) / Math.min(a.radius, b.radius);
  return Math.max(target, Math.abs(Math.log(b.radius / a.radius)), Math.abs(b.theta - a.theta), Math.abs(b.phi - a.phi), Math.abs(b.shift - a.shift) / height);
}

/** The points a fit of `view` frames, as `introGoal` makes it. */
function framed(f: Frame, shown: Partial<ViewState>): FitPoint[] {
  const view = { ...f.view, ...shown };
  return (f.track ? tracedBounds(view, Math.max(f.phase, TRACK_MIN_YEARS), f.sky) : viewBounds(view, "angled", f.sky)).points!;
}

/** Where the Sun, Earth and the planets in frame are at `f`'s phase, each with its sphere: the outer planets count only once the camera has pulled all the way back. */
function bodiesNow(f: Frame): FitPoint[] {
  const frame = helixFrame(f.view.pitchAU, f.view.spanYears);
  const orbits = sceneOrbits(orbitalPlane(f.sky), orbitsAt(f.view.epoch));
  const planets = PLANETS.filter((p) => (p.group === "inner" ? f.view.showInnerPlanets : f.zoom === 1 && f.view.showOuterPlanets));
  return [
    { p: [sunX(frame, f.phase), 0, 0], pad: SUN_SPHERE_RADIUS },
    { p: bodyPosition(orbits, frame, "earth", f.phase), pad: EARTH_SPHERE_RADIUS },
    ...planets.map((p) => ({ p: bodyPosition(orbits, frame, p, f.phase), pad: planetReach(p) })),
  ];
}

const CASES = BASES.flatMap((base) =>
  PAGES.flatMap((page) =>
    LABEL_SIZES.map((labelSize) => [`${page.width}×${page.height}`, labelSize.width, new Date(base.epoch).toISOString().slice(0, 10), base, page, labelSize] as const),
  ),
);

/**
 * The most an unflagged goal may move in one `STEP` (see `moved`). The fastest it does is about 0.07: the swing
 * from Face-on at its quickest, and the outro closing in. A fit moving below the panels unflagged, the Sun
 * starting to move, or playback starting over would move it 0.1 to 3.
 */
const MAX_STEP = 0.09;

/** Steps the camera's goal through the intro on `timeline` and the outro, checking that what it frames stays in view and clear of the panels, and that it moves smoothly except where it cuts or glides. */
function checkIntroCamera(base: ViewState, page: Page, labelSize: LabelSize, timeline: IntroTimeline = INTRO_TIMELINE) {
  // The insets are the same with the intro's corner and without: it's no taller than the Help button.
  const { insets } = fitWindow(page, labelSize, false);
  const aboveBar = viewBand(page.height, insets, false);
  const leaps: string[] = [];
  const outOfView: string[] = [];
  const underPanel: string[] = [];
  let last: Frame | null = null;
  for (const f of frames(base, page, labelSize, timeline)) {
    if (last && !f.jump) {
      const step = moved(last.goal.placement, f.goal.placement, page.height);
      if (step > MAX_STEP) leaps.push(`${f.at}: ${step.toFixed(3)}`);
    }
    controls.place(f.goal.placement);
    const visible = (points: FitPoint[]) => points.filter((q) => q.on !== "label" || f.labels > 0);
    const panels = panelsOn(page, f.skipIntro);
    const covered = (points: FitPoint[]) => controls.covers(visible(points), panels, page.width, page.height, labelSize);
    const inner = framed(f, { showInnerPlanets: true, showOuterPlanets: false });
    if (f.zoom === 0 || f.zoom === 1) {
      // The goal is one fit: everything it frames is inside the band that fit filled.
      const points = f.zoom === 1 ? framed(f, { showInnerPlanets: true, showOuterPlanets: true }) : inner;
      const band = viewBand(page.height, insets, f.goal.belowPanels);
      if (!controls.shows(points, band.visibleFraction, band.topFraction)) outOfView.push(`${f.at}: the fit's points`);
      if (covered(points)) underPanel.push(`${f.at}: the fit's points`);
    } else {
      // Between the two fits, what the inner planets' fit frames stays above the bar.
      if (!controls.shows(inner, aboveBar.visibleFraction)) outOfView.push(`${f.at}: the inner planets' paths, zoom ${f.zoom.toFixed(2)}`);
      // And clear of the panels.
      if (covered(inner)) underPanel.push(`${f.at}: the inner planets' paths, zoom ${f.zoom.toFixed(2)}`);
    }
    const bodies = bodiesNow(f);
    if (!controls.shows(bodies, aboveBar.visibleFraction)) outOfView.push(`${f.at}: a body`);
    if (controls.covers(bodies, panels, page.width, page.height)) underPanel.push(`${f.at}: a body`);
    last = f;
  }
  expect(leaps).toEqual([]);
  expect(outOfView).toEqual([]);
  expect(underPanel).toEqual([]);
}

/** A timeline with every part held 4 s, longer than any clip is likely to need. */
function everyPartHeld(): IntroTimeline {
  const written = introTimeline();
  return introTimeline(Object.fromEntries(written.subtitles.map(([id, , to]) => [id, to - written.voice[id] - VOICE_TAIL + 4])));
}

describe("the intro's camera", () => {
  it.each(CASES)(
    "keeps what it frames in view and clear of the panels, and moves smoothly except where it cuts or glides, at %s with %i px labels from %s",
    (_, __, ___, base, page, labelSize) => checkIntroCamera(base, page, labelSize),
    60000,
  );

  it("does the same with every part held for a long line", () => checkIntroCamera(BASES[1], PAGES[2], LABEL_SIZES[1], everyPartHeld()), 60000);

  it.each(CASES)("keeps Jupiter drawn and in view while the sizes line names it, at %s with %i px labels from %s", (_, __, ___, base, page, labelSize) => {
    const jupiter = PLANETS.find((p) => p.id === "jupiter")!;
    const from = INTRO_TIMELINE.voice.sizes;
    const missing: string[] = [];
    for (let t = from; t <= from + NARRATION.lines.sizes!.seconds; t += STEP) {
      const f = introAt(t);
      const view = introView(base, f);
      const goal = introGoal(controls, view, f.sky, anglesFrom(f.look), f.zoom, f.track, f.phase, fitWindow(page, labelSize, true));
      controls.place(goal.placement);
      const p = bodyPosition(sceneOrbits(orbitalPlane(f.sky), orbitsAt(view.epoch)), helixFrame(view.pitchAU, view.spanYears), jupiter, f.phase);
      const band = viewBand(page.height, fitWindow(page, labelSize, true).insets, goal.belowPanels);
      if (f.outerFade < 1 || !controls.shows([{ p, pad: planetReach(jupiter) }], band.visibleFraction, band.topFraction)) missing.push(t.toFixed(1));
    }
    expect(missing).toEqual([]);
  });

  it.each(CASES)("ends the outro on the Angled fit of the view it hands over, at %s with %i px labels from %s", (_, __, ___, base, page, labelSize) => {
    const area = fitWindow(page, labelSize, false);
    const o = outroAt(OUTRO_SECONDS, playbackRate(introEndView(base)));
    const goal = introGoal(controls, outroView(base, o), o.sky, anglesFrom(o.look), o.zoom, false, o.phase, area);
    // As OrbitScene.fitCamera("angled") fits it.
    const end = introEndView(base);
    const { belowPanels } = controls.fitInWindow(viewBounds(end, "angled"), area, viewAngles("angled", end.skyFrame));
    const fitted = controls.placement();
    expect(goal.belowPanels).toBe(belowPanels);
    expect(goal.placement.radius / fitted.radius).toBeCloseTo(1, 9);
    for (let i = 0; i < 3; i++) expect(goal.placement.target[i] - fitted.target[i]).toBeCloseTo(0, 6);
    expect(goal.placement.theta).toBeCloseTo(fitted.theta, 9);
    expect(goal.placement.phi).toBeCloseTo(fitted.phi, 9);
    expect(goal.placement.shift).toBe(fitted.shift);
  });

  // finishOutro stops following and fits Angled, which is the outro's last goal (above): any glide still
  // under way then is cut short, and everything on screen jumps by what was left of it.
  it.each(CASES)("has caught up with its goal by the time the outro hands over, at %s with %i px labels from %s", (_, __, ___, base, page, labelSize) => {
    let end: Frame | null = null;
    for (const f of frames(base, page, labelSize)) end = f;
    expect(end!.at).toBe(`outro ${OUTRO_SECONDS.toFixed(1)} s`);
    // By `moved`'s measure. What's left, at most 7 px of the view's height, is from a fit of the two changing its
    // band in the outro's last second, which the camera glides out; lowering the goal a whole band at once where
    // the placement between the fits is covered, rather than as far as clears, would leave up to 0.026.
    expect(moved(end!.camera, end!.goal.placement, page.height)).toBeLessThan(0.01);
  });
});

describe("fitFlipped", () => {
  const fits = (innerBelow: boolean | null, allBelow: boolean) => ({ innerBelow, allBelow });

  it("is false on the first frame, and while both fits stay where they were", () => {
    expect(fitFlipped(null, fits(true, false))).toBe(false);
    expect(fitFlipped(fits(true, false), fits(true, false))).toBe(false);
  });

  it("is true when either fit moves below the panels, or out from below them", () => {
    expect(fitFlipped(fits(false, false), fits(true, false))).toBe(true);
    expect(fitFlipped(fits(false, true), fits(false, false))).toBe(true);
  });

  it("doesn't count the inner planets' fit starting or stopping being made", () => {
    expect(fitFlipped(fits(null, true), fits(false, true))).toBe(false);
    expect(fitFlipped(fits(true, false), fits(null, false))).toBe(false);
  });
});
