import type { PlanetId } from "./bodies";
import { SIDEREAL_YEAR_DAYS } from "./constants";

/** a (AU), e, I, L, ϖ, Ω (degrees). */
type Elements = readonly [number, number, number, number, number, number];

/**
 * JPL's "Keplerian Elements for Approximate Positions of the Major Planets",
 * Table 1 (valid 1800–2050), referred to the J2000 ecliptic and equinox, with
 * their rates per Julian century: https://ssd.jpl.nasa.gov/planets/approx_pos.html
 * Earth's row is the Earth–Moon barycentre's, about 6″ from Earth's centre.
 */
export const ELEMENTS: Readonly<Record<PlanetId | "earth", { at2000: Elements; perCentury: Elements }>> = {
  mercury: {
    at2000: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593],
    perCentury: [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
  },
  venus: {
    at2000: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255],
    perCentury: [0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418],
  },
  earth: {
    at2000: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0],
    perCentury: [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0],
  },
  mars: {
    at2000: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
    perCentury: [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
  },
  jupiter: {
    at2000: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909],
    perCentury: [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
  },
  saturn: {
    at2000: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448],
    perCentury: [-0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
  },
  uranus: {
    at2000: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503],
    perCentury: [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589],
  },
  neptune: {
    at2000: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574],
    perCentury: [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664],
  },
};

const DEG = Math.PI / 180;
const J2000_MS = Date.UTC(2000, 0, 1, 12);
const MS_PER_CENTURY = 36525 * 86400000;

/** Julian centuries from J2000.0. UTC stands in for TT: the ~69 s between them moves nothing here. */
function centuriesSinceJ2000(dateMs: number): number {
  return (dateMs - J2000_MS) / MS_PER_CENTURY;
}

/** The orbital period, in sidereal years, that the mean longitude's rate implies. */
export function periodFromRate(id: PlanetId): number {
  return (360 * 36525) / (ELEMENTS[id].perCentury[3] * SIDEREAL_YEAR_DAYS);
}

/** Heliocentric ecliptic longitude (J2000 ecliptic and equinox) at a date, in radians, 0 to 2π. */
export function heliocentricLongitude(id: PlanetId | "earth", dateMs: number): number {
  const t = centuriesSinceJ2000(dateMs);
  const { at2000, perCentury } = ELEMENTS[id];
  const [, e, inc, meanLon, perihelion, node] = at2000.map((v, i) => v + perCentury[i] * t);
  const m = wrapRadians((meanLon - perihelion) * DEG + Math.PI) - Math.PI;
  let ecc = m + e * Math.sin(m);
  for (let k = 0; k < 10; k++) ecc -= (ecc - e * Math.sin(ecc) - m) / (1 - e * Math.cos(ecc));
  // Position in the orbit's own plane (perihelion along x), then turned into the ecliptic.
  const xp = Math.cos(ecc) - e;
  const yp = Math.sqrt(1 - e * e) * Math.sin(ecc);
  const w = (perihelion - node) * DEG;
  const o = node * DEG;
  const i = inc * DEG;
  const x = (Math.cos(w) * Math.cos(o) - Math.sin(w) * Math.sin(o) * Math.cos(i)) * xp - (Math.sin(w) * Math.cos(o) + Math.cos(w) * Math.sin(o) * Math.cos(i)) * yp;
  const y = (Math.cos(w) * Math.sin(o) + Math.sin(w) * Math.cos(o) * Math.cos(i)) * xp + (Math.cos(w) * Math.cos(o) * Math.cos(i) - Math.sin(w) * Math.sin(o)) * yp;
  return wrapRadians(Math.atan2(y, x));
}

/**
 * The Moon's geocentric ecliptic longitude at a date, in radians: its mean
 * longitude (Meeus, Astronomical Algorithms, 47.1), moved from the equinox of
 * date to J2000's. It leaves out the Moon's periodic terms, so it's within
 * about 8° of where the Moon really is.
 */
export function moonLongitude(dateMs: number): number {
  const t = centuriesSinceJ2000(dateMs);
  const ofDate = 218.3164477 + 481267.88123421 * t;
  return wrapRadians((ofDate - 1.3969713 * t) * DEG);
}

export interface StartLongitudes {
  earth: number;
  moon: number;
  planets: Readonly<Record<PlanetId, number>>;
}

/** Where each body is at t = 0, the date `epochMs`, as the angle `orbitOffset` takes. */
export function startLongitudes(epochMs: number): StartLongitudes {
  const planets = {} as Record<PlanetId, number>;
  for (const id of Object.keys(ELEMENTS) as (PlanetId | "earth")[]) {
    if (id !== "earth") planets[id] = heliocentricLongitude(id, epochMs);
  }
  return { earth: heliocentricLongitude("earth", epochMs), moon: moonLongitude(epochMs), planets };
}

function wrapRadians(a: number): number {
  const full = 2 * Math.PI;
  return ((a % full) + full) % full;
}
