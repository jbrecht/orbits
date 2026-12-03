import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PLANETS, SUN_GLOW_RADIUS } from "./bodies";
import { fitBounds, sceneBounds, tracedBounds, type Bounds, type FitOptions, type FitPoint, type Vec3 } from "./cameraFit";
import { auToUnits } from "./constants";
import { drawnPoints } from "./drawnPoints.testing";
import { aphelionUnits, axisExtension, axisOverhang, helixFrame, restAxisReach } from "./physics";
import { VELOCITY_LABEL_REACH, velocityArrows } from "./velocities";
import { INITIAL_VIEW, isPlanetVisible } from "./view";

const OPTIONS: FitOptions = { theta: 0.52, phi: 1.18, fovDeg: 45, aspect: 1.6, visibleFraction: 0.8, fill: 0.92 };

/**
 * How far toward each edge of the fitted area the farthest of `points` reaches
 * after fitting `bounds`, its sphere included (1 is on the edge), seen through a
 * real three.js camera, and whether every point is in front of it.
 */
function reaches(bounds: Bounds, o: FitOptions, points: readonly FitPoint[] = bounds.points!) {
  const { target, distance } = fitBounds(bounds, o);
  const camera = cameraAt(target, distance, o);
  const slopeX = o.fill / camera.projectionMatrix.elements[0];
  const slopeY = (o.fill * o.visibleFraction) / camera.projectionMatrix.elements[5];
  const r = { left: 0, right: 0, top: 0, bottom: 0, inFront: true };
  for (const { p, pad } of points) {
    const c = new THREE.Vector3(...p).applyMatrix4(camera.matrixWorldInverse);
    const depth = -c.z;
    r.inFront &&= depth > pad;
    // A sphere touches a side of the view when its centre is `pad` from that side's plane through the camera.
    const across = (v: number, slope: number) => (v + pad * Math.hypot(1, slope)) / (slope * depth);
    r.right = Math.max(r.right, across(c.x, slopeX));
    r.left = Math.max(r.left, across(-c.x, slopeX));
    r.top = Math.max(r.top, across(c.y, slopeY));
    r.bottom = Math.max(r.bottom, across(-c.y, slopeY));
  }
  return r;
}

/** Asserts what `bounds` fits is inside the fitted area, touching its edge, and centred on it. */
function expectFittedAndCentred(bounds: Bounds, o: FitOptions) {
  const r = reaches(bounds, o);
  expect(r.inFront).toBe(true);
  expect(Math.max(r.left, r.right, r.top, r.bottom)).toBeCloseTo(1, 6);
  expect(r.left).toBeCloseTo(r.right, 6);
  expect(r.top).toBeCloseTo(r.bottom, 6);
}

/** A real three.js camera at the fitted target and distance, seen from the options' angles. */
function cameraAt(target: Vec3, distance: number, o: FitOptions): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(o.fovDeg, o.aspect, 0.1, 100000);
  const t = new THREE.Vector3(...target);
  camera.position.set(
    t.x + distance * Math.sin(o.phi) * Math.sin(o.theta),
    t.y + distance * Math.cos(o.phi),
    t.z + distance * Math.sin(o.phi) * Math.cos(o.theta),
  );
  camera.lookAt(t);
  camera.updateMatrixWorld();
  return camera;
}

describe("sceneBounds", () => {
  const outer = { ...INITIAL_VIEW, showOuterPlanets: true };
  const all = { ...INITIAL_VIEW, showMoon: true, showInnerPlanets: true, showOuterPlanets: true };
  for (const skyFrame of ["lsr", "galactic"] as const) {
    it.each([
      ["the opening view", INITIAL_VIEW],
      ["the outer planets' arcs over 2 years", outer],
      ["Jupiter's full orbit over 12 years", { ...outer, spanYears: 12 }],
      // Uranus's second orbit, just begun, reaches past the axis's end, beyond anything its first orbit does.
      ["the outer planets over 87 years at 1 AU/yr", { ...outer, pitchAU: 1, spanYears: 87 }],
      ["every body over 2 years", all],
      ["every body over 100 years at galactic speed", { ...all, pitchAU: 52.95, spanYears: 100 }],
      ["the Sun at rest", { ...all, pitchAU: 0 }],
      ["the Sun at rest with its velocity arrows", { ...all, pitchAU: 0, showVelocities: true }],
    ])(`covers every tilted path in %s, with room for its spheres, and the ring of Earth's orbit (${skyFrame})`, (_, view) => {
      const v = { ...view, skyFrame };
      // A little slack: the box is sampled, and these points fall between its samples.
      const slack = 0.01 * Math.max(1, ...PLANETS.filter((p) => isPlanetVisible(v, p)).map((p) => aphelionUnits(p.id, v.epoch)));
      const points = drawnPoints(v);
      for (const b of [sceneBounds(v), sceneBounds(v, false)]) {
        for (let axis = 0; axis < 3; axis++) {
          // Only the point reaching farthest past each side is checked: an expect per point takes seconds with every body shown.
          const low = points.reduce((a, q) => (q.p[axis] - q.pad < a.p[axis] - a.pad ? q : a));
          const high = points.reduce((a, q) => (q.p[axis] + q.pad > a.p[axis] + a.pad ? q : a));
          expect(low.p[axis] - low.pad, `${low.orbit} at ${low.p}`).toBeGreaterThanOrEqual(b.min[axis] - slack);
          expect(high.p[axis] + high.pad, `${high.orbit} at ${high.p}`).toBeLessThanOrEqual(b.max[axis] + slack);
        }
      }
    });
  }

  it("leaves out only the axis behind the path's start when asked", () => {
    const frame = helixFrame(INITIAL_VIEW.pitchAU, INITIAL_VIEW.spanYears);
    const full = sceneBounds(INITIAL_VIEW);
    const b = sceneBounds(INITIAL_VIEW, false);
    expect(full.min[0]).toBeCloseTo(-frame.totalLength / 2 - axisOverhang(frame.totalLength));
    // Without the axis behind, the box reaches back only as far as the Sun's sphere or what's drawn behind it
    // (with the slack above: the box is sampled more coarsely than the drawn points).
    const drawnBack = Math.min(frame.xStart - SUN_GLOW_RADIUS, ...drawnPoints(INITIAL_VIEW).map(({ p, pad }) => p[0] - pad));
    expect(b.min[0]).toBeGreaterThan(full.min[0]);
    expect(b.min[0]).toBeGreaterThanOrEqual(drawnBack - 0.01);
    expect(b.max).toEqual(full.max);
    expect(b.min.slice(1)).toEqual(full.min.slice(1));
  });

  it("covers the axis, its arrow and Earth's full orbit", () => {
    const frame = helixFrame(INITIAL_VIEW.pitchAU, INITIAL_VIEW.spanYears);
    const b = sceneBounds(INITIAL_VIEW);
    expect(b.max[0]).toBeCloseTo(frame.totalLength / 2 + axisOverhang(frame.totalLength));
    // Earth's sphere wherever it goes along its path (the box is sampled more coarsely than the drawn points).
    for (const { p, pad } of drawnPoints(INITIAL_VIEW).filter((q) => q.orbit === "earth")) {
      for (let k = 0; k < 3; k++) {
        expect(b.min[k]).toBeLessThanOrEqual(p[k] - pad + 0.01);
        expect(b.max[k]).toBeGreaterThanOrEqual(p[k] + pad - 0.01);
      }
    }
  });

  it("with the Sun at rest, covers each planet's full orbit whatever the span, and the axis without its arrow beside the velocity arrows", () => {
    const b = sceneBounds({ ...INITIAL_VIEW, pitchAU: 0, showOuterPlanets: true, showVelocities: true });
    const neptune = auToUnits(30.047);
    // Neptune's orbit is tilted out of the y–z plane, so it spans less than its diameter there, but far more than its 2-year arc.
    expect(Math.min(b.max[1] - b.min[1], b.max[2] - b.min[2])).toBeGreaterThan(1.5 * neptune);
    const axisEnd = sceneBounds({ ...INITIAL_VIEW, pitchAU: 0, showVelocities: true }).points!.filter((q) => q.on === "axis");
    expect(Math.max(...axisEnd.map((q) => q.p[0]))).toBe(axisExtension(0).extend);
    // At the outer planets' scale the axis reaches past Neptune's orbit, so it can still be seen.
    expect(b.max[0]).toBe(restAxisReach({ ...INITIAL_VIEW, pitchAU: 0, showOuterPlanets: true }));
    expect(b.max[0]).toBeGreaterThan(neptune);
  });

  it("with the Sun at rest and the velocity arrows hidden, leaves out the axis, which isn't drawn", () => {
    for (const extra of [{}, { showOuterPlanets: true }]) {
      const view = { ...INITIAL_VIEW, ...extra, pitchAU: 0 };
      const b = sceneBounds(view);
      expect(b.points!.some((q) => q.on === "axis")).toBe(false);
      // Only the disc, the orbits and the Sun reach out along x, and the disc stops short of where the axis would.
      expect(b.max[0]).toBeLessThan(restAxisReach(view));
    }
  });

  it("with the velocity arrows shown and the Sun at rest, and only then, takes in each arrow's tip and the room past it for its label", () => {
    for (const skyFrame of ["lsr", "galactic"] as const) {
      const points = sceneBounds({ ...INITIAL_VIEW, showVelocities: true, pitchAU: 0, skyFrame }).points!;
      for (const { tip, dir } of velocityArrows(skyFrame)) {
        expect(points.some((q) => q.on === "arrow" && q.p.every((v, i) => v === tip[i]))).toBe(true);
        const room = tip.map((t, i) => t + dir[i] * VELOCITY_LABEL_REACH);
        expect(points.some((q) => q.on === "label" && q.p.every((v, i) => Math.abs(v - room[i]) < 1e-12))).toBe(true);
      }
      expect(sceneBounds({ ...INITIAL_VIEW, showVelocities: true, skyFrame }).points!.some((q) => q.on === "arrow")).toBe(false);
      expect(sceneBounds({ ...INITIAL_VIEW, pitchAU: 0, skyFrame }).points!.some((q) => q.on === "arrow")).toBe(false);
    }
  });

  it("covers only the arc an outer planet travels in a short span", () => {
    const b = sceneBounds({ ...INITIAL_VIEW, showOuterPlanets: true });
    const neptune = auToUnits(30.047);
    const height = b.max[1] - b.min[1];
    const depth = b.max[2] - b.min[2];
    // Full circles would make the box Neptune's orbit across in both directions.
    expect(Math.min(height, depth)).toBeLessThan(2 * neptune);
  });
});

describe("fitBounds", () => {
  it.each([
    ["the opening view", INITIAL_VIEW],
    ["galactic over 100 years", { ...INITIAL_VIEW, pitchAU: 52.95, spanYears: 100 }],
    ["every planet over 2 years", { ...INITIAL_VIEW, showMoon: true, showInnerPlanets: true, showOuterPlanets: true }],
  ])("keeps every sampled point of %s inside the visible area, touching its edge, centred", (_, view) => {
    expectFittedAndCentred(sceneBounds(view), OPTIONS);
  });

  it.each([
    ["end-on", Math.PI / 2, Math.PI / 2],
    ["side-on", 0, Math.PI / 2],
    ["from above, axis up the screen", Math.PI / 2, 0.12],
    ["from below, axis up the screen", Math.PI / 2, Math.PI - 0.12],
    ["past a full turn", 0.52 + 4 * Math.PI, 1.18],
    ["at a negative angle", -2.3, 0.9],
  ])("keeps every sampled point inside the visible area, touching its edge, centred, seen %s", (_, theta, phi) => {
    expectFittedAndCentred(sceneBounds({ ...INITIAL_VIEW, pitchAU: 52.95, showOuterPlanets: true }), { ...OPTIONS, theta, phi });
  });

  it("fits the box's corners when it has no points, centred", () => {
    const { min, max } = sceneBounds(INITIAL_VIEW);
    const corners = Array.from({ length: 8 }, (_, c) => ({ p: [0, 1, 2].map((i) => ((c >> i) & 1 ? max[i] : min[i])) as Vec3, pad: 0 }));
    expectFittedAndCentred({ min, max, points: corners }, OPTIONS);
    expect(fitBounds({ min, max }, OPTIONS)).toEqual(fitBounds({ min, max, points: corners }, OPTIONS));
  });

  // The box's corners reach well past a helix seen at an angle, so fitting them would frame the scene small.
  it.each([
    ["the opening view", INITIAL_VIEW],
    ["the outer planets' arcs", { ...INITIAL_VIEW, showOuterPlanets: true }],
  ])("frames %s larger than fitting the corners of its box would, from the LSR default angle", (_, view) => {
    const bounds = sceneBounds(view);
    const o = { ...OPTIONS, theta: -0.2 };
    const fill = (r: ReturnType<typeof reaches>) => Math.max((r.left + r.right) / 2, (r.top + r.bottom) / 2);
    expect(fill(reaches({ min: bounds.min, max: bounds.max }, o, bounds.points))).toBeLessThan(0.9);
    expect(fill(reaches(bounds, o))).toBeCloseTo(1, 6);
  });

  // Perspective lets the near end set the distance, so centring on the box's middle would leave the far side empty.
  it("centres the coils on screen when the near end is much nearer the camera than the far one", () => {
    const bounds = sceneBounds({ ...INITIAL_VIEW, pitchAU: 52.95, showOuterPlanets: true });
    const o = { ...OPTIONS, theta: 1.2, phi: 1.1 };
    const box = (bounds.min.map((m, i) => (m + bounds.max[i]) / 2)) as Vec3;
    const atBoxCentre = reaches({ ...bounds, lookThrough: box }, o);
    expect(Math.abs(atBoxCentre.left - atBoxCentre.right)).toBeGreaterThan(0.1);
    expectFittedAndCentred(bounds, o);
  });

  it("keeps its line of sight through `lookThrough`, as close as that allows", () => {
    const bounds = { ...sceneBounds({ ...INITIAL_VIEW, showOuterPlanets: true }), lookThrough: [0, 0, 0] as Vec3 };
    const o = { ...OPTIONS, theta: -Math.PI / 2, phi: Math.PI / 2 };
    const { target, distance } = fitBounds(bounds, o);
    const camera = cameraAt(target, distance, o);
    expect(Math.hypot(camera.position.y, camera.position.z)).toBeLessThan(1e-9);
    const r = reaches(bounds, o);
    expect(Math.max(r.left, r.right, r.top, r.bottom)).toBeCloseTo(1, 6);
  });

  describe("with the Sun at rest", () => {
    const views = (["lsr", "galactic"] as const).flatMap((skyFrame) =>
      [
        ["Earth alone", {}],
        ["every planet", { showMoon: true, showInnerPlanets: true, showOuterPlanets: true }],
        ["Earth and the velocity arrows", { showVelocities: true }],
        ["every planet and the velocity arrows", { showMoon: true, showInnerPlanets: true, showOuterPlanets: true, showVelocities: true }],
      ].map(([name, extra]) => [`${name} (${skyFrame})`, { ...INITIAL_VIEW, ...(extra as object), pitchAU: 0, skyFrame }] as const),
    );

    it.each(views)("keeps every drawn point of %s, with room for its sphere, inside the visible area, near its edge", (_, view) => {
      const bounds = sceneBounds(view);
      const { target, distance } = fitBounds(bounds, OPTIONS);
      const camera = cameraAt(target, distance, OPTIONS);
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      const xLimit = OPTIONS.fill;
      const yLimit = OPTIONS.fill * OPTIONS.visibleFraction;
      let tightest = 0;
      for (const { p, pad } of bounds.points!) {
        const centre = new THREE.Vector3(...p);
        for (const [dir, sign] of [[right, 1], [right, -1], [up, 1], [up, -1]] as const) {
          const q = centre.clone().addScaledVector(dir, sign * pad).project(camera);
          expect(Math.abs(q.x)).toBeLessThanOrEqual(xLimit + 1e-9);
          expect(Math.abs(q.y)).toBeLessThanOrEqual(yLimit + 1e-9);
          tightest = Math.max(tightest, Math.abs(q.x) / xLimit, Math.abs(q.y) / yLimit);
        }
      }
      // Not quite 1: a point moved its pad along right or up falls just short of its sphere's edge on screen.
      expect(tightest).toBeGreaterThan(0.85);
    });

    it.each(views)("frames %s closer than the corners of its box would", (_, view) => {
      const bounds = sceneBounds(view);
      const corners = fitBounds({ min: bounds.min, max: bounds.max }, OPTIONS).distance;
      expect(fitBounds(bounds, OPTIONS).distance).toBeLessThan(0.8 * corners);
    });
  });

  it("backs off further when the control bar covers more of the view", () => {
    const bounds = sceneBounds({ ...INITIAL_VIEW, showOuterPlanets: true });
    const open = fitBounds(bounds, { ...OPTIONS, visibleFraction: 1 }).distance;
    const covered = fitBounds(bounds, { ...OPTIONS, visibleFraction: 0.6 }).distance;
    expect(covered).toBeGreaterThan(open);
  });
});

describe("tracedBounds", () => {
  const view = { ...INITIAL_VIEW, pitchAU: 52.95, spanYears: 50, showInnerPlanets: true, showOuterPlanets: true };
  const sunStart = (b: Bounds) => b.points!.find((q) => q.on === "sun")!.p;

  it("is the whole span's box once the whole span is traced", () => {
    expect(tracedBounds(view, 50)).toEqual(sceneBounds(view));
  });

  it("starts where the whole span starts, and reaches no farther along it than the years traced", () => {
    const traced = tracedBounds(view, 5);
    sunStart(traced).forEach((c, i) => expect(c).toBeCloseTo(sunStart(sceneBounds(view))[i], 9));
    const frame = helixFrame(view.pitchAU, view.spanYears);
    const fiveYearsOn = frame.xStart + 5 * frame.pitchUnits;
    expect(traced.max[0]).toBeLessThan(fiveYearsOn + 0.1 * (frame.totalLength - 5 * frame.pitchUnits));
    expect(traced.max[0]).toBeGreaterThan(fiveYearsOn);
  });
});
