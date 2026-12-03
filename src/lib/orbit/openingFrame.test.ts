import { describe, expect, it } from "vitest";
import { EARTH_SPHERE_RADIUS, SUN_SPHERE_RADIUS } from "./bodies";
import { fitBounds, type Vec3 } from "./cameraFit";
import { orbitsAt } from "./ephemeris";
import { bodyOffset, helixFrame, playbackRate, sceneOrbits, sunX } from "./physics";
import { FIT_FILL, viewAngles, viewBounds, type CameraView } from "./scene/OrbitCameraController";
import { orbitalPlane } from "./sky";
import { INITIAL_VIEW, PRESETS, type ViewState } from "./view";

// The Sun and Earth about as a view shows them: the camera where the fit that fills the height above the control
// bar leaves it (not the further-back fit `OrbitScene` takes when that one puts something under the panels at the top).
const WINDOWS = [
  { width: 1440, height: 900, bar: 130 },
  { width: 1600, height: 1000, bar: 250 },
];
const WEEKLY = Array.from({ length: 53 }, (_, week) => Date.UTC(2026, 0, 1) + week * 7 * 86_400_000);
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const preset = (id: "lsr" | "galactic" | "heliocentric", rest: Partial<ViewState> = {}): Partial<ViewState> => {
  const p = PRESETS.find((p) => p.id === id)!;
  return { preset: id, pitchAU: p.pitchAU, ...(p.skyFrame ? { skyFrame: p.skyFrame } : {}), ...rest };
};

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

/**
 * The share of Earth's sphere, across, that shows past the edge of the Sun's `years` after the epoch, seen from
 * `cameraView`, when Earth is behind the Sun; Infinity when it's in front.
 */
function earthShowing(view: ViewState, window: (typeof WINDOWS)[number], years: number, cameraView: CameraView = "angled"): number {
  const project = cachedCamera(view, window, cameraView);
  const x = sunX(helixFrame(view.pitchAU, view.spanYears), years);
  const offset = bodyOffset(sceneOrbits(orbitalPlane(view.skyFrame), orbitsAt(view.epoch)), "earth", years);
  const sunPx = project([x, 0, 0]);
  const earthPx = project([x + offset[0], offset[1], offset[2]]);
  if (earthPx.depth < sunPx.depth) return Infinity;
  return (
    (Math.hypot(earthPx.x - sunPx.x, earthPx.y - sunPx.y) + EARTH_SPHERE_RADIUS * earthPx.scale - SUN_SPHERE_RADIUS * sunPx.scale) /
    (2 * EARTH_SPHERE_RADIUS * earthPx.scale)
  );
}

describe.each(WINDOWS)("the Angled view, in a $width × $height window", (window) => {
  /** The opening frame on a load date each week of 2026: what a viewer with reduced motion stays on. */
  const openingFrames = (base: Partial<ViewState>) =>
    WEEKLY.map((epoch) => earthShowing({ ...INITIAL_VIEW, ...base, epoch }, window, 0));
  /** Each frame of two orbits of playback from `epoch`, at 60 frames a second. */
  const playback = (base: Partial<ViewState>, epoch: number) => {
    const view = { ...INITIAL_VIEW, ...base, epoch };
    const perFrame = playbackRate(view) / 60;
    return Array.from({ length: Math.ceil(2 / perFrame) }, (_, i) => earthShowing(view, window, i * perFrame));
  };

  it("never has Earth wholly behind the Sun", () => {
    const frames = [
      ...openingFrames(preset("lsr")),
      ...playback(preset("heliocentric"), WEEKLY[0]),
      ...playback(preset("heliocentric", { skyFrame: "galactic" }), WEEKLY[0]),
      // With the velocity arrows shown the fit is wider, and Earth smaller beside the Sun.
      ...playback(preset("heliocentric", { showVelocities: true }), WEEKLY[0]),
      ...playback(preset("heliocentric", { skyFrame: "galactic", showVelocities: true }), WEEKLY[0]),
    ];
    // Earth does pass behind the Sun in depth. With today's sizes it never reaches the Sun's disc (the least
    // showing is about 1.5), so this guards against a larger Sun, or an Angled view that lines them up.
    expect(frames.some(Number.isFinite)).toBe(true);
    expect(Math.min(...frames)).toBeGreaterThan(0.3);
  });
});
