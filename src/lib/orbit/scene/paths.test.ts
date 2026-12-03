import * as THREE from "three";
import type { InterleavedBufferAttribute } from "three";
import { describe, expect, it } from "vitest";
import { PLANETS, SOUTH_PATH_SHADE } from "../bodies";
import { orbitsAt } from "../ephemeris";
import { bodyOffset, helixFrame, sceneOrbits, southOfEcliptic } from "../physics";
import { orbitalPlane } from "../sky";
import { makePlanetPath, PLANET_PATH_OPACITY } from "./paths";

const TODAY = Date.parse("2026-12-01T00:00:00Z");
const RESOLUTION = new THREE.Vector2(800, 600);
const REST = helixFrame(0, 1);
const MARS = PLANETS.find((p) => p.id === "mars")!;
const NEPTUNE = PLANETS.find((p) => p.id === "neptune")!;

// Each ascending node's ecliptic longitude, in degrees (NASA's planetary fact sheets, J2000).
const NODES: Record<string, number> = {
  mercury: 48.33,
  venus: 76.68,
  mars: 49.56,
  jupiter: 100.46,
  saturn: 113.67,
  uranus: 74.01,
  neptune: 131.78,
};

const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

describe.each(["galactic", "lsr"] as const)("southOfEcliptic, with the %s sky", (sky) => {
  const plane = orbitalPlane(sky);
  const orbits = sceneOrbits(plane, orbitsAt(TODAY));

  it.each(PLANETS)("has $name south for the half turn before its ascending node", (planet) => {
    let north = 0;
    let south = 0;
    for (let i = 0; i < 720; i++) {
      const years = (i / 720) * planet.periodYr;
      const offset = bodyOffset(orbits, planet, years);
      // The longitude comes from the ecliptic's own two axes, not its normal, so a flipped normal can't agree with itself here.
      const fromNode = Math.atan2(dot(offset, plane.v), dot(offset, plane.u)) - (NODES[planet.id] * Math.PI) / 180;
      if (Math.abs(Math.sin(fromNode)) < Math.sin((2 * Math.PI) / 180)) continue;
      const expected = Math.sin(fromNode) < 0;
      expect(southOfEcliptic(orbits, plane, planet, years)).toBe(expected);
      if (expected) south++;
      else north++;
    }
    expect(north).toBeGreaterThan(200);
    expect(south).toBeGreaterThan(200);
  });

  it("never has Earth south, though its elements drift a little from the ecliptic", () => {
    let dips = 0;
    for (let i = 0; i < 360; i++) {
      const years = i / 360;
      if (dot(bodyOffset(orbits, "earth", years), plane.normal) < 0) dips++;
      expect(southOfEcliptic(orbits, plane, "earth", years)).toBe(false);
    }
    // Without the exception the sign alone would dim part of Earth's path.
    expect(dips).toBeGreaterThan(0);
  });
});

describe("makePlanetPath", () => {
  const plane = orbitalPlane("galactic");
  const orbits = sceneOrbits(plane, orbitsAt(TODAY));

  /** The brightness at each segment's start and end, from the path's colours. */
  function shades(planet: typeof MARS, ecliptic: typeof plane | null, years = planet.periodYr, frame = REST) {
    const line = makePlanetPath(orbits, frame, planet, years, RESOLUTION, ecliptic);
    const attr = line.geometry.getAttribute("instanceColorStart") as InterleavedBufferAttribute | undefined;
    const segments = (line.geometry.getAttribute("instanceStart") as InterleavedBufferAttribute).count;
    return { line, segments, colours: attr ? (attr.data.array as Float32Array) : null };
  }

  it("draws each point south of the ecliptic fainter, and the rest at full brightness", () => {
    const { colours, segments } = shades(MARS, plane);
    expect(colours).toHaveLength(segments * 6);
    let dimmed = 0;
    for (let s = 0; s < segments; s++) {
      for (const [end, at] of [[0, s], [3, s + 1]] as const) {
        const south = southOfEcliptic(orbits, plane, MARS, (at / segments) * MARS.periodYr);
        const rgb = [...colours!.subarray(s * 6 + end, s * 6 + end + 3)];
        for (const c of rgb) expect(c).toBeCloseTo(south ? SOUTH_PATH_SHADE : 1, 6);
        if (south) dimmed++;
      }
    }
    expect(dimmed).toBeGreaterThan(segments * 0.8);
    expect(dimmed).toBeLessThan(segments * 1.2);
  });

  it("changes brightness twice round the orbit, at the nodes", () => {
    const { colours, segments } = shades(MARS, plane);
    let changes = 0;
    for (let s = 0; s < segments; s++) if (colours![s * 6] !== colours![s * 6 + 3]) changes++;
    expect(changes).toBe(2);
  });

  it("keeps Neptune's dark path brighter south of the ecliptic than the others'", () => {
    const { colours } = shades(NEPTUNE, plane);
    const values = new Set([...colours!].map((c) => Math.round(c * 100) / 100));
    expect([...values].sort()).toEqual([NEPTUNE.southShade, 1]);
    expect(NEPTUNE.southShade).toBeGreaterThan(SOUTH_PATH_SHADE);
  });

  it("leaves the path's own colour and opacity alone, so the intro's fades still hold", () => {
    const { line } = shades(MARS, plane);
    expect(line.material.color.getHex()).toBe(MARS.color);
    expect(line.material.opacity).toBe(PLANET_PATH_OPACITY);
    expect(line.material.vertexColors).toBe(true);
  });

  it("draws the path evenly when given no ecliptic, as while the Sun moves", () => {
    const { line, colours } = shades(MARS, null, 3, helixFrame(4.11, 3));
    expect(colours).toBeNull();
    expect(line.material.vertexColors).toBe(false);
  });
});
