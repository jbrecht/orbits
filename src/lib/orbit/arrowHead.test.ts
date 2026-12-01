import { describe, expect, it } from "vitest";
import { ARROWHEAD_MAX_GLOW_SHARE, ARROWHEAD_MAX_VIEW_SHARE, SUN_GLOW_RADIUS, arrowHeadScale } from "./bodies";
import { fitBounds, type Vec3 } from "./cameraFit";
import { axisExtension, helixFrame, sunX } from "./physics";
import { FIT_FILL, viewAngles, viewBounds, type CameraView } from "./scene/OrbitCameraController";
import { INITIAL_VIEW, PRESETS, type ViewState } from "./view";

// The Sun's arrowhead on screen as each View button frames it: the camera where the fit that fills the height
// above the control bar leaves it, which is as near as `OrbitScene` puts it (a fit kept below the panels at the
// top sits further back). The arrowhead and the Sun's glow are measured here as `OrbitScene.capArrowHead` measures
// them, and only `arrowHeadScale` is shared with it: a change to how the scene measures needs the same change here.
const WINDOWS = [
  { width: 1440, height: 900, bar: 130 },
  { width: 1280, height: 720, bar: 130 },
];
const VIEWS: CameraView[] = ["angled", "alongPath", "side", "faceOn"];
const FOV_DEG = 45;

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const moving = (id: "lsr" | "galactic", rest: Partial<ViewState> = {}): ViewState => {
  const p = PRESETS.find((p) => p.id === id)!;
  return { ...INITIAL_VIEW, preset: id, pitchAU: p.pitchAU, skyFrame: id, ...rest };
};

/** Pixels per world unit at each point's depth, for `cameraView`'s fit of `view` in `window`. */
function scaleAt(view: ViewState, cameraView: CameraView, { width, height, bar }: (typeof WINDOWS)[number]) {
  const { theta, phi } = viewAngles(cameraView, view.skyFrame);
  const fit = fitBounds(viewBounds(view, cameraView), {
    fovDeg: FOV_DEG,
    aspect: width / height,
    visibleFraction: (height - bar) / height,
    theta,
    phi,
    fill: FIT_FILL,
  });
  const back: Vec3 = [Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta)];
  const eye = fit.target.map((t, i) => t + back[i] * fit.distance) as Vec3;
  const k = height / 2 / Math.tan((FOV_DEG * Math.PI) / 360);
  return (p: Vec3) => k / dot([eye[0] - p[0], eye[1] - p[1], eye[2] - p[2]], back);
}

/** The arrowhead's length on screen before and after the cap, and the Sun's glow across where it's smallest along its path. */
function measure(view: ViewState, cameraView: CameraView, window: (typeof WINDOWS)[number]) {
  const frame = helixFrame(view.pitchAU, view.spanYears);
  const { extend, arrowSize } = axisExtension(frame.totalLength);
  const scale = scaleAt(view, cameraView, window);
  const fullPx = arrowSize * scale([frame.xStart + frame.totalLength + extend, 0, 0]);
  const glowPx = Math.min(...[0, view.spanYears].map((years) => 2 * SUN_GLOW_RADIUS * scale([sunX(frame, years), 0, 0])));
  const drawnPx = fullPx * arrowHeadScale(fullPx, window.height, glowPx);
  return { fullPx, drawnPx, glowPx };
}

describe("the Sun's arrowhead on screen", () => {
  for (const window of WINDOWS) {
    const size = `${window.width}×${window.height}`;

    for (const showMoon of [false, true]) {
      it(`is no longer than the Sun's glow is across in Face-on at Nearby Stars over 2 years${showMoon ? " with the Moon" : ""}, at ${size}`, () => {
        const { fullPx, drawnPx, glowPx } = measure(moving("lsr", { showMoon }), "faceOn", window);
        // Without the cap it would be longer than the glow: that's the case the cap is for.
        expect(fullPx).toBeGreaterThan(glowPx);
        expect(drawnPx).toBeLessThanOrEqual(glowPx);
      });
    }

    it(`keeps its size in every other view and preset, at ${size}`, () => {
      for (const id of ["lsr", "galactic"] as const) {
        for (const cameraView of VIEWS) {
          if (id === "lsr" && cameraView === "faceOn") continue;
          const { fullPx, drawnPx } = measure(moving(id), cameraView, window);
          expect(drawnPx, `${id}, ${cameraView}`).toBe(fullPx);
        }
      }
    });

    it(`keeps its size at slow speeds, where the Sun is drawn large, in the views that look across the path, at ${size}`, () => {
      // The sky stays turned to the last preset chosen, so a slow speed can be under either frame. Under the
      // galactic sky Angled looks from ahead of the Sun, as Face-on does, and the cap trims it by up to about 15%.
      for (const sky of ["lsr", "galactic"] as const) {
        for (const pitchAU of [0.1, 0.5, 1, 2]) {
          for (const spanYears of [1, 2, 5]) {
            for (const cameraView of VIEWS) {
              if (cameraView === "faceOn" || (sky === "galactic" && cameraView === "angled")) continue;
              const { fullPx, drawnPx } = measure(moving(sky, { preset: null, pitchAU, spanYears }), cameraView, window);
              expect(drawnPx, `${sky} sky, ${pitchAU} AU/yr over ${spanYears} years, ${cameraView}`).toBe(fullPx);
            }
          }
        }
      }
    });
  }

  it("is drawn at its own size up to the cap, and at the cap past it", () => {
    const cap = ARROWHEAD_MAX_VIEW_SHARE * 900;
    expect(arrowHeadScale(cap * 0.5, 900, 0)).toBe(1);
    expect(arrowHeadScale(cap, 900, 0)).toBe(1);
    expect(arrowHeadScale(cap * 3, 900, 0) * cap * 3).toBeCloseTo(cap);
  });

  it("is allowed a share of the Sun's glow where that's longer than the view's share", () => {
    const glowPx = 600;
    const cap = ARROWHEAD_MAX_GLOW_SHARE * glowPx;
    expect(cap).toBeGreaterThan(ARROWHEAD_MAX_VIEW_SHARE * 900);
    expect(arrowHeadScale(cap, 900, glowPx)).toBe(1);
    expect(arrowHeadScale(cap * 2, 900, glowPx) * cap * 2).toBeCloseTo(cap);
  });
});
