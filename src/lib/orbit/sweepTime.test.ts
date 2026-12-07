import { describe, expect, it } from "vitest";
import { fitBounds, type Vec3 } from "./cameraFit";
import { ORBIT_SEEN_SHARE, SWEEP_SECONDS, auToUnits } from "./constants";
import { ELEMENTS } from "./ephemeris";
import { helixFrame, playbackRate, playbackSlowedFor, sunX, type Drawn } from "./physics";
import { PlaybackStep } from "./playbackStep";
import { FIT_FILL, viewAngles, viewBounds, type CameraView } from "./scene/OrbitCameraController";
import { INITIAL_VIEW, PRESETS, type ViewState } from "./view";

type Window = { width: number; height: number; bar: number };
const SMALL: Window = { width: 1024, height: 700, bar: 130 };
const LAPTOP: Window = { width: 1440, height: 900, bar: 130 };
const LARGE: Window = { width: 2560, height: 1440, bar: 130 };
const HUGE: Window = { width: 3840, height: 2160, bar: 130 };
/** The window and control bar the app was measured in: there one sweep of 50 years with the inner planets took 10.0 s at the galaxy's speed and 17.6 s at nearby stars', the note going from Mercury to Earth. */
const MEASURED: Window = { width: 1512, height: 799, bar: 189 };

/** How large the scene is drawn at `x` along the axis, in `view`'s fit from `cameraView` in `window`, `zoomOut` times as far off. */
function drawnAt(view: ViewState, cameraView: CameraView, { width, height, bar }: Window = LAPTOP, zoomOut = 1) {
  const { theta, phi } = viewAngles(cameraView, view.skyFrame);
  const fit = fitBounds(viewBounds(view, cameraView), { fovDeg: 45, aspect: width / height, visibleFraction: (height - bar) / height, theta, phi, fill: FIT_FILL });
  const back: Vec3 = [Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta)];
  const eye = fit.target.map((t, i) => t + back[i] * fit.distance * zoomOut) as Vec3;
  const k = 1 / 2 / Math.tan((45 * Math.PI) / 360);
  return (x: number): Drawn => {
    const depth = -((x - eye[0]) * back[0] - eye[1] * back[1] - eye[2] * back[2]);
    return { unitShare: depth > 0 ? k / depth : 0, viewHeight: height };
  };
}

/** How long one sweep of `view`'s span takes at 60 frames a second, and what the note says on the way, in order from the first frame: each body it's slowed for, or null for no note. */
function sweep(view: ViewState, cameraView: CameraView, window: Window = LAPTOP) {
  const drawn = drawnAt(view, cameraView, window);
  const frame = helixFrame(view.pitchAU, view.spanYears);
  let phase = 0;
  const notes: (string | null)[] = [];
  // Stepped as `OrbitScene.frame` steps it.
  const step = new PlaybackStep((body) => notes.push(body));
  // Ten minutes of frames at the most: a rate of 0 or NaN fails here rather than hanging.
  for (let frames = 1; frames <= 36_000; frames++) {
    const next = step.advance(phase, 1 / 60, { ...view, isPlaying: true }, drawn(sunX(frame, phase)), false);
    // The step tells nothing while there's no note from the start.
    if (frames === 1 && notes.length === 0) notes.push(null);
    if (next < phase) return { seconds: frames / 60, notes };
    phase = next;
  }
  throw new Error("the sweep never ended");
}

const at = (id: "lsr" | "galactic", rest: Partial<ViewState>): ViewState => {
  const p = PRESETS.find((p) => p.id === id)!;
  return { ...INITIAL_VIEW, preset: id, pitchAU: p.pitchAU, skyFrame: p.skyFrame!, showInnerPlanets: true, ...rest };
};

describe("in the window the app was measured in", () => {
  it.each([
    // Mercury holds playback back while the Sun is near enough for its orbit to be drawn wide, then Earth, for its label.
    ["lsr", 50, "angled", ["Mercury", "Earth"], 17.6],
    ["lsr", 50, "side", ["Earth"], 17.3],
    ["lsr", 100, "angled", ["Earth"], 34.5],
    ["galactic", 50, "angled", [null], 10],
    ["galactic", 50, "alongPath", ["Mercury", "Earth", null], 13.3],
  ] as const)("a fitted sweep at %s over %s years from %s says %j and takes about %s s", (id, spanYears, cameraView, notes, seconds) => {
    const swept = sweep(at(id, { spanYears }), cameraView, MEASURED);
    expect(swept.notes).toEqual(notes);
    expect(Math.abs(swept.seconds - seconds)).toBeLessThan(0.3);
  });
});

describe("a window twice the size, the bar with it", () => {
  const half: Window = { width: 1280, height: 720, bar: 100 };
  const twice: Window = { width: 2560, height: 1440, bar: 200 };

  it.each(["angled", "side", "alongPath"] as const)("plays 20 years at nearby stars from %s, slowed for Mercury, in the same time: a planet's cap goes by the view's height", (cameraView) => {
    const view = at("lsr", { spanYears: 20 });
    const small = sweep(view, cameraView, half);
    const large = sweep(view, cameraView, twice);
    expect(small.notes).toEqual(["Mercury"]);
    expect(large.notes).toEqual(["Mercury"]);
    expect(small.seconds).toBeGreaterThan(SWEEP_SECONDS + 2);
    expect(large.seconds).toBeCloseTo(small.seconds, 5);
  });

  it("holds 100 years at the galaxy's speed back a little for Earth, where the smaller one doesn't: Earth's cap goes by pixels, like its label", () => {
    const view = at("galactic", { spanYears: 100 });
    expect(sweep(view, "angled", half)).toEqual({ seconds: SWEEP_SECONDS, notes: [null] });
    const large = sweep(view, "angled", twice);
    expect(large.notes).toEqual([null, "Earth"]);
    expect(large.seconds).toBeGreaterThan(SWEEP_SECONDS);
    expect(large.seconds).toBeLessThan(SWEEP_SECONDS + 1);
  });
});

describe("a window of another shape", () => {
  it("a wide one, whose fit draws the orbits larger against its height, is slowed more for Mercury", () => {
    const view = at("lsr", { spanYears: 50 });
    const wide = sweep(view, "angled", { width: 3440, height: 1440, bar: 130 });
    expect(wide.notes).toEqual(["Mercury"]);
    expect(wide.seconds).toBeGreaterThan(sweep(view, "angled", LARGE).seconds + 2);
    expect(wide.seconds).toBeLessThan(25);
  });
});

const WINDOWS = [
  { name: "1024 × 700", window: SMALL },
  { name: "1440 × 900", window: LAPTOP },
  { name: "2560 × 1440", window: LARGE },
  { name: "3840 × 2160", window: HUGE },
];

describe.each(WINDOWS)("in a $name window", ({ window }) => {
  describe.each([50, 100])("a fitted %s-year span with the inner planets shown", (spanYears) => {
    it.each(["angled", "side"] as const)("at the galaxy's speed sweeps in little more than SWEEP_SECONDS from %s, never slowed for Mercury", (cameraView) => {
      const { seconds, notes } = sweep(at("galactic", { spanYears }), cameraView, window);
      expect(seconds).toBeGreaterThanOrEqual(SWEEP_SECONDS);
      // The largest window draws Earth's orbit over EARTH_ORBIT_SEEN_PX for part of the sweep.
      expect(seconds).toBeLessThan(SWEEP_SECONDS + 4);
      expect(notes).not.toContain("Mercury");
    });

    it.each(["angled", "side"] as const)("at nearby stars' speed takes no longer from %s than Earth alone does", (cameraView) => {
      const view = at("lsr", { spanYears });
      const earthAlone = sweep({ ...view, showInnerPlanets: false }, cameraView, window).seconds;
      // A second's room for the stretch Mercury holds it at the start, where the path is nearest.
      expect(sweep(view, cameraView, window).seconds).toBeLessThanOrEqual(earthAlone + 1);
    });

    it.each([
      ["lsr", "angled"],
      ["lsr", "side"],
      ["lsr", "alongPath"],
      ["galactic", "angled"],
      ["galactic", "side"],
      ["galactic", "alongPath"],
    ] as const)("at %s from %s, the note changes at most twice in a sweep, and never back to a body it has left", (id, cameraView) => {
      const { notes } = sweep(at(id, { spanYears }), cameraView, window);
      expect(notes.length).toBeLessThanOrEqual(3);
      expect(new Set(notes).size).toBe(notes.length);
    });

    it.each(["lsr", "galactic"] as const)("from Along Path at %s starts at the full cap, where Mercury's orbit is drawn wide, and speeds up as it recedes, in under a minute", (id) => {
      const view = at(id, { spanYears });
      const drawn = drawnAt(view, "alongPath", window);
      const frame = helixFrame(view.pitchAU, view.spanYears);
      expect(playbackRate(view, drawn(frame.xStart))).toBe(playbackRate(view));
      expect(playbackRate(view, drawn(frame.xStart + frame.totalLength))).toBeGreaterThan(playbackRate(view) * 3);
      expect(sweep(view, "alongPath", window).seconds).toBeLessThan(60);
    });

    it("is slowed in full again once the camera closes in on the inner planets", () => {
      const view = at("galactic", { spanYears });
      // 500 times nearer than the fit, Mercury's orbit is drawn wider than ORBIT_SEEN_SHARE all along the path.
      const drawn = drawnAt(view, "side", window, 1 / 500);
      expect(2 * auToUnits(ELEMENTS.mercury.at2000[0]) * drawn(0).unitShare).toBeGreaterThan(ORBIT_SEEN_SHARE);
      expect(playbackRate(view, drawn(0))).toBe(playbackRate(view));
      expect(playbackSlowedFor(view, drawn(0))).toBe("Mercury");
    });
  });
});
