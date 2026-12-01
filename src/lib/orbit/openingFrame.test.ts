import { describe, expect, it } from "vitest";
import {
  EARTH_GLOW_RADIUS,
  EARTH_LABEL_LIFT,
  EARTH_SPHERE_RADIUS,
  SUN_GLOW_RADIUS,
  SUN_LABEL_DROP,
  SUN_SPHERE_RADIUS,
} from "./bodies";
import { fitBounds, type Vec3 } from "./cameraFit";
import { RADIUS_UNITS } from "./constants";
import { startLongitudes } from "./ephemeris";
import {
  LOOK_AHEAD_SAMPLES,
  LOOK_AHEAD_SECONDS,
  MAX_REACH_PX,
  fadeOverlappingLabels,
  placeSunAndEarthLabels,
  type LabelBox,
  type ScreenSegment,
  type SunEarthAhead,
  type SunEarthLabelState,
} from "./labelLayout";
import { bodyOffset, helixFrame, orbitOffset, playbackAhead, playbackRate, sunX } from "./physics";
import { FIT_FILL, viewAngles, viewBounds, type CameraView } from "./scene/OrbitCameraController";
import { orbitalPlane } from "./sky";
import { velocityArrows } from "./velocities";
import { INITIAL_VIEW, PRESETS, velocitiesShown, type ViewState } from "./view";

// The Sun's and Earth's labels about as a view shows them: the camera where the fit that fills the height
// above the control bar leaves it (not the further-back fit `OrbitScene` takes when that one puts something
// under the panels at the top), the labels at about their real sizes, placed and faded as `OrbitScene` does
// each frame, looking ahead while playing (without the slide between places, which doesn't change what
// fades, or the arrows' labels).
const WINDOWS = [
  { width: 1440, height: 900, bar: 130 },
  { width: 1600, height: 1000, bar: 250 },
];
const SUN_LABEL = { width: 45, height: 26 };
const EARTH_LABEL = { width: 56, height: 26 };
const MARGIN = 12;
const GAP = 3;
const SHAFT_CLEARANCE = 4;

const WEEKLY = Array.from({ length: 53 }, (_, week) => Date.UTC(2026, 0, 1) + week * 7 * 86_400_000);
const day = (epoch: number) => new Date(epoch).toISOString().slice(0, 10);

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const preset = (id: "lsr" | "galactic" | "heliocentric", rest: Partial<ViewState> = {}): Partial<ViewState> => {
  const p = PRESETS.find((p) => p.id === id)!;
  return { preset: id, pitchAU: p.pitchAU, ...(p.skyFrame ? { skyFrame: p.skyFrame } : {}), ...rest };
};
/** Heliocentric with the velocity arrows shown, which the Sun's label has to keep off. */
const withArrows = (rest: Partial<ViewState> = {}) => preset("heliocentric", { showVelocities: true, ...rest });

/** Projects world points to CSS pixels for `view`'s fit from `cameraView` in `window`. */
function camera(view: ViewState, { width, height, bar }: (typeof WINDOWS)[number], cameraView: CameraView) {
  const { theta, phi } = viewAngles(cameraView, view.skyFrame);
  const fit = fitBounds(viewBounds(view, cameraView), {
    fovDeg: 45,
    aspect: width / height,
    visibleFraction: (height - bar) / height,
    theta,
    phi,
    fill: FIT_FILL,
  });
  const back: Vec3 = [Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta)];
  const flat = Math.hypot(back[0], back[2]);
  const right: Vec3 = [back[2] / flat, 0, -back[0] / flat];
  const up = cross(back, right);
  const eye = fit.target.map((t, i) => t + back[i] * fit.distance) as Vec3;
  const k = height / 2 / Math.tan((45 * Math.PI) / 360);
  return (p: Vec3) => {
    const c: Vec3 = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
    const depth = -dot(c, back);
    return { x: width / 2 + (dot(c, right) / depth) * k, y: height / 2 - bar / 2 - (dot(c, up) / depth) * k, depth, scale: k / depth };
  };
}

// The camera depends only on the view, the window and where it looks from, not on the time.
const cameras = new Map<string, ReturnType<typeof camera>>();
function cachedCamera(view: ViewState, window: (typeof WINDOWS)[number], cameraView: CameraView) {
  const key = JSON.stringify([view, window, cameraView]);
  let project = cameras.get(key);
  if (!project) cameras.set(key, (project = camera(view, window, cameraView)));
  return project;
}

/** Whether a line comes within `clear` of a box, sampled along its length. */
function lineNearBox(s: ScreenSegment, b: LabelBox, clear: number) {
  for (let i = 0; i <= 200; i++) {
    const x = s.x1 + ((s.x2 - s.x1) * i) / 200;
    const y = s.y1 + ((s.y2 - s.y1) * i) / 200;
    if (Math.abs(x - b.x) < b.width / 2 + clear && Math.abs(y - b.y) < b.height / 2 + clear) return true;
  }
  return false;
}

interface Frame {
  sun: LabelBox;
  earth: LabelBox;
  /** Where Earth's label is drawn relative to Earth. */
  earthLabelOffset: { x: number; y: number };
  /** How far Earth's label is from Earth's disc, edge to edge. */
  earthLabelReach: number;
  /** The layout's state after this frame. */
  state: SunEarthLabelState;
  /** What's wrong with the labels on this frame, if anything. */
  problems: string[];
  /** The share of Earth's sphere, across, that shows past the edge of the Sun's when Earth is behind it; Infinity when it's in front. */
  earthShowing: number;
}

/**
 * One frame's labels, `years` after the epoch, seen from `cameraView`; `state` carries from the frame before.
 * `playing` looks ahead as `OrbitScene` does during playback.
 */
function frame(
  view: ViewState,
  window: (typeof WINDOWS)[number],
  years: number,
  state: SunEarthLabelState,
  dt: number,
  cameraView: CameraView = "angled",
  playing = false,
): Frame {
  const project = cachedCamera(view, window, cameraView);
  const helix = helixFrame(view.pitchAU, view.spanYears);
  const plane = orbitalPlane(view.skyFrame);
  const start = startLongitudes(view.epoch);
  const discs = (t: number) => {
    const x = sunX(helix, t);
    const offset = bodyOffset(plane, start, "earth", t);
    const sunPx = project([x, 0, 0]);
    const earthPx = project([x + offset[0], offset[1], offset[2]]);
    return {
      x,
      earthAt: [x + offset[0], offset[1], offset[2]] as Vec3,
      sunPx,
      earthPx,
      sun: { x: sunPx.x, y: sunPx.y, r: SUN_GLOW_RADIUS * sunPx.scale, priority: 1 },
      earth: { x: earthPx.x, y: earthPx.y, r: EARTH_GLOW_RADIUS * earthPx.scale, priority: 2 },
    };
  };
  const { x, earthAt, sunPx, earthPx, sun: sunDisc, earth: earthDisc } = discs(years);
  // As `OrbitScene.projectAhead` looks.
  const yearsAhead = playbackAhead(years, LOOK_AHEAD_SECONDS, view);
  const ahead: SunEarthAhead[] = playing
    ? Array.from({ length: LOOK_AHEAD_SAMPLES }, (_, k) => {
        const t = (yearsAhead * (k + 1)) / LOOK_AHEAD_SAMPLES;
        return { seconds: t / playbackRate(view), ...discs(years + t) };
      })
    : [];
  const label = (at: Vec3, size: { width: number; height: number }, priority: number): LabelBox => {
    const p = project(at);
    return { x: p.x, y: p.y, ...size, depth: p.depth, priority, shown: true, faded: false };
  };
  const sun = label([x, -SUN_LABEL_DROP, 0], SUN_LABEL, 1);
  const earth = label([earthAt[0], earthAt[1] + EARTH_LABEL_LIFT, earthAt[2]], EARTH_LABEL, 2);
  const ring = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (let i = 0; i < 64; i++) {
    const r = orbitOffset(plane, RADIUS_UNITS, i / 64, 1);
    const p = project([x + r[0], r[1], r[2]]);
    ring.left = Math.min(ring.left, p.x);
    ring.right = Math.max(ring.right, p.x);
    ring.top = Math.min(ring.top, p.y);
    ring.bottom = Math.max(ring.bottom, p.y);
  }
  const shafts: ScreenSegment[] = (velocitiesShown(view) ? velocityArrows(view.skyFrame) : []).map((a) => {
    const from = project(a.start);
    const to = project(a.tip);
    return { x1: from.x, y1: from.y, x2: to.x, y2: to.y, r: SHAFT_CLEARANCE };
  });
  const area = { left: MARGIN, top: MARGIN, right: window.width - MARGIN, bottom: window.height - window.bar - MARGIN };
  placeSunAndEarthLabels(sun, earth, sunDisc, earthDisc, ring, area, state, dt, GAP, shafts, ahead);
  const placed = {
    sun: { ...sun },
    earth: { ...earth },
    earthLabelOffset: { x: earth.x - earthDisc.x, y: earth.y - earthDisc.y },
    earthLabelReach:
      Math.hypot(Math.max(Math.abs(earth.x - earthDisc.x) - earth.width / 2, 0), Math.max(Math.abs(earth.y - earthDisc.y) - earth.height / 2, 0)) -
      earthDisc.r,
  };
  fadeOverlappingLabels([sun, earth], undefined, [sunDisc, earthDisc]);

  const problems: string[] = [];
  if (sun.faded) problems.push("the Sun's label is faded");
  if (earth.faded) problems.push("Earth's label is faded");
  if (Math.abs(sun.x - earth.x) * 2 < sun.width + earth.width && Math.abs(sun.y - earth.y) * 2 < sun.height + earth.height) {
    problems.push("the labels overlap");
  }
  for (const [name, b] of [["the Sun's", sun], ["Earth's", earth]] as const) {
    if (b.x - b.width / 2 < area.left || b.x + b.width / 2 > area.right || b.y - b.height / 2 < area.top || b.y + b.height / 2 > area.bottom) {
      problems.push(`${name} label is outside the view`);
    }
  }
  // A label in its own place below the Sun is as it always was; only one that stepped aside must clear the arrows.
  if (state.sunSpot >= 0 && shafts.some((s) => lineNearBox(s, sun, SHAFT_CLEARANCE))) problems.push("the Sun's label is on a velocity arrow");
  const earthShowing =
    earthPx.depth < sunPx.depth
      ? Infinity
      : (Math.hypot(earthPx.x - sunPx.x, earthPx.y - sunPx.y) + EARTH_SPHERE_RADIUS * earthPx.scale - SUN_SPHERE_RADIUS * sunPx.scale) /
        (2 * EARTH_SPHERE_RADIUS * earthPx.scale);
  return { ...placed, state: { ...state }, problems, earthShowing };
}

const fresh = (): SunEarthLabelState => ({ cluster: false, clusterBelow: false, spot: -1, spotAge: 0, sunSpot: -1 });

describe.each(WINDOWS)("the Sun's and Earth's labels, in a $width × $height window", (window) => {
  /** The opening frame on a load date each week of 2026: what a viewer with reduced motion stays on. */
  const openingFrames = (base: Partial<ViewState>) =>
    WEEKLY.map((epoch) => ({ epoch, ...frame({ ...INITIAL_VIEW, ...base, epoch }, window, 0, fresh(), 0) }));
  /** Each frame of two orbits of playback from `epoch`, at 60 frames a second, seen from `cameraView`. */
  const playback = (base: Partial<ViewState>, epoch: number, playbackSpeed = 1, cameraView: CameraView = "angled") => {
    const view = { ...INITIAL_VIEW, ...base, epoch, playbackSpeed };
    const state = fresh();
    const dt = 1 / 60;
    const perFrame = playbackRate(view) * dt;
    return Array.from({ length: Math.ceil(2 / perFrame) }, (_, i) => ({
      years: i * perFrame,
      seconds: i * dt,
      ...frame(view, window, i * perFrame, state, dt, cameraView, true),
    }));
  };
  const bad = (frames: readonly { epoch?: number; years?: number; problems: string[] }[]) =>
    frames
      .filter((f) => f.problems.length > 0)
      .map((f) => `${f.epoch === undefined ? `${f.years!.toFixed(3)} yr` : day(f.epoch)}: ${f.problems.join(", ")}`);

  it("are both readable on the opening frame at Nearby Stars, whatever the load date", () => {
    const frames = openingFrames(preset("lsr"));
    expect(bad(frames)).toEqual([]);
    // On some dates Earth is under the Sun, where the Sun's label is, and the label has stepped aside.
    const stepped = frames.filter((f) => f.state.sunSpot >= 0).length;
    expect(stepped).toBeGreaterThan(5);
    expect(stepped).toBeLessThan(frames.length / 2);
  });

  it("stay readable through two orbits of playback at Nearby Stars", () => {
    const frames = playback(preset("lsr"), WEEKLY[0]);
    expect(bad(frames)).toEqual([]);
    expect(frames.some((f) => f.state.sunSpot >= 0)).toBe(true);
    expect(frames.some((f) => f.state.sunSpot < 0)).toBe(true);
  });

  it.each(["lsr", "galactic"] as const)("are both readable with the Sun at rest in the %s sky, and clear of the velocity arrows when shown", (skyFrame) => {
    for (const base of [preset("heliocentric", { skyFrame }), withArrows({ skyFrame })]) {
      expect(bad(openingFrames(base))).toEqual([]);
      expect(bad(playback(base, WEEKLY[0]))).toEqual([]);
    }
  });

  it.each([1, 4])("the Sun's label changes place twice an orbit at %s× speed, half an orbit apart", (speed) => {
    for (const base of [preset("lsr"), withArrows(), withArrows({ skyFrame: "galactic" })]) {
      const frames = playback(base, WEEKLY[0], speed);
      const moves: number[] = [];
      for (let i = 1; i < frames.length; i++) {
        if (Math.hypot(frames[i].sun.x - frames[i - 1].sun.x, frames[i].sun.y - frames[i - 1].sun.y) > 20) moves.push(frames[i].years);
      }
      // Two orbits: out, back, out, back, give or take the one under way at either end.
      expect(moves.length).toBeGreaterThanOrEqual(3);
      expect(moves.length).toBeLessThanOrEqual(4);
      for (let i = 1; i < moves.length; i++) expect(moves[i] - moves[i - 1]).toBeGreaterThan(0.25);
    }
  });

  it("comes with Earth never wholly behind the Sun, though it passes behind its edge", () => {
    const frames = [
      ...openingFrames(preset("lsr")),
      ...playback(withArrows(), WEEKLY[0]),
      ...playback(withArrows({ skyFrame: "galactic" }), WEEKLY[0]),
    ];
    const least = Math.min(...frames.map((f) => f.earthShowing));
    // At its most hidden, about 37% of Earth's width still shows.
    expect(least).toBeGreaterThan(0.3);
    expect(least).toBeLessThan(1);
  });

  // Where a spot near Earth is clear, Earth's label waits there and moves on later, rather than go straight to one
  // farther away to make a single move (Decision, John, 2026-12-01).
  describe.each([
    { name: "Angled, the default view", base: preset("lsr"), cameraView: "angled" as const },
    { name: "Side", base: preset("lsr"), cameraView: "side" as const },
    { name: "Heliocentric with the inner planets", base: withArrows({ showInnerPlanets: true }), cameraView: "angled" as const },
    { name: "Along Path at 2 yr", base: preset("lsr"), cameraView: "alongPath" as const },
  ])("as Earth passes under the Sun's label in $name", ({ base, cameraView }) => {
    // A load date each month, so Earth passes the Sun from each place along its orbit.
    const MONTHLY = Array.from({ length: 12 }, (_, month) => Date.UTC(2026, month, 1));

    it.each([0.25, 0.5, 1])("Earth's label holds each place at least 0.3 s, and waits within reach of Earth, at %s× speed", (speed) => {
      const short: string[] = [];
      const far: string[] = [];
      for (const epoch of MONTHLY) {
        const frames = playback(base, epoch, speed, cameraView);
        let last = -Infinity;
        for (let i = 1; i < frames.length; i++) {
          const f = frames[i];
          if (f.earthLabelReach > MAX_REACH_PX + 0.5) far.push(`${day(epoch)}: ${f.earthLabelReach.toFixed(0)} px at ${f.seconds.toFixed(2)} s`);
          const a = frames[i - 1].earthLabelOffset;
          // More than it ever shifts from one frame to the next while it holds a place.
          if (Math.hypot(f.earthLabelOffset.x - a.x, f.earthLabelOffset.y - a.y) <= 30) continue;
          if (f.seconds - last < 0.3) short.push(`${day(epoch)}: at ${f.seconds.toFixed(2)} s, ${(f.seconds - last).toFixed(2)} s after the last`);
          last = f.seconds;
        }
      }
      expect(short).toEqual([]);
      expect(far).toEqual([]);
    });

    it("leaves both labels readable throughout", () => {
      for (const epoch of MONTHLY) expect(bad(playback(base, epoch, 1, cameraView))).toEqual([]);
    });
  });

  it("leave both labels readable through playback in Along Path at 10 yr, where Earth passes the Sun's label in about 0.2 s", () => {
    for (const month of [0, 3, 6, 9]) {
      expect(bad(playback(preset("lsr", { spanYears: 10 }), Date.UTC(2026, month, 1), 1, "alongPath"))).toEqual([]);
    }
  });

  it("stay one cluster at Galactic, the Sun's label below", () => {
    const frames = openingFrames(preset("galactic"));
    expect(bad(frames)).toEqual([]);
    for (const f of frames) {
      expect(f.state).toMatchObject({ cluster: true, sunSpot: -1 });
      expect(f.sun.y).toBeGreaterThan(f.earth.y);
    }
  });
});
