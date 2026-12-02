import { describe, expect, it } from "vitest";
import { PLANETS, type PlanetId } from "./bodies";
import { SIDEREAL_YEAR_DAYS } from "./constants";
import {
  heliocentricPosition,
  MOON_INCLINATION_DEG,
  moonDirection,
  moonLongitude,
  moonOrbitAt,
  orbitAt,
  periodFromRate,
  solveKepler,
  type EclipticVec,
} from "./ephemeris";
import { HORIZONS } from "./horizons.testing";

const DEG = Math.PI / 180;

/** The smallest angle between two longitudes, in degrees. */
function apart(a: number, bDeg: number): number {
  const d = (((a / DEG - bDeg) % 360) + 540) % 360 - 180;
  return Math.abs(d);
}

/** The angle between two directions, in degrees. */
function angle(a: EclipticVec, b: EclipticVec): number {
  const cos = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / Math.hypot(...a) / Math.hypot(...b);
  return Math.acos(Math.min(1, cos)) / DEG;
}

const longitude = (p: EclipticVec) => Math.atan2(p[1], p[0]);
const cross = (a: EclipticVec, b: EclipticVec): EclipticVec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * Heliocentric ecliptic longitudes (J2000 ecliptic and equinox), in degrees,
 * from JPL Horizons (DE441), λ = atan2(y, x) of each body's centre.
 */
const LONGITUDES: Record<string, Record<string, number>> = {
  "2000-01-01T12:00:00Z": { mercury: 253.783, venus: 182.603, earth: 100.378, mars: 359.447, jupiter: 36.295, saturn: 45.722, uranus: 316.419, neptune: 303.929 },
  "2010-01-01T00:00:00Z": { mercury: 80.453, venus: 274.207, earth: 100.312, mars: 116.645, jupiter: 334.337, saturn: 178.434, uranus: 355.626, neptune: 325.75 },
  "2026-11-29T00:00:00Z": { mercury: 177.693, venus: 87.966, earth: 66.393, mars: 113.532, jupiter: 135.818, saturn: 12.823, uranus: 63.328, neptune: 3.006 },
};

describe("orbitAt", () => {
  for (const [date, bodies] of Object.entries(LONGITUDES)) {
    for (const [id, lon] of Object.entries(bodies)) {
      it(`puts ${id} within 1° of Horizons' longitude at its epoch, ${date.slice(0, 10)}`, () => {
        expect(apart(longitude(heliocentricPosition(orbitAt(id as never, Date.parse(date)), 0)), lon)).toBeLessThan(1);
      });
    }
  }

  for (const [date, bodies] of Object.entries(HORIZONS)) {
    for (const [id, rows] of Object.entries(bodies)) {
      it(`keeps ${id} within half a degree of Horizons for a century from ${date.slice(0, 10)}`, () => {
        const orbit = orbitAt(id as never, Date.parse(date));
        for (const [days, ...p] of rows) {
          expect(angle(heliocentricPosition(orbit, days / SIDEREAL_YEAR_DAYS), p as EclipticVec), `+${days} days`).toBeLessThan(0.5);
        }
      });
    }
  }

  // The real inclinations and ascending nodes (NASA's planetary fact sheets, J2000).
  const TILTS: Record<string, [number, number]> = {
    mercury: [7.0, 48.33],
    venus: [3.39, 76.68],
    mars: [1.85, 49.56],
    jupiter: [1.3, 100.46],
    saturn: [2.49, 113.67],
    uranus: [0.77, 74.01],
    neptune: [1.77, 131.78],
  };
  it.each(Object.entries(TILTS))("tilts %s's orbit by its inclination, about its ascending node", (id, [inc, node]) => {
    const { p, q } = orbitAt(id as never, Date.parse("2026-12-01T00:00:00Z"));
    const normal = cross(p, q);
    expect(angle(normal, [0, 0, 1])).toBeCloseTo(inc, 1);
    // The ascending node, where the orbit crosses the ecliptic going north: ecliptic north × the orbit's normal.
    expect(apart(longitude(cross([0, 0, 1], normal)), node)).toBeLessThan(0.1);
  });

  it("keeps Earth's orbit in the ecliptic", () => {
    const { p, q } = orbitAt("earth", Date.parse("2026-12-01T00:00:00Z"));
    expect(angle(cross(p, q), [0, 0, 1])).toBeLessThan(0.01);
  });

  it("brings each body back to the same place after one period, so a path at rest closes", () => {
    const when = Date.parse("2026-12-01T00:00:00Z");
    const bodies: [PlanetId | "earth", number][] = [["earth", 1], ...PLANETS.map((pl): [PlanetId, number] => [pl.id, pl.periodYr])];
    for (const [id, period] of bodies) {
      const orbit = orbitAt(id, when);
      const a = heliocentricPosition(orbit, 0.3);
      const b = heliocentricPosition(orbit, 0.3 + period);
      for (let i = 0; i < 3; i++) expect(b[i]).toBeCloseTo(a[i], 9);
    }
  });
});

describe("solveKepler", () => {
  it.each([0, 0.0167, 0.0934, 0.2056])("solves M = E − e sin E for e = %s all round the orbit", (e) => {
    for (let k = -12; k <= 36; k++) {
      const m = (k / 12) * Math.PI;
      const ecc = solveKepler(m, e);
      expect(ecc - e * Math.sin(ecc) - m).toBeCloseTo(0, 12);
    }
  });
});

describe("moonLongitude", () => {
  it("is within 10° of the Moon's place in Meeus's example 47.a (1992-04-12, λ 133.17° of date)", () => {
    expect(apart(moonLongitude(Date.parse("1992-04-12T00:00:00Z")), 133.17)).toBeLessThan(10);
  });

  it("lines the Moon up with the Sun at a new moon (2000-01-06 18:14 UTC)", () => {
    const when = Date.parse("2000-01-06T18:14:00Z");
    const sunSeenFromEarth = longitude(heliocentricPosition(orbitAt("earth", when), 0)) / DEG + 180;
    expect(apart(moonLongitude(when), sunSeenFromEarth)).toBeLessThan(10);
  });
});

describe("moonDirection", () => {
  it("starts the Moon at its mean longitude, to within the tilt's small shift", () => {
    const when = Date.parse("2026-12-01T00:00:00Z");
    expect(apart(longitude(moonDirection(moonOrbitAt(when), 0)), moonLongitude(when) / DEG)).toBeLessThan(0.2);
  });

  it("puts the Moon within half a degree of its latitude in Meeus's example 47.a (1992-04-12, β −3.23°)", () => {
    const d = moonDirection(moonOrbitAt(Date.parse("1992-04-12T00:00:00Z")), 0);
    expect(Math.asin(d[2]) / DEG).toBeCloseTo(-3.23, 0);
  });

  it("tilts the Moon's orbit 5.145° to the ecliptic", () => {
    const orbit = moonOrbitAt(Date.parse("2026-12-01T00:00:00Z"));
    const lats = Array.from({ length: 360 }, (_, i) => Math.asin(moonDirection(orbit, (i / 360) * (27.32 / SIDEREAL_YEAR_DAYS))[2]) / DEG);
    expect(Math.max(...lats)).toBeCloseTo(MOON_INCLINATION_DEG, 2);
    expect(Math.min(...lats)).toBeCloseTo(-MOON_INCLINATION_DEG, 2);
  });

  it("turns the node backward round the ecliptic once in 18.6 years", () => {
    const orbit = moonOrbitAt(Date.parse("2026-12-01T00:00:00Z"));
    expect((-2 * Math.PI) / orbit.nodeRate / (365.25 / SIDEREAL_YEAR_DAYS)).toBeCloseTo(18.6, 1);
  });
});

describe("periodFromRate", () => {
  it("is within 0.05% of each planet's sidereal period in NASA's fact sheets", () => {
    const days = { mercury: 87.969, venus: 224.701, mars: 686.98, jupiter: 4332.589, saturn: 10759.22, uranus: 30685.4, neptune: 60189 };
    for (const [id, d] of Object.entries(days)) {
      expect(Math.abs((periodFromRate(id as never) * SIDEREAL_YEAR_DAYS) / d - 1)).toBeLessThan(0.0005);
    }
  });

  it("is the period each planet is drawn with", () => {
    for (const p of PLANETS) expect(p.periodYr).toBe(periodFromRate(p.id));
  });
});
