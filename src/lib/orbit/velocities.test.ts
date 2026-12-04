import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { SUN_SPHERE_RADIUS } from "./bodies";
import { RADIUS_UNITS } from "./constants";
import { SkyField } from "./scene/SkyField";
import { galactic, skyAxes } from "./sky";
import { SUN_VELOCITIES, velocityArrows, velocityLabel } from "./velocities";

const FRAMES = ["lsr", "galactic"] as const;
const deg = (rad: number) => (rad * 180) / Math.PI;

/** The table in #21: speed in km/s and direction (galactic l, b). */
const EXPECTED = {
  lsr: { kms: 19.48, l: 56, b: 23 },
  galactic: { kms: 251.0, l: 90, b: 0 },
  localGroup: { kms: 306, l: 99, b: -4 },
  cmb: { kms: 369.82, l: 264.02, b: 48.25 },
} as const;

describe("velocityArrows", () => {
  for (const frame of FRAMES) {
    it(`points each arrow at its galactic l and b, as the sky is turned (${frame})`, () => {
      const axes = skyAxes(frame);
      for (const arrow of velocityArrows(frame)) {
        // Scene to galactic: the scene's axes, weighted by the arrow's components.
        const g = [0, 1, 2].map((i) => axes[0][i] * arrow.dir[0] + axes[1][i] * arrow.dir[1] + axes[2][i] * arrow.dir[2]);
        const want = EXPECTED[arrow.id];
        expect(Math.hypot(...arrow.dir)).toBeCloseTo(1, 12);
        expect((deg(Math.atan2(g[1], g[0])) + 360) % 360).toBeCloseTo(want.l, 9);
        expect(deg(Math.asin(g[2]))).toBeCloseTo(want.b, 9);
      }
    });

    it(`points each arrow where the drawn sky has its direction (${frame})`, () => {
      const sky = new SkyField();
      sky.setFrame(frame);
      for (const arrow of velocityArrows(frame)) {
        const { l, b } = EXPECTED[arrow.id];
        const drawn = new THREE.Vector3(...galactic(l, b)).applyQuaternion(sky.group.quaternion);
        expect(drawn.angleTo(new THREE.Vector3(...arrow.dir))).toBeLessThan(1e-6);
      }
    });
  }

  it("lays the kept frame's own arrow along the Sun's axis", () => {
    for (const frame of FRAMES) {
      const own = velocityArrows(frame).find((a) => a.id === frame)!;
      expect(own.dir[0]).toBeCloseTo(1, 12);
    }
  });

  it("draws the CMB arrow three Earth orbit radii long, and the rest in proportion to speed", () => {
    const arrows = velocityArrows("lsr");
    const cmb = arrows.find((a) => a.id === "cmb")!;
    expect(cmb.length).toBeCloseTo(3 * RADIUS_UNITS, 12);
    for (const a of arrows) {
      expect(a.length / cmb.length).toBeCloseTo(EXPECTED[a.id].kms / EXPECTED.cmb.kms, 3);
      // From the Sun's edge to the tip.
      const startR = Math.hypot(...a.start);
      expect(startR).toBeCloseTo(SUN_SPHERE_RADIUS, 12);
      expect(Math.hypot(...a.tip) - startR).toBeCloseTo(a.length, 12);
    }
    // From whatever Sun it's given: True Sizes' is far smaller, and the lengths stay as they are.
    for (const [i, a] of velocityArrows("lsr", 0.014).entries()) {
      expect(Math.hypot(...a.start)).toBeCloseTo(0.014, 12);
      expect(Math.hypot(...a.tip) - 0.014).toBeCloseTo(arrows[i].length, 12);
    }
    // The LSR arrow is about 1/19 of the CMB's.
    expect(cmb.length / arrows.find((a) => a.id === "lsr")!.length).toBeCloseTo(19, 0);
  });

  it("labels each arrow with what it's relative to and the speed", () => {
    expect(SUN_VELOCITIES.map(velocityLabel)).toEqual([
      "Nearby stars · 19.5 km/s",
      "Galaxy · 251 km/s",
      "Local Group · 306 km/s",
      "CMB · 370 km/s",
    ]);
  });

  it("lists the four motions with a source for each", () => {
    expect(SUN_VELOCITIES.map((v) => v.id)).toEqual(["lsr", "galactic", "localGroup", "cmb"]);
    for (const v of SUN_VELOCITIES) expect(v.source.url).toMatch(/^https:\/\//);
  });
});
