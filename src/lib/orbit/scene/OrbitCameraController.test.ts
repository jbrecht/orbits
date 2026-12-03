import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bodyPoints, sceneBounds, type Bounds, type FitPoint, type Vec3 } from "../cameraFit";
import { PLANETS, SUN_GLOW_RADIUS } from "../bodies";
import { RADIUS_UNITS } from "../constants";
import { orbitsAt } from "../ephemeris";
import { aphelionUnits, bodyOffset, helixFrame, orbitOffset, sceneOrbits, sunX } from "../physics";
import { orbitalPlane } from "../sky";
import { drawnPoints } from "../drawnPoints.testing";
import { INITIAL_VIEW, PRESETS, isPlanetVisible, sunAtRest, velocitiesShown, type ViewState } from "../view";
import {
  DEFAULT_ANGLES,
  FIT_FILL,
  FOLLOW_SECONDS,
  OrbitCameraController,
  lerpPlacement,
  viewAngles,
  viewBounds,
  type CameraView,
  type Placement,
} from "./OrbitCameraController";

type Listener = (e: unknown) => void;

/** An event target that records its listeners, so a test can fire them. */
function fakeTarget() {
  const listeners = new Map<string, Listener>();
  return {
    listeners,
    addEventListener: (type: string, fn: Listener) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
  };
}

const VIEWPORT = { fovDeg: 45, aspect: 1.6, visibleFraction: 0.75 };
const BOUNDS = sceneBounds(INITIAL_VIEW);

let win: ReturnType<typeof fakeTarget>;
let element: ReturnType<typeof fakeTarget>;
let camera: THREE.PerspectiveCamera;
let controls: OrbitCameraController;

beforeEach(() => {
  win = fakeTarget();
  vi.stubGlobal("window", win);
  element = fakeTarget();
  // The same far plane OrbitScene gives its camera.
  camera = new THREE.PerspectiveCamera(VIEWPORT.fovDeg, VIEWPORT.aspect, 0.1, 30000);
  controls = new OrbitCameraController(camera, element as unknown as HTMLElement);
});

afterEach(() => vi.unstubAllGlobals());

/** Orbits the camera the way a left-drag across the canvas does, or pans it as a right-drag does. */
function drag(dx: number, dy: number, button = 0) {
  element.listeners.get("mousedown")!({ button, shiftKey: false, clientX: 0, clientY: 0 });
  win.listeners.get("mousemove")!({ clientX: dx, clientY: dy });
  win.listeners.get("mouseup")!({});
}

/** Unit vector from the target to the camera. */
const viewDirection = () => camera.position.clone().sub(controls.target).normalize();

const centre = (b: Bounds) => new THREE.Vector3(...[0, 1, 2].map((i) => (b.min[i] + b.max[i]) / 2));

/**
 * Asserts every one of `bounds`' points, with its pad, is in front of the far
 * plane and inside the fitted share of the area above the control bar, with the
 * tightest touching its edge, and that they're centred there.
 */
function expectFramed(bounds: Bounds) {
  camera.updateMatrixWorld();
  const slopeX = FIT_FILL / camera.projectionMatrix.elements[0];
  const slopeY = (FIT_FILL * VIEWPORT.visibleFraction) / camera.projectionMatrix.elements[5];
  const r = { left: 0, right: 0, top: 0, bottom: 0 };
  for (const { p, pad } of bounds.points!) {
    expect(new THREE.Vector3(...p).project(camera).z).toBeLessThan(1);
    const c = new THREE.Vector3(...p).applyMatrix4(camera.matrixWorldInverse);
    const across = (v: number, slope: number) => (v + pad * Math.hypot(1, slope)) / (slope * -c.z);
    r.right = Math.max(r.right, across(c.x, slopeX));
    r.left = Math.max(r.left, across(-c.x, slopeX));
    r.top = Math.max(r.top, across(c.y, slopeY));
    r.bottom = Math.max(r.bottom, across(-c.y, slopeY));
  }
  expect(Math.max(r.left, r.right, r.top, r.bottom)).toBeCloseTo(1, 6);
  expect(r.left).toBeCloseTo(r.right, 6);
  expect(r.top).toBeCloseTo(r.bottom, 6);
}

/** Shifts the view as OrbitScene does for the control bar, so the area above it is centred where a fit centres. */
function offsetForBar() {
  const height = 1000;
  const inset = height * (1 - VIEWPORT.visibleFraction);
  camera.setViewOffset(height * VIEWPORT.aspect, height, 0, inset / 2, height * VIEWPORT.aspect, height);
  camera.updateProjectionMatrix();
}

/** The longest helix the sliders allow: top Sun Speed over the longest span. */
const LONGEST = sceneBounds({ ...INITIAL_VIEW, pitchAU: 60, spanYears: 100 });

describe("OrbitCameraController.fitTo", () => {
  it("keeps the camera's angle when asked to, re-centring and backing off only", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    const defaultDirection = viewDirection();
    drag(240, -90);
    const dragged = viewDirection();
    expect(dragged.angleTo(defaultDirection)).toBeGreaterThan(0.5);

    // The outer planets' arcs put what's drawn off the origin, where the first fit left the target.
    const galactic = sceneBounds({ ...INITIAL_VIEW, pitchAU: 52.95, showOuterPlanets: true });
    const before = controls.target.clone();
    controls.fitTo(galactic, VIEWPORT);
    expect(viewDirection().angleTo(dragged)).toBeLessThan(1e-9);
    expect(controls.target.distanceTo(before)).toBeGreaterThan(1);
    expectFramed(galactic);
  });

  it("returns to the default angle otherwise", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    const defaultDirection = viewDirection();
    drag(240, -90);

    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    expect(viewDirection().angleTo(defaultDirection)).toBeLessThan(1e-9);
  });

  it("frames the whole scene from a kept angle after a pan", () => {
    drag(300, 200, 2);
    drag(-400, 150);
    const bounds = sceneBounds({ ...INITIAL_VIEW, showOuterPlanets: true, pitchAU: 52.95 });
    controls.fitTo(bounds, VIEWPORT);
    expectFramed(bounds);
  });

  it("frames the longest helix looking down from above, past the zoom-out limit", () => {
    // Turns the axis to run up the screen, where the view is narrowest, and tilts to the top of the orbit.
    drag(-(Math.PI / 2 - DEFAULT_ANGLES.lsr.theta) / 0.0065, 400);
    controls.fitTo(LONGEST, VIEWPORT);
    expectFramed(LONGEST);
  });

  it("frames the longest helix from the default angle in a square window", () => {
    camera.aspect = 1;
    camera.updateProjectionMatrix();
    controls.fitTo(LONGEST, { ...VIEWPORT, aspect: 1 }, DEFAULT_ANGLES.lsr);
    expectFramed(LONGEST);
  });

  it("keeps the whole box in front of the far plane after orbiting and zooming out from a fit", () => {
    drag(-(Math.PI / 2 - DEFAULT_ANGLES.lsr.theta) / 0.0065, 400);
    controls.fitTo(LONGEST, VIEWPORT);
    // Turns to look along the axis, so the helix's far end is as deep as it gets.
    drag(0, -(Math.PI / 2 - 0.12) / 0.0065);
    for (let i = 0; i < 200; i++) element.listeners.get("wheel")!({ deltaY: 5000, preventDefault() {} });
    camera.updateMatrixWorld();
    for (let c = 0; c < 8; c++) {
      const p = [0, 1, 2].map((i) => ((c >> i) & 1 ? LONGEST.max[i] : LONGEST.min[i]));
      expect(new THREE.Vector3(p[0], p[1], p[2]).project(camera).z).toBeLessThan(1);
    }
  });

  it("keeps zooming out from undoing a fit past the zoom-out limit, and restores the limit after a closer fit", () => {
    drag(-(Math.PI / 2 - DEFAULT_ANGLES.lsr.theta) / 0.0065, 400);
    controls.fitTo(LONGEST, VIEWPORT);
    const fitted = camera.position.distanceTo(controls.target);
    expect(fitted).toBeGreaterThan(18000);
    element.listeners.get("wheel")!({ deltaY: 5000, preventDefault() {} });
    expect(camera.position.distanceTo(controls.target)).toBeCloseTo(fitted, 6);

    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    for (let i = 0; i < 200; i++) element.listeners.get("wheel")!({ deltaY: 5000, preventDefault() {} });
    expect(camera.position.distanceTo(controls.target)).toBeCloseTo(18000, 6);
  });
});

describe("viewAngles", () => {
  /** The camera's right, up and forward vectors in world space. */
  function cameraAxes() {
    camera.updateMatrixWorld();
    const right = new THREE.Vector3(), up = new THREE.Vector3(), back = new THREE.Vector3();
    camera.matrixWorld.extractBasis(right, up, back);
    return { right, up, forward: back.negate() };
  }

  it.each(["lsr", "galactic"] as const)("looks along the Sun's path toward the apex in Along Path, %s frame, north up", (frame) => {
    controls.fitTo(BOUNDS, VIEWPORT, viewAngles("alongPath", frame));
    const { up, forward } = cameraAxes();
    expect(forward.distanceTo(new THREE.Vector3(1, 0, 0))).toBeLessThan(1e-9);
    expect(up.distanceTo(new THREE.Vector3(0, 1, 0))).toBeLessThan(1e-9);
    // Behind the start of the path: further back than the box's near end.
    expect(camera.position.x).toBeLessThan(BOUNDS.min[0]);
  });

  it.each(["lsr", "galactic"] as const)("looks square to the Sun's path from +z in Side, %s frame, arrow right and north up", (frame) => {
    controls.fitTo(BOUNDS, VIEWPORT, viewAngles("side", frame));
    const { right, up, forward } = cameraAxes();
    expect(forward.distanceTo(new THREE.Vector3(0, 0, -1))).toBeLessThan(1e-9);
    expect(right.distanceTo(new THREE.Vector3(1, 0, 0))).toBeLessThan(1e-9);
    expect(up.distanceTo(new THREE.Vector3(0, 1, 0))).toBeLessThan(1e-9);
    // At the timeline's midpoint.
    expect(controls.target.x).toBeCloseTo(centre(BOUNDS).x, 9);
  });

  it.each(["lsr", "galactic"] as const)("looks down the ecliptic's north pole in Face-on, %s frame, with a level horizon", (frame) => {
    controls.fitTo(viewBounds(INITIAL_VIEW, "faceOn"), VIEWPORT, viewAngles("faceOn", frame));
    const { right, up, forward } = cameraAxes();
    expect(forward.distanceTo(new THREE.Vector3(...orbitalPlane(frame).normal).negate())).toBeLessThan(1e-9);
    // No roll: galactic north is as near up as it can be.
    expect(Math.abs(right.y)).toBeLessThan(1e-9);
    expect(up.y).toBeGreaterThan(0.8);
  });

  it.each(["lsr", "galactic"] as const)(
    "looks square down onto the ecliptic from its north in Face-on with the Sun at rest, so a circle in it shows round and counter-clockwise, %s frame",
    (frame) => {
      const view: ViewState = { ...INITIAL_VIEW, showVelocities: true, pitchAU: 0, preset: "heliocentric", skyFrame: frame, showOuterPlanets: true };
      controls.fitTo(viewBounds(view, "faceOn"), VIEWPORT, viewAngles("faceOn", frame));
      offsetForBar();
      camera.updateMatrixWorld();
      const helix = helixFrame(view.pitchAU, view.spanYears);
      const sun = new THREE.Vector3(sunX(helix, 0), 0, 0);
      const plane = orbitalPlane(frame);
      const sunNdc = sun.clone().project(camera);
      for (const [radius, period] of [[RADIUS_UNITS, 1], ...PLANETS.filter((p) => p.id === "jupiter").map((p) => [aphelionUnits(p.id, view.epoch), p.periodYr])]) {
        const screen = Array.from({ length: 24 }, (_, i) => {
          const ndc = sun.clone().add(new THREE.Vector3(...orbitOffset(plane, radius, (i / 24) * period, period))).project(camera);
          // In pixels' proportions, so a circle measures as one.
          return [(ndc.x - sunNdc.x) * VIEWPORT.aspect, ndc.y - sunNdc.y] as const;
        });
        const radii = screen.map(([x, y]) => Math.hypot(x, y));
        expect((Math.max(...radii) - Math.min(...radii)) / Math.max(...radii)).toBeLessThan(1e-6);
        for (let i = 0; i < screen.length; i++) {
          const [x0, y0] = screen[i];
          const [x1, y1] = screen[(i + 1) % screen.length];
          expect(x0 * y1 - y0 * x1).toBeGreaterThan(0);
        }
      }
    },
  );

  it.each(["lsr", "galactic"] as const)("goes to the %s frame's default angle in Angled", (frame) => {
    expect(viewAngles("angled", frame)).toEqual(DEFAULT_ANGLES[frame]);
  });

  const VIEWS = ["angled", "side"] as const;
  it.each(VIEWS.flatMap((v) => (["lsr", "galactic"] as const).map((f) => [v, f] as const)))(
    "frames everything drawn in the %s view, %s frame, over a short span and the longest helix, centred",
    (cameraView, frame) => {
      const short = viewBounds({ ...INITIAL_VIEW, skyFrame: frame, showOuterPlanets: true, spanYears: 2 }, cameraView);
      const longest = viewBounds({ ...INITIAL_VIEW, skyFrame: frame, pitchAU: 60, spanYears: 100 }, cameraView);
      for (const bounds of [short, longest]) {
        controls.fitTo(bounds, VIEWPORT, viewAngles(cameraView, frame));
        expectFramed(bounds);
      }
    },
  );
});

describe("the views' fits", () => {
  // Heliocentric keeps the last moving frame's sky, so it's tried under each, with the velocity arrows hidden and shown.
  const presetsBySky = PRESETS.flatMap((p) =>
    (["lsr", "galactic"] as const)
      .filter((sky) => (p.skyFrame ?? sky) === sky)
      .flatMap((sky) =>
        (sunAtRest(p.pitchAU) ? [false, true] : [false]).map((showVelocities) => {
          const name = p.skyFrame ? p.id : `${p.id} (${sky}${showVelocities ? ", velocity arrows" : ""})`;
          return [name, sky, p.pitchAU, showVelocities] as const;
        }),
      ),
  );
  const bodies = [
    ["Earth alone", {}],
    ["the Moon", { showMoon: true }],
    ["the inner planets", { showInnerPlanets: true }],
    ["the outer planets", { showOuterPlanets: true }],
    ["everything", { showMoon: true, showInnerPlanets: true, showOuterPlanets: true }],
  ] as const;
  const cases = presetsBySky.flatMap(([name, skyFrame, pitchAU, showVelocities]) =>
    [2, 100].flatMap((spanYears) =>
      bodies.map(([shown, extra]) => [name, spanYears, shown, { ...INITIAL_VIEW, ...extra, skyFrame, pitchAU, spanYears, showVelocities }] as const),
    ),
  );

  /**
   * Fits the view (Along Path unless told otherwise) and returns, for each drawn point, how far toward the fitted
   * area's nearest edge its centre lands (1 is on it), and whether its sphere
   * stays inside: its centre at least its pad inside each side of the view.
   */
  function fitView(view: ViewState, cameraView: CameraView = "alongPath") {
    controls.fitTo(viewBounds(view, cameraView), VIEWPORT, viewAngles(cameraView, view.skyFrame));
    camera.updateMatrixWorld();
    // The slopes of the fitted area's sides, from the camera's own projection.
    const slopeX = FIT_FILL / camera.projectionMatrix.elements[0];
    const slopeY = (FIT_FILL * VIEWPORT.visibleFraction) / camera.projectionMatrix.elements[5];
    return drawnPoints(view).map(({ orbit, p, pad }) => {
      const c = new THREE.Vector3(...p).applyMatrix4(camera.matrixWorldInverse);
      const depth = -c.z;
      const inside = Math.min(
        (slopeX * depth - Math.abs(c.x)) / Math.hypot(1, slopeX),
        (slopeY * depth - Math.abs(c.y)) / Math.hypot(1, slopeY),
      );
      return { orbit, reach: Math.max(Math.abs(c.x) / (slopeX * depth), Math.abs(c.y) / (slopeY * depth)), clearance: inside - pad };
    });
  }

  // In Along Path most cases reach 0.8 or more. Room for the labels keeps a few lower: Mars's label above its orbit
  // in the galactic sky with the inner planets (its path 0.69). In the galactic sky, with the Sun moving and no outer
  // planets, the ring of Earth's orbit at the path's start can frame the view: it sits nearer the camera than the
  // paths' first coils, and how much nearer depends on where the bodies start, so on the date. Across a year of
  // dates the paths there reach 0.38 or more, the ring 0.71 or more; elsewhere 0.67. At rest with the velocity arrows
  // shown, unless the outer planets are, the CMB arrow (three Earth orbit radii past the Sun's glow) sets the fit, reaching 0.92 or
  // more, and the paths fill less of the view. The ring, the rim of the ecliptic's disc and the arrows aren't a
  // body's path, so the paths' check leaves them out. Angled, Side and Face-on clear the same floors, their paths
  // reaching 0.68 or more while the Sun moves.
  const fittedViews = (["angled", "alongPath", "side", "faceOn"] as const).flatMap((v) => cases.map(([name, span, shown, view]) => [v, name, span, shown, view] as const));
  const MONTHLY = Array.from({ length: 12 }, (_, m) => Date.UTC(2026, m, 15));

  it.each(fittedViews)("fills the %s view with the orbit or arrow that reaches farthest at the %s preset over %s years with %s, on a date each month", (cameraView, _, __, ___, view) => {
    const ringFramed = cameraView === "alongPath" && view.skyFrame === "galactic" && !sunAtRest(view.pitchAU) && !view.showOuterPlanets;
    const pathsFloor = ringFramed ? 0.36 : 0.65;
    for (const epoch of MONTHLY) {
      const reach = new Map<string, number>();
      for (const { orbit, reach: r } of fitView({ ...view, epoch }, cameraView)) {
        if (orbit !== "sun" && orbit !== "label") reach.set(orbit, Math.max(reach.get(orbit) ?? 0, r));
      }
      const farthest = (counts: (orbit: string) => boolean) => Math.max(...[...reach].filter(([o]) => counts(o)).map(([, r]) => r));
      expect(farthest(() => true)).toBeGreaterThan(0.7);
      if (velocitiesShown(view) && !view.showOuterPlanets) {
        expect(reach.get("arrow")).toBeGreaterThan(0.85);
      } else {
        expect(farthest((o) => o !== "ring" && o !== "disc" && o !== "arrow")).toBeGreaterThan(pathsFloor);
      }
    }
  }, 30000);

  it.each(fittedViews)("keeps every path and sphere inside the fitted area in the %s view at the %s preset over %s years with %s", (cameraView, _, __, ___, view) => {
    // The fit samples each orbit 96 times evenly in time, and its chords fall up to about 0.1% of Mercury's distance inside its path at perihelion, far less of the outermost orbit's.
    const largest = Math.max(RADIUS_UNITS, ...PLANETS.filter((p) => isPlanetVisible(view, p)).map((p) => aphelionUnits(p.id, view.epoch)));
    let tightest = Infinity;
    for (const { clearance } of fitView(view, cameraView)) tightest = Math.min(tightest, clearance);
    expect(tightest).toBeGreaterThan(-0.001 * largest);
  });

  it.each(cases)("keeps the camera on the axis line, behind the path, at the %s preset over %s years with %s", (_, __, ___, view) => {
    fitView(view);
    expect(Math.hypot(camera.position.y, camera.position.z)).toBeLessThan(1e-9);
    expect(controls.target.y ** 2 + controls.target.z ** 2).toBeLessThan(1e-18);
    for (const { p } of drawnPoints(view)) expect(camera.position.x).toBeLessThan(p[0]);
  });

  // A label is centred on its anchor, so with the anchor inside, the margin past the fitted area holds the label.
  const views = ["angled", "alongPath", "side", "faceOn"] as const;
  it.each(views.flatMap((v) => cases.filter(([, span]) => span === 2).map(([name, , shown, view]) => [v, name, shown, view] as const)))(
    "keeps every label's anchor inside the fitted area in the %s view at the %s preset with %s",
    (cameraView, _, __, view) => {
      const largest = Math.max(RADIUS_UNITS, ...PLANETS.filter((p) => isPlanetVisible(view, p)).map((p) => aphelionUnits(p.id, view.epoch)));
      let tightest = Infinity;
      for (const { orbit, clearance } of fitView(view, cameraView)) if (orbit === "label") tightest = Math.min(tightest, clearance);
      expect(tightest).toBeGreaterThan(-0.001 * largest);
    },
  );
});

describe("OrbitCameraController.shows", () => {
  beforeEach(offsetForBar);
  const VF = VIEWPORT.visibleFraction;
  const OUTER_VIEW = { ...INITIAL_VIEW, showOuterPlanets: true };
  /** A point (no pad) at NDC (x, y), halfway into the depth range. */
  const atNdc = (x: number, y: number): FitPoint => {
    camera.updateMatrixWorld();
    return { p: new THREE.Vector3(x, y, 0.5).unproject(camera).toArray(), pad: 0 };
  };

  it("sees what a fit framed, but not the outer planets' paths reaching past it", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    expect(controls.shows(bodyPoints(INITIAL_VIEW), VF)).toBe(true);
    expect(controls.shows(bodyPoints(OUTER_VIEW), VF)).toBe(false);
    controls.fitTo(sceneBounds(OUTER_VIEW), VIEWPORT);
    expect(controls.shows(bodyPoints(OUTER_VIEW), VF)).toBe(true);
  });

  // The box's corners reach past anything drawn, so they leave the view first.
  it("still sees every path after zooming in a notch, though the fitted box's corners leave the view", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    element.listeners.get("wheel")!({ deltaY: -100, preventDefault() {} });
    const corners = Array.from({ length: 8 }, (_, c): FitPoint => ({
      p: [0, 1, 2].map((i) => ((c >> i) & 1 ? BOUNDS.max[i] : BOUNDS.min[i])) as Vec3,
      pad: 0,
    }));
    expect(controls.shows(corners, VF)).toBe(false);
    expect(controls.shows(bodyPoints({ ...INITIAL_VIEW, showInnerPlanets: true }), VF)).toBe(true);
  });

  it("counts what's under the control bar as out of view, up to its edge", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    const edge = 1 - 2 * VF;
    expect(controls.shows([atNdc(0, edge + 0.02)], VF)).toBe(true);
    expect(controls.shows([atNdc(0, edge - 0.02)], VF)).toBe(false);
    expect(controls.shows([atNdc(0.99, 0.99)], VF)).toBe(true);
    expect(controls.shows([atNdc(1.01, 0)], VF)).toBe(false);
  });

  it("counts what's under the panels at the top as out of view, given their share of the height", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    const top = 0.1;
    const edge = 1 - 2 * top;
    expect(controls.shows([atNdc(0, edge - 0.02)], VF - top, top)).toBe(true);
    expect(controls.shows([atNdc(0, edge + 0.02)], VF - top, top)).toBe(false);
    expect(controls.shows([atNdc(0, edge + 0.02)], VF)).toBe(true);
    // The band ends at the bar's edge as before.
    expect(controls.shows([atNdc(0, 1 - 2 * VF - 0.02)], VF - top, top)).toBe(false);
    expect(controls.shows([atNdc(0, 1 - 2 * VF + 0.02)], VF - top, top)).toBe(true);
  });

  it("counts a point's pad, and what's behind the camera", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    const nearEdge = atNdc(0.98, 0);
    expect(controls.shows([nearEdge], VF)).toBe(true);
    expect(controls.shows([{ ...nearEdge, pad: 2 }], VF)).toBe(false);

    const behind = camera.position.clone().addScaledVector(viewDirection(), 10);
    expect(controls.shows([{ p: behind.toArray(), pad: 0 }], VF)).toBe(false);
  });
});

describe("OrbitCameraController.covers", () => {
  it("tells whether a point's sphere lands on screen inside a rectangle", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    camera.updateMatrixWorld();
    const [w, h] = [1600, 1000];
    // A point projecting to the view's centre, with a pad reaching about 1% of the view's height.
    const p = new THREE.Vector3(0, 0, 0.5).unproject(camera).toArray() as Vec3;
    const depth = camera.position.distanceTo(new THREE.Vector3(...p));
    const pad = 0.01 * 2 * depth * Math.tan((VIEWPORT.fovDeg * Math.PI) / 360);
    const around = (d: number) => ({ left: w / 2 - d, top: h / 2 - d, right: w / 2 + d, bottom: h / 2 + d });
    expect(controls.covers([{ p, pad: 0 }], [around(1)], w, h)).toBe(true);
    expect(controls.covers([{ p, pad: 0 }], [{ left: 0, top: 0, right: 100, bottom: 100 }], w, h)).toBe(false);
    // Just right of the point, by less than its sphere's reach on screen (about 10 px) but more than nothing.
    const beside = { left: w / 2 + 5, top: h / 2 - 1, right: w / 2 + 50, bottom: h / 2 + 1 };
    expect(controls.covers([{ p, pad: 0 }], [beside], w, h)).toBe(false);
    expect(controls.covers([{ p, pad }], [beside], w, h)).toBe(true);
    expect(controls.covers([{ p, pad }], [], w, h)).toBe(false);
  });

  it("maps the view's top-left to the screen's top-left", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    camera.updateMatrixWorld();
    const [w, h] = [1600, 1000];
    const p = new THREE.Vector3(-0.9, 0.9, 0.5).unproject(camera).toArray() as Vec3;
    const box = (left: number, top: number) => ({ left, top, right: left + 200, bottom: top + 150 });
    expect(controls.covers([{ p, pad: 0 }], [box(0, 0)], w, h)).toBe(true);
    expect(controls.covers([{ p, pad: 0 }], [box(0, h - 150)], w, h)).toBe(false);
    expect(controls.covers([{ p, pad: 0 }], [box(w - 200, 0)], w, h)).toBe(false);
  });

  it("ignores a point behind the camera, wherever its mirror image lands", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    const behind = camera.position.clone().addScaledVector(viewDirection(), 10).toArray() as Vec3;
    expect(controls.covers([{ p: behind, pad: 0 }], [{ left: 0, top: 0, right: 1600, bottom: 1000 }], 1600, 1000)).toBe(false);
  });

  it("counts a sphere as the circle it makes on screen, not the square around it", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    camera.updateMatrixWorld();
    const [w, h] = [1600, 1000];
    const p = new THREE.Vector3(0, 0, 0.5).unproject(camera).toArray() as Vec3;
    const depth = camera.position.distanceTo(new THREE.Vector3(...p));
    // About 50 px on screen.
    const pad = (50 / h) * 2 * depth * Math.tan((VIEWPORT.fovDeg * Math.PI) / 360);
    // A box off the circle's upper-left, inside the square around it but past the circle.
    const corner = { left: 0, top: 0, right: w / 2 - 40, bottom: h / 2 - 40 };
    expect(controls.covers([{ p, pad }], [corner], w, h)).toBe(false);
    expect(controls.covers([{ p, pad }], [{ ...corner, right: w / 2 - 30, bottom: h / 2 - 30 }], w, h)).toBe(true);
  });

  it("counts a label's anchor as a label of the given size centred on it", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    camera.updateMatrixWorld();
    const [w, h] = [1600, 1000];
    const p = new THREE.Vector3(0, 0, 0.5).unproject(camera).toArray() as Vec3;
    const left = { left: 0, top: 0, right: w / 2 - 30, bottom: h };
    expect(controls.covers([{ p, pad: 0, on: "label" }], [left], w, h)).toBe(false);
    expect(controls.covers([{ p, pad: 0, on: "label" }], [left], w, h, { width: 80, height: 24 })).toBe(true);
    expect(controls.covers([{ p, pad: 0, on: "label" }], [left], w, h, { width: 50, height: 24 })).toBe(false);
    // A label's pad (the Moon's, for wherever it is round Earth) doesn't grow its box.
    const depth = camera.position.distanceTo(new THREE.Vector3(...p));
    const pad = (10 / h) * 2 * depth * Math.tan((VIEWPORT.fovDeg * Math.PI) / 360);
    expect(controls.covers([{ p, pad, on: "label" }], [left], w, h, { width: 50, height: 24 })).toBe(false);
  });
});

describe("OrbitCameraController.pushedOffScreen", () => {
  beforeEach(offsetForBar);
  const VF = VIEWPORT.visibleFraction;
  const zoomIn = (notches: number) => {
    for (let i = 0; i < notches; i++) element.listeners.get("wheel")!({ deltaY: -100, preventDefault() {} });
  };
  const withMoon = { ...INITIAL_VIEW, showMoon: true };
  const withOuter = { ...INITIAL_VIEW, showOuterPlanets: true };

  it("is true when the outer planets reach past a fitted view", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    expect(controls.pushedOffScreen(INITIAL_VIEW, withOuter, VF)).toBe(true);
  });

  it("is false when what's shown fits, after a notch of zoom", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    zoomIn(1);
    expect(controls.pushedOffScreen(INITIAL_VIEW, withMoon, VF)).toBe(false);
  });

  // Looking from behind the Sun (LSR) the axis behind the path leaves first; from ahead of it (Galactic), the arrow's end.
  it.each([
    ["lsr", "behind the path", 3, "min"],
    ["galactic", "at the arrow", 1, "max"],
  ] as const)("ignores the axis (%s Angled: its end %s, after %s notches)", (frame, _, notches, end) => {
    const view = { ...INITIAL_VIEW, pitchAU: PRESETS.find((p) => p.id === frame)!.pitchAU, skyFrame: frame };
    const box = sceneBounds(view);
    controls.fitTo(box, VIEWPORT, DEFAULT_ANGLES[frame]);
    zoomIn(notches);
    expect(controls.shows([{ p: [box[end][0], 0, 0], pad: 0 }], VF)).toBe(false);
    expect(controls.pushedOffScreen(view, { ...view, showOuterPlanets: true }, VF)).toBe(true);
  });

  // A zoom pushes these out of view before any body: at Heliocentric in the galactic sky, the room for the Moon's
  // label from Angled and the CMB arrow from Face-on; Earth's ring from Side. The ring leaves first only on a date
  // when Earth doesn't start or end on the ring's back or front edge, as at J2000.
  const heliocentricGalactic = { ...INITIAL_VIEW, showVelocities: true, pitchAU: 0, preset: "heliocentric" as const, skyFrame: "galactic" as const };
  it.each([
    ["labels' anchors", "Heliocentric Angled with the Moon, galactic sky", { ...heliocentricGalactic, showMoon: true }, DEFAULT_ANGLES.galactic, "label"],
    ["the velocity arrows", "Heliocentric Face-on, galactic sky", heliocentricGalactic, viewAngles("faceOn", "galactic"), "arrow"],
    ["Earth's moving ring", "LSR Side", { ...INITIAL_VIEW, epoch: Date.UTC(2000, 0, 1, 12) }, viewAngles("side", "lsr"), "ring"],
  ] as const)("ignores %s (%s)", (_, __, view, angles, on) => {
    controls.fitTo(sceneBounds(view), VIEWPORT, angles);
    const tagged = sceneBounds(view).points!.filter((q) => q.on === on);
    for (let notches = 0; notches < 10 && controls.shows(tagged, VF); notches++) zoomIn(1);
    expect(controls.shows(tagged, VF)).toBe(false);
    expect(controls.shows(bodyPoints(view), VF)).toBe(true);
    expect(controls.pushedOffScreen(view, { ...view, showOuterPlanets: true }, VF)).toBe(true);
  });

  it("is false once the user's zoom has left a path off screen", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    zoomIn(10);
    expect(controls.shows(bodyPoints(INITIAL_VIEW), VF)).toBe(false);
    expect(controls.pushedOffScreen(INITIAL_VIEW, withOuter, VF)).toBe(false);
  });
});

describe("bodyPoints", () => {
  it("take in the Sun's sphere where its path starts and ends, and nothing but it and the paths", () => {
    const frame = helixFrame(INITIAL_VIEW.pitchAU, INITIAL_VIEW.spanYears);
    const points = bodyPoints({ ...INITIAL_VIEW, showMoon: true, showOuterPlanets: true });
    for (const x of [frame.xStart, frame.xStart + frame.totalLength]) {
      expect(points).toContainEqual({ p: [x, 0, 0], pad: SUN_GLOW_RADIUS, on: "sun" });
    }
    expect(new Set(points.map((q) => q.on))).toEqual(new Set(["sun", "path"]));
  });

  it.each([
    ["the opening view", INITIAL_VIEW],
    ["Heliocentric", { ...INITIAL_VIEW, showVelocities: true, pitchAU: 0, preset: "heliocentric", showOuterPlanets: true }],
  ] as const)("lie inside the scene's box for %s, short of the axis's ends", (_, view) => {
    const box = sceneBounds(view);
    const points = bodyPoints(view);
    for (const { p } of points) {
      for (let i = 0; i < 3; i++) {
        expect(p[i]).toBeGreaterThanOrEqual(box.min[i] - 1e-9);
        expect(p[i]).toBeLessThanOrEqual(box.max[i] + 1e-9);
      }
    }
    expect(Math.min(...points.map((q) => q.p[0]))).toBeGreaterThan(box.min[0] + 1);
    expect(Math.max(...points.map((q) => q.p[0]))).toBeLessThan(box.max[0] - 1);
  });
});

describe("viewBounds", () => {
  it("frames Angled, Side and a turned camera with the whole scene", () => {
    for (const v of ["angled", "side", null] as const) expect(viewBounds(INITIAL_VIEW, v)).toEqual(BOUNDS);
  });

  it("frames Face-on with the whole scene too", () => {
    expect(viewBounds(INITIAL_VIEW, "faceOn")).toEqual(BOUNDS);
  });

  it("frames every view with the scene's sampled points, not its corners, while the Sun moves", () => {
    for (const v of ["angled", "alongPath", "side", "faceOn", null] as const) {
      expect(viewBounds(INITIAL_VIEW, v).points?.some((q) => q.on === "path")).toBe(true);
    }
  });

  // Neptune's arc over 50 years is off to one side, which would put the camera beside the axis line.
  it.each(PRESETS.flatMap((p) => (p.skyFrame ? [p.skyFrame] : [])))("keeps Along Path's camera on the axis with an outer planet's arc off to one side (%s)", (frame) => {
    const view = { ...INITIAL_VIEW, skyFrame: frame, pitchAU: 52.95, showOuterPlanets: true, spanYears: 50 };
    expect(Math.hypot(centre(sceneBounds(view)).y, centre(sceneBounds(view)).z)).toBeGreaterThan(5);
    controls.fitTo(viewBounds(view, "alongPath"), VIEWPORT, viewAngles("alongPath", frame));
    expect(Math.hypot(camera.position.y, camera.position.z)).toBeLessThan(1e-9);
    expect(camera.position.x).toBeLessThan(sceneBounds(view, false).min[0]);
  });
});

describe("onOrbit", () => {
  const key = (type: "keydown" | "keyup", k: string) =>
    win.listeners.get(type)!({ key: k, code: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, target: null, preventDefault() {} });

  it("fires once when the user first turns the camera after a fit sets its angle, by drag or arrow key", () => {
    // Read by keyBelongsToTarget; these tests run without a DOM.
    vi.stubGlobal("Element", class {});
    const onOrbit = vi.fn();
    controls = new OrbitCameraController(camera, element as unknown as HTMLElement, onOrbit);
    controls.fitTo(BOUNDS, VIEWPORT, viewAngles("side", "lsr"));

    const sideDirection = viewDirection();
    // A click's wobble, under the drag threshold, doesn't turn the camera.
    drag(0, 0);
    drag(2, 1);
    expect(viewDirection().angleTo(sideDirection)).toBe(0);
    drag(120, 0, 2);
    element.listeners.get("wheel")!({ deltaY: 100, preventDefault() {} });
    expect(onOrbit).not.toHaveBeenCalled();

    drag(30, 10);
    drag(30, 10);
    expect(onOrbit).toHaveBeenCalledOnce();

    // A fit that keeps the angle doesn't put the view back, so turning further says nothing new.
    controls.fitTo(BOUNDS, VIEWPORT);
    drag(30, 10);
    expect(onOrbit).toHaveBeenCalledOnce();

    controls.fitTo(BOUNDS, VIEWPORT, viewAngles("alongPath", "lsr"));
    key("keydown", "ArrowLeft");
    controls.tick(0.1);
    key("keyup", "ArrowLeft");
    expect(onOrbit).toHaveBeenCalledTimes(2);
  });
});

describe("DEFAULT_ANGLES", () => {
  it.each(["lsr", "galactic"] as const)("sees the %s frame's tilted orbits well open, not edge-on", (frame) => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES[frame]);
    const openDeg = (Math.asin(Math.abs(viewDirection().dot(new THREE.Vector3(...orbitalPlane(frame).normal)))) * 180) / Math.PI;
    expect(openDeg).toBeGreaterThan(25);
  });

  // At the presets' speeds Earth never moves backward along the path, so a loop on screen is a false one.
  // At galactic speed the path is nearly straight and can't cross itself from these angles. Earth starts where it
  // is on the date, so it's checked from a date each month, over the opening spans. At the LSR preset Earth's
  // yearly near-stop is almost a cusp, and the path does loop on screen from most dates: the perspective of a
  // view that sees the orbits well open, which no angle avoids (#57), so that preset isn't checked.
  it.each([1, 2].map((span) => ["galactic", span] as const))(
    "draws Earth's path at the %s preset over %s years without crossing itself",
    (frame, spanYears) => {
      for (const epoch of Array.from({ length: 12 }, (_, m) => Date.UTC(2026, m, 15))) {
        const view = { ...INITIAL_VIEW, pitchAU: PRESETS.find((p) => p.id === frame)!.pitchAU, skyFrame: frame, spanYears, epoch };
        controls.fitTo(sceneBounds(view), VIEWPORT, DEFAULT_ANGLES[frame]);
        camera.updateMatrixWorld();
        const helix = helixFrame(view.pitchAU, spanYears);
        const orbits = sceneOrbits(orbitalPlane(frame), orbitsAt(epoch));
        const points = Array.from({ length: spanYears * 400 + 1 }, (_, i) => {
          const years = i / 400;
          const [x, y, z] = bodyOffset(orbits, "earth", years);
          const p = new THREE.Vector3(sunX(helix, years) + x, y, z).project(camera);
          return [p.x * VIEWPORT.aspect, p.y] as const;
        });
        expect(selfCrossings(points), new Date(epoch).toISOString().slice(0, 10)).toBe(0);
      }
    },
    30000,
  );
});

/** How many pairs of non-adjacent segments of a 2D polyline cross each other. */
function selfCrossings(points: readonly (readonly [number, number])[]): number {
  const side = (a: readonly number[], b: readonly number[], c: readonly number[]) =>
    Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  let count = 0;
  for (let i = 0; i < points.length - 1; i++) {
    for (let j = i + 2; j < points.length - 1; j++) {
      const [a, b, c, d] = [points[i], points[i + 1], points[j], points[j + 1]];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) count++;
    }
  }
  return count;
}

describe("following a goal, as the intro does", () => {
  const goal = (radius: number, theta = 0.3): Placement => ({ target: [radius / 10, 0, 0], radius, theta, phi: 1.2, shift: 40 });

  it("tracks a goal that moves smoothly exactly, so a growing scene stays framed", () => {
    for (let i = 0; i < 30; i++) {
      const g = goal(50 * 1.1 ** i);
      controls.follow(g, 1 / 60);
      expect(controls.placement()).toEqual(g);
    }
  });

  it("glides out a jump: starting where the camera was, halfway to the goal after FOLLOW_SECONDS × ln 2", () => {
    const from = goal(100);
    controls.place(from);
    const to = goal(400, 1.0);
    controls.follow(to, 1 / 60, controls.placement());
    expect(controls.placement().radius).toBeCloseTo(100, 9);
    const half = FOLLOW_SECONDS * Math.LN2;
    for (let t = 0; t < half - 1e-9; t += half / 30) controls.follow(to, half / 30);
    // Halfway in the logarithm: the geometric mean.
    expect(controls.placement().radius).toBeCloseTo(200, 6);
    expect(controls.placement().theta).toBeCloseTo(0.65, 9);
    for (let i = 0; i < 300; i++) controls.follow(to, 1 / 60);
    expect(controls.placement().radius).toBeCloseTo(400, 3);
  });

  it("goes the short way round between angles either side of ±π", () => {
    const a = { ...goal(100), theta: 3.0 };
    const b = { ...goal(100), theta: -3.0 };
    const mid = lerpPlacement(a, b, 0.5).theta;
    expect(Math.abs(Math.cos(mid) - Math.cos(Math.PI))).toBeLessThan(1e-9);
  });

  it("puts the view offset's shift back with the rest", () => {
    controls.setViewBand(1600, 1000, { visibleFraction: 0.8, topFraction: 0, shift: 0 });
    controls.place(goal(100));
    expect(camera.view?.offsetY).toBe(40);
  });
});

describe("the camera with the user's input off, as during the intro", () => {
  it("ignores a drag, the wheel and held keys, and takes them again once it's back on", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    const before = controls.placement();
    controls.setInputEnabled(false);
    drag(120, 40);
    element.listeners.get("wheel")!({ deltaY: 100, preventDefault: () => {} });
    win.listeners.get("keydown")!({ key: "ArrowLeft", code: "ArrowLeft", target: null, preventDefault: () => {} });
    controls.tick(0.5);
    expect(controls.placement()).toEqual(before);
    controls.setInputEnabled(true);
    drag(120, 40);
    expect(controls.placement().theta).not.toBe(before.theta);
  });
});

describe("calling a glide off, and letting go of held keys", () => {
  const at = (radius: number): Placement => ({ target: [0, 0, 0], radius, theta: 0.3, phi: 1.2, shift: 0 });

  it("goes straight to the goal once stopFollowing forgets a jump", () => {
    controls.place(at(100));
    controls.follow(at(400), 1 / 60, controls.placement());
    controls.stopFollowing();
    controls.follow(at(400), 1 / 60);
    expect(controls.placement().radius).toBeCloseTo(400, 9);
  });

  it("puts the camera, zoom limit and far plane back as saveState found them", () => {
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    const saved = controls.saveState();
    // A box wider than the zoom-out limit, so the fit raises the limit and the far plane.
    controls.fitTo({ min: [-40000, -100, -100], max: [40000, 100, 100] }, VIEWPORT, DEFAULT_ANGLES.galactic);
    // The wide fit moved all three, so putting them back is what's tested.
    expect(camera.far).not.toBe(saved.far);
    expect(controls.saveState().maxRadius).not.toBe(saved.maxRadius);
    controls.restoreState(saved);
    expect(controls.saveState()).toEqual(saved);
    expect(camera.far).toBe(saved.far);
  });

  it("lets go of a key held as input is switched off", () => {
    // keyBelongsToTarget checks for an Element, which the stubbed window lacks.
    vi.stubGlobal("Element", class {});
    controls.fitTo(BOUNDS, VIEWPORT, DEFAULT_ANGLES.lsr);
    win.listeners.get("keydown")!({ key: "ArrowLeft", code: "ArrowLeft", target: null, preventDefault: () => {} });
    const held = controls.placement();
    controls.tick(0.1);
    // Held, the key turns the camera.
    expect(controls.placement().theta).not.toBe(held.theta);
    controls.setInputEnabled(false);
    const before = controls.placement();
    controls.tick(0.5);
    expect(controls.placement()).toEqual(before);
  });
});
