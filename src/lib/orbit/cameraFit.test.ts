import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PLANETS, SUN_GLOW_RADIUS } from "./bodies";
import { fitBounds, sceneBounds, type Bounds, type FitOptions, type Vec3 } from "./cameraFit";
import { RADIUS_UNITS, auToUnits } from "./constants";
import { drawnPoints } from "./drawnPoints.testing";
import { axisExtension, axisOverhang, helixFrame, restAxisReach } from "./physics";
import { VELOCITY_LABEL_REACH, velocityArrows } from "./velocities";
import { INITIAL_VIEW, isPlanetVisible } from "./view";

const OPTIONS: FitOptions = { theta: 0.52, phi: 1.18, fovDeg: 45, aspect: 1.6, visibleFraction: 0.8, fill: 0.92 };

/** Where each corner of `bounds` lands in normalized device coordinates, seen through a real three.js camera. */
function projectCorners(bounds: Bounds, o: FitOptions): THREE.Vector3[] {
  const { target, distance } = fitBounds(bounds, o);
  const camera = cameraAt(target, distance, o);
  const corners: THREE.Vector3[] = [];
  for (let c = 0; c < 8; c++) {
    const p = [0, 1, 2].map((i) => ((c >> i) & 1 ? bounds.max[i] : bounds.min[i]));
    corners.push(new THREE.Vector3(p[0], p[1], p[2]).project(camera));
  }
  return corners;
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
    ])(`covers every tilted path in %s, with room for its spheres, and the ring of Earth's orbit (${skyFrame})`, (_, view) => {
      const v = { ...view, skyFrame };
      // A little slack: the box is sampled, and these points fall between its samples.
      const slack = 0.01 * Math.max(1, ...PLANETS.filter((p) => isPlanetVisible(v, p)).map((p) => auToUnits(p.radiusAU)));
      for (const b of [sceneBounds(v), sceneBounds(v, false)]) {
        for (const { p, pad } of drawnPoints(v)) {
          for (let axis = 0; axis < 3; axis++) {
            expect(p[axis] - pad).toBeGreaterThanOrEqual(b.min[axis] - slack);
            expect(p[axis] + pad).toBeLessThanOrEqual(b.max[axis] + slack);
          }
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
    expect(b.max[1]).toBeGreaterThan(RADIUS_UNITS);
    expect(b.min[2]).toBeLessThan(-RADIUS_UNITS);
  });

  it("with the Sun at rest, covers each planet's full orbit whatever the span, and the axis without its arrow", () => {
    const b = sceneBounds({ ...INITIAL_VIEW, pitchAU: 0, showOuterPlanets: true });
    const neptune = auToUnits(30.047);
    // Neptune's orbit is tilted out of the y–z plane, so it spans less than its diameter there, but far more than its 2-year arc.
    expect(Math.min(b.max[1] - b.min[1], b.max[2] - b.min[2])).toBeGreaterThan(1.5 * neptune);
    const axisEnd = sceneBounds({ ...INITIAL_VIEW, pitchAU: 0 }).points!.filter((q) => q.on === "axis");
    expect(Math.max(...axisEnd.map((q) => q.p[0]))).toBe(axisExtension(0).extend);
    // At the outer planets' scale the axis reaches past Neptune's orbit, so it can still be seen.
    expect(b.max[0]).toBe(restAxisReach({ ...INITIAL_VIEW, pitchAU: 0, showOuterPlanets: true }));
    expect(b.max[0]).toBeGreaterThan(neptune);
  });

  it("with the Sun at rest, and only then, takes in each velocity arrow's tip and the room past it for its label", () => {
    for (const skyFrame of ["lsr", "galactic"] as const) {
      const points = sceneBounds({ ...INITIAL_VIEW, pitchAU: 0, skyFrame }).points!;
      for (const { tip, dir } of velocityArrows(skyFrame)) {
        expect(points.some((q) => q.on === "arrow" && q.p.every((v, i) => v === tip[i]))).toBe(true);
        const room = tip.map((t, i) => t + dir[i] * VELOCITY_LABEL_REACH);
        expect(points.some((q) => q.on === "label" && q.p.every((v, i) => Math.abs(v - room[i]) < 1e-12))).toBe(true);
      }
      expect(sceneBounds({ ...INITIAL_VIEW, skyFrame }, true, true).points!.some((q) => q.on === "arrow")).toBe(false);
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
  ])("keeps every corner of %s inside the visible area, touching its edge", (_, view) => {
    const corners = projectCorners(sceneBounds(view), OPTIONS);
    const xLimit = OPTIONS.fill;
    const yLimit = OPTIONS.fill * OPTIONS.visibleFraction;
    for (const p of corners) {
      expect(Math.abs(p.x)).toBeLessThanOrEqual(xLimit + 1e-9);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(yLimit + 1e-9);
      expect(p.z).toBeLessThan(1);
    }
    const tightest = Math.max(...corners.map((p) => Math.max(Math.abs(p.x) / xLimit, Math.abs(p.y) / yLimit)));
    expect(tightest).toBeCloseTo(1, 6);
  });

  it.each([
    ["end-on", Math.PI / 2, Math.PI / 2],
    ["side-on", 0, Math.PI / 2],
    ["from above, axis up the screen", Math.PI / 2, 0.12],
    ["from below, axis up the screen", Math.PI / 2, Math.PI - 0.12],
    ["past a full turn", 0.52 + 4 * Math.PI, 1.18],
    ["at a negative angle", -2.3, 0.9],
  ])("keeps every corner inside the visible area, touching its edge, seen %s", (_, theta, phi) => {
    const o = { ...OPTIONS, theta, phi };
    const corners = projectCorners(sceneBounds({ ...INITIAL_VIEW, pitchAU: 52.95, showOuterPlanets: true }), o);
    const xLimit = o.fill;
    const yLimit = o.fill * o.visibleFraction;
    for (const p of corners) {
      expect(Math.abs(p.x)).toBeLessThanOrEqual(xLimit + 1e-9);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(yLimit + 1e-9);
      expect(p.z).toBeLessThan(1);
    }
    const tightest = Math.max(...corners.map((p) => Math.max(Math.abs(p.x) / xLimit, Math.abs(p.y) / yLimit)));
    expect(tightest).toBeCloseTo(1, 6);
  });

  describe("with the Sun at rest", () => {
    const views = (["lsr", "galactic"] as const).flatMap((skyFrame) =>
      [
        ["Earth alone", {}],
        ["every planet", { showMoon: true, showInnerPlanets: true, showOuterPlanets: true }],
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
