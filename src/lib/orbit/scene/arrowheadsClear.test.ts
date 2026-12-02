import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ARROWHEAD_RADIUS } from "../bodies";
import type { Vec3 } from "../cameraFit";
import { PITCH_RANGE, SPAN_RANGE } from "../constants";
import { drawnPoints } from "../drawnPoints.testing";
import { axisExtension, axisOverhang, helixFrame } from "../physics";
import { INITIAL_VIEW, PRESETS, sunAtRest, type ViewState } from "../view";
import { topPanels, viewInsets } from "../viewBand";
import { OrbitCameraController, viewAngles, viewBounds, type CameraAngles, type CameraView } from "./OrbitCameraController";

// Every fit keeps the arrowheads, the Sun's and the velocity arrows', clear of the info panel and the control bar
// (#53). The pages are as measured in Chrome: the info panel and the Help button at the top, and the bar's top
// 189 px above the bottom. OrbitScene grows the panels by its 12 px margin before it fits, and gives `covers` the
// largest body label measured: none with the labels off, 80 × 24 before they're measured, and the widest
// after (in Chrome, ♆ Neptune at 94 × 26). The arrowheads are checked against the panels themselves.
const MARGIN = 12;
const LABEL_SIZES = [
  { width: 0, height: 0 },
  { width: 80, height: 24 },
  { width: 200, height: 32 },
];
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
}));
type Page = (typeof PAGES)[number];
// J2000, as INITIAL_VIEW has it, and a load date: where the bodies start sets how far the first and last orbits reach.
const EPOCHS = [INITIAL_VIEW.epoch, Date.UTC(2026, 11, 1)];

let camera: THREE.PerspectiveCamera;
let controls: OrbitCameraController;

beforeEach(() => {
  const target = { addEventListener() {}, removeEventListener() {} };
  vi.stubGlobal("window", target);
  camera = new THREE.PerspectiveCamera(45, 1, 0.1, 30000);
  controls = new OrbitCameraController(camera, target as unknown as HTMLElement);
});

afterEach(() => vi.unstubAllGlobals());

/** Fits `view` as OrbitScene does on `page`, from `cameraView`'s angle or from `angles`. */
function fit(view: ViewState, page: Page, labelSize: { width: number; height: number }, cameraView: CameraView | null, angles?: CameraAngles) {
  const { width, height } = page;
  camera.aspect = width / height;
  const grown = page.panels.map((r) => ({ left: r.left - MARGIN, top: r.top - MARGIN, right: r.right + MARGIN, bottom: r.bottom + MARGIN }));
  const insets = viewInsets(height, page.barTop, grown);
  return controls.fitInWindow(
    viewBounds(view, cameraView),
    { width, height, insets, panels: topPanels(height, grown), labelSize },
    cameraView ? viewAngles(cameraView, view.skyFrame) : angles,
  );
}

/** Each arrowhead drawn for `view`: its tip and its base's rim. */
function arrowheads(view: ViewState): { name: string; tip: Vec3; rim: Vec3[] }[] {
  if (!sunAtRest(view.pitchAU)) {
    // The Sun's arrowhead, at full size: the cap on screen only ever shrinks it.
    const frame = helixFrame(view.pitchAU, view.spanYears);
    const { arrowSize } = axisExtension(frame.totalLength);
    const tipX = frame.totalLength / 2 + axisOverhang(frame.totalLength);
    const r = arrowSize * ARROWHEAD_RADIUS;
    const rim = Array.from({ length: 24 }, (_, k): Vec3 => {
      const a = (k / 24) * 2 * Math.PI;
      return [tipX - arrowSize, r * Math.cos(a), r * Math.sin(a)];
    });
    return [{ name: "the Sun's", tip: [tipX, 0, 0], rim }];
  }
  // drawnPoints gives each velocity arrow's tip, then the 24 points of its base's rim.
  const points = drawnPoints(view).filter((d) => d.orbit === "arrow");
  return Array.from({ length: points.length / 25 }, (_, i) => ({
    name: `velocity arrow ${i + 1}'s`,
    tip: points[i * 25].p,
    rim: points.slice(i * 25 + 1, i * 25 + 25).map((d) => d.p),
  }));
}

/** Where on `page` any of `heads` lands under a panel or the bar, sampling its outline on screen: the rim and the lines from it to the tip. */
function covered(heads: ReturnType<typeof arrowheads>, page: Page): string[] {
  camera.updateMatrixWorld();
  const toPx = (p: Vec3) => {
    const ndc = new THREE.Vector3(...p).project(camera);
    return { x: ((ndc.x + 1) / 2) * page.width, y: ((1 - ndc.y) / 2) * page.height };
  };
  const found: string[] = [];
  for (const { name, tip, rim } of heads) {
    const samples = rim.flatMap((b) => Array.from({ length: 11 }, (_, s): Vec3 => b.map((v, i) => v + ((tip[i] - v) * s) / 10) as Vec3));
    for (const { x, y } of samples.map(toPx)) {
      const panel = page.panels.find((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
      if (panel) found.push(`${name} under the panel at (${panel.left}, ${panel.top}): (${x.toFixed(0)}, ${y.toFixed(0)})`);
      else if (y > page.barTop) found.push(`${name} under the bar at y ${page.barTop}: (${x.toFixed(0)}, ${y.toFixed(0)})`);
      else continue;
      break;
    }
  }
  return found;
}

const atPreset = (id: string, sky: "lsr" | "galactic", extra: Partial<ViewState> = {}): ViewState => {
  const p = PRESETS.find((p) => p.id === id)!;
  return { ...INITIAL_VIEW, showVelocities: true, preset: p.id, pitchAU: p.pitchAU, skyFrame: p.skyFrame ?? sky, ...extra };
};
const atSpeed = (pitchAU: number, sky: "lsr" | "galactic"): ViewState => ({ ...INITIAL_VIEW, preset: null, pitchAU, skyFrame: sky });
const where = (page: Page, labelSize: { width: number }) => `${page.width}×${page.height}, ${labelSize.width} px labels`;

describe("arrowheads after a fit", () => {
  it.each(PAGES)("stay clear of the info panel in the galactic sky's Side view at Heliocentric, at $width×$height", (page) => {
    const view = atPreset("heliocentric", "galactic");
    const heads = arrowheads(view);
    for (const labelSize of LABEL_SIZES) {
      fit(view, page, labelSize, "side");
      expect(covered(heads, page), where(page, labelSize)).toEqual([]);
    }
  });

  // Heliocentric keeps the last moving preset's sky, and a slider leaves the sky as it was, so both are tried.
  const starts = [
    ["Galactic Orbit", atPreset("galactic", "galactic")],
    ["Nearby Stars", atPreset("lsr", "lsr")],
    ["Heliocentric (galactic sky)", atPreset("heliocentric", "galactic")],
    ["Heliocentric (LSR sky)", atPreset("heliocentric", "lsr")],
    ...[0.5, 20, PITCH_RANGE.max].flatMap((pitchAU) =>
      (["galactic", "lsr"] as const).map((sky) => [`${pitchAU} AU/yr (${sky} sky)`, atSpeed(pitchAU, sky)] as const),
    ),
  ] as const;
  const bodies = [
    ["Earth alone", {}],
    ["everything", { showMoon: true, showInnerPlanets: true, showOuterPlanets: true }],
  ] as const;
  const cases = starts.flatMap(([name, view]) => bodies.map(([shown, extra]) => [name, shown, { ...view, ...extra }] as const));
  const views = ["angled", "alongPath", "side", "faceOn"] as const;

  it.each(cases)(
    "stay clear of the panels and the bar after each View button at %s with %s, over 1, 2 and 100 years, on two dates",
    (_, __, start) => {
      for (const spanYears of [SPAN_RANGE.min, 2, SPAN_RANGE.max]) {
        const heads = arrowheads({ ...start, spanYears });
        for (const epoch of EPOCHS) {
          const view = { ...start, spanYears, epoch };
          for (const page of PAGES) {
            for (const labelSize of LABEL_SIZES) {
              for (const cameraView of views) {
                fit(view, page, labelSize, cameraView);
                expect(covered(heads, page), `${cameraView}, ${spanYears} years, epoch ${epoch}, ${where(page, labelSize)}`).toEqual([]);
              }
            }
          }
        }
      }
    },
    60000,
  );

  // A preset or a slider's release, once the camera has been turned, fits from wherever it is.
  it.each(cases)(
    "stay clear of the panels and the bar after a fit from a turned camera at %s with %s",
    (_, __, view) => {
      const heads = arrowheads(view);
      for (const page of PAGES) {
        for (const labelSize of LABEL_SIZES) {
          for (let i = 0; i < 12; i++) {
            for (const phi of [0.2, 0.6, 1.0, 1.4, 1.8, 2.2, 2.6, 2.9]) {
              const angles = { theta: (i / 12) * 2 * Math.PI, phi };
              fit(view, page, labelSize, null, angles);
              expect(covered(heads, page), `θ ${angles.theta.toFixed(2)}, φ ${phi}, ${where(page, labelSize)}`).toEqual([]);
            }
          }
        }
      }
    },
    60000,
  );
});
