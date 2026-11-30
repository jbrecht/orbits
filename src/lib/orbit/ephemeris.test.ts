import { describe, expect, it } from "vitest";
import { PLANETS } from "./bodies";
import { SIDEREAL_YEAR_DAYS } from "./constants";
import { heliocentricLongitude, moonLongitude, periodFromRate, startLongitudes } from "./ephemeris";

const DEG = Math.PI / 180;

/** The smallest angle between two longitudes, in degrees. */
function apart(a: number, bDeg: number): number {
  const d = (((a / DEG - bDeg) % 360) + 540) % 360 - 180;
  return Math.abs(d);
}

/**
 * Heliocentric ecliptic longitudes (J2000 ecliptic and equinox), in degrees,
 * from JPL Horizons (DE441): VECTORS, CENTER='500@10', REF_PLANE='ECLIPTIC',
 * λ = atan2(y, x) of each body's centre.
 */
const HORIZONS: Record<string, Record<string, number>> = {
  "2000-01-01T12:00:00Z": { mercury: 253.783, venus: 182.603, earth: 100.378, mars: 359.447, jupiter: 36.295, saturn: 45.722, uranus: 316.419, neptune: 303.929 },
  "2010-01-01T00:00:00Z": { mercury: 80.453, venus: 274.207, earth: 100.312, mars: 116.645, jupiter: 334.337, saturn: 178.434, uranus: 355.626, neptune: 325.75 },
  "2026-11-29T00:00:00Z": { mercury: 177.693, venus: 87.966, earth: 66.393, mars: 113.532, jupiter: 135.818, saturn: 12.823, uranus: 63.328, neptune: 3.006 },
};

describe("heliocentricLongitude", () => {
  for (const [date, bodies] of Object.entries(HORIZONS)) {
    for (const [id, lon] of Object.entries(bodies)) {
      it(`puts ${id} within 1° of Horizons on ${date.slice(0, 10)}`, () => {
        expect(apart(heliocentricLongitude(id as never, Date.parse(date)), lon)).toBeLessThan(1);
      });
    }
  }
});

describe("moonLongitude", () => {
  it("is within 10° of the Moon's place in Meeus's example 47.a (1992-04-12, λ 133.17° of date)", () => {
    expect(apart(moonLongitude(Date.parse("1992-04-12T00:00:00Z")), 133.17)).toBeLessThan(10);
  });

  it("lines the Moon up with the Sun at a new moon (2000-01-06 18:14 UTC)", () => {
    const when = Date.parse("2000-01-06T18:14:00Z");
    const sunSeenFromEarth = heliocentricLongitude("earth", when) / DEG + 180;
    expect(apart(moonLongitude(when), sunSeenFromEarth)).toBeLessThan(10);
  });
});

describe("startLongitudes", () => {
  it("gives every planet and Earth its longitude at the date", () => {
    const when = Date.parse("2026-11-29T00:00:00Z");
    const start = startLongitudes(when);
    expect(apart(start.earth, HORIZONS["2026-11-29T00:00:00Z"].earth)).toBeLessThan(1);
    for (const p of PLANETS) expect(apart(start.planets[p.id], HORIZONS["2026-11-29T00:00:00Z"][p.id])).toBeLessThan(1);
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
