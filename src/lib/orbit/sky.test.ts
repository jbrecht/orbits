import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { SKY_RADIUS, SkyField } from "./scene/SkyField";
import {
  decodeStars,
  ECLIPTIC_NORTH_POLE,
  galactic,
  orbitalPlane,
  orbitTiltDeg,
  SOLAR_APEX,
  skyAxes,
  starColor,
  starIntensity,
  type StarCatalog,
} from "./sky";
import type { Vec3 } from "./cameraFit";
import { PRESETS } from "./view";

const catalog: StarCatalog = decodeStars(new Uint8Array(readFileSync("public/stars.bin")).buffer);
const degreesBetween = (a: Vec3, b: Vec3) =>
  (Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180) / Math.PI;
const star = (i: number): Vec3 => [catalog.directions[i * 3], catalog.directions[i * 3 + 1], catalog.directions[i * 3 + 2]];

describe("the star catalogue", () => {
  it("holds the Yale Bright Star Catalogue, brightest first", () => {
    expect(catalog.count).toBe(9096);
    for (let i = 1; i < catalog.count; i++) expect(catalog.magnitudes[i]).toBeGreaterThanOrEqual(catalog.magnitudes[i - 1]);
  });

  it("decodes Sirius, the brightest, where it is", () => {
    expect(catalog.magnitudes[0]).toBeCloseTo(-1.46, 2);
    expect(degreesBetween(star(0), galactic(227.22, -8.88))).toBeLessThan(0.02);
    expect(catalog.colors[0]).toBeCloseTo(0.0, 2);
  });
});

describe("skyAxes", () => {
  for (const frame of ["lsr", "galactic"] as const) {
    it(`gives orthonormal, right-handed axes with x on the apex (${frame})`, () => {
      const [x, y, z] = skyAxes(frame).map((v) => new THREE.Vector3(...v));
      expect(x.toArray()).toEqual(SOLAR_APEX[frame]);
      for (const v of [x, y, z]) expect(v.length()).toBeCloseTo(1, 10);
      expect(x.dot(y)).toBeCloseTo(0, 10);
      expect(new THREE.Vector3().crossVectors(x, y).distanceTo(z)).toBeCloseTo(0, 10);
      // Up leans toward the north galactic pole.
      expect(y.z).toBeGreaterThan(0.9);
    });
  }

  it("puts the apexes where they belong: near Vega, and near Deneb in Cygnus", () => {
    const vega = galactic(67.44, 19.24);
    const deneb = galactic(84.28, 2.0);
    expect(degreesBetween(SOLAR_APEX.lsr, vega)).toBeLessThan(12);
    expect(degreesBetween(SOLAR_APEX.galactic, deneb)).toBeLessThan(7);
  });
});

describe("SkyField", () => {
  it("turns the sky so the apex lies along the scene's +x and the galactic pole is up", () => {
    const sky = new SkyField();
    for (const frame of ["lsr", "galactic"] as const) {
      sky.setFrame(frame);
      sky.group.updateMatrixWorld();
      const apex = new THREE.Vector3(...SOLAR_APEX[frame]).applyQuaternion(sky.group.quaternion);
      expect(apex.x).toBeCloseTo(1, 6);
      const pole = new THREE.Vector3(0, 0, 1).applyQuaternion(sky.group.quaternion);
      expect(pole.y).toBeGreaterThan(0.9);
    }
  });
});

describe("the ecliptic on the sky", () => {
  it("shows only with the Sun at rest", () => {
    const sky = new SkyField();
    expect(sky.ecliptic.visible).toBe(false);
    sky.showFor({ pitchAU: 0 });
    expect(sky.ecliptic.visible).toBe(true);
    for (const preset of PRESETS.filter((p) => p.pitchAU > 0)) {
      sky.showFor(preset);
      expect(sky.ecliptic.visible).toBe(false);
    }
  });

  for (const frame of ["lsr", "galactic"] as const) {
    it(`draws a great circle at the stars' distance whose pole is the ecliptic pole in scene coordinates (${frame})`, () => {
      const sky = new SkyField();
      sky.setFrame(frame);
      // Each segment's start; the last segment ends back at the first point.
      const positions = sky.ecliptic.geometry.attributes.instanceStart;
      // The group is centred on the camera, here at the origin.
      sky.group.updateMatrixWorld();
      const vertex = (i: number) => new THREE.Vector3().fromBufferAttribute(positions, i).applyMatrix4(sky.ecliptic.matrixWorld);
      const n = positions.count;
      // The stars are drawn on this sphere too.
      const radius = SKY_RADIUS;

      const pole = new THREE.Vector3().crossVectors(vertex(0), vertex(n / 4)).normalize();
      // The vertices are stored as 32-bit floats.
      expect(pole.distanceTo(new THREE.Vector3(...orbitalPlane(frame).normal))).toBeLessThan(1e-5);
      for (let i = 0; i < n; i++) {
        const p = vertex(i);
        expect(Math.abs(p.length() / radius - 1)).toBeLessThan(1e-5);
        expect(Math.abs(p.dot(pole)) / radius).toBeLessThan(1e-5);
      }
    });
  }
});

describe("orbitalPlane", () => {
  const PINNED_NORMALS = { lsr: [0.803, 0.199, -0.562], galactic: [0.862, 0.497, -0.096] } as const;
  const TILTS = { lsr: 36.6, galactic: 30.4 } as const;

  for (const frame of ["lsr", "galactic"] as const) {
    it(`puts the orbits' normal on the ecliptic pole of the sky as drawn (${frame})`, () => {
      const sky = new SkyField();
      sky.setFrame(frame);
      const drawnPole = new THREE.Vector3(...ECLIPTIC_NORTH_POLE).applyQuaternion(sky.group.quaternion);
      const { normal } = orbitalPlane(frame);
      expect(drawnPole.distanceTo(new THREE.Vector3(...normal))).toBeLessThan(1e-9);
      normal.forEach((n, i) => expect(n).toBeCloseTo(PINNED_NORMALS[frame][i], 3));
      expect(orbitTiltDeg(frame)).toBeCloseTo(TILTS[frame], 1);
    });

    it(`starts longitude at the vernal equinox, as the drawn sky places it (${frame})`, () => {
      const sky = new SkyField();
      sky.setFrame(frame);
      const equinox = new THREE.Vector3(...galactic(96.34, -60.19)).applyQuaternion(sky.group.quaternion);
      expect(equinox.angleTo(new THREE.Vector3(...orbitalPlane(frame).u))).toBeLessThan((0.1 * Math.PI) / 180);
    });

    it(`gives an orthonormal, right-handed plane (${frame})`, () => {
      const [u, v, n] = (["u", "v", "normal"] as const).map((k) => new THREE.Vector3(...orbitalPlane(frame)[k]));
      for (const a of [u, v, n]) expect(a.length()).toBeCloseTo(1, 10);
      expect(u.dot(v)).toBeCloseTo(0, 10);
      expect(u.dot(n)).toBeCloseTo(0, 10);
      expect(new THREE.Vector3().crossVectors(u, v).distanceTo(n)).toBeLessThan(1e-9);
    });
  }

  it("tilts the plane differently in each frame, so a preset has to re-tilt it", () => {
    const a = new THREE.Vector3(...orbitalPlane("lsr").normal);
    const b = new THREE.Vector3(...orbitalPlane("galactic").normal);
    expect(a.angleTo(b)).toBeGreaterThan(0.1);
  });
});

describe("star appearance", () => {
  it("tints hot stars blue and cool stars orange, and leaves unknown ones white", () => {
    const [br, , bb] = starColor(-0.3);
    expect(bb).toBeGreaterThan(br);
    const [or, , ob] = starColor(1.5);
    expect(or).toBeGreaterThan(ob);
    expect(starColor(NaN)).toEqual([1, 1, 1]);
  });

  it("draws brighter stars brighter, within limits", () => {
    expect(starIntensity(-1.46)).toBeCloseTo(1, 1);
    expect(starIntensity(3)).toBeGreaterThan(starIntensity(5));
    expect(starIntensity(8)).toBeGreaterThan(0);
  });
});
