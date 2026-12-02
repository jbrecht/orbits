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

/** A direction in J2000 ecliptic coordinates: x toward the vernal equinox, z toward ecliptic north. */
export type EclipticVec = readonly [number, number, number];

/**
 * An orbit as it is at the epoch. Its shape and orientation are held there and
 * only the mean anomaly moves, at the mean longitude's rate, so the orbit is the
 * same ellipse every time round. Through 2126 that stays within half a degree of
 * JPL Horizons, as close as moving every element at Table 1's rates.
 */
export interface Ellipse {
  /** Semi-major axis, AU. */
  a: number;
  e: number;
  /** Mean anomaly at the epoch, radians. */
  m0: number;
  /** Mean motion, radians per sidereal year. */
  n: number;
  /** Toward perihelion. */
  p: EclipticVec;
  /** A quarter turn on from `p`, the way the body goes round. */
  q: EclipticVec;
}

/** Earth's or a planet's orbit, with its elements at the date `epochMs`. */
export function orbitAt(id: PlanetId | "earth", epochMs: number): Ellipse {
  const t = centuriesSinceJ2000(epochMs);
  const { at2000, perCentury } = ELEMENTS[id];
  const [a, e, inc, meanLon, perihelion, node] = at2000.map((v, i) => v + perCentury[i] * t);
  const w = (perihelion - node) * DEG;
  const o = node * DEG;
  const i = inc * DEG;
  const [cw, sw, co, so, ci, si] = [Math.cos(w), Math.sin(w), Math.cos(o), Math.sin(o), Math.cos(i), Math.sin(i)];
  return {
    a,
    e,
    m0: wrapRadians((meanLon - perihelion) * DEG),
    // The model's year is Earth's period, so Earth's path closes after exactly one.
    n: (2 * Math.PI) / (id === "earth" ? 1 : periodFromRate(id)),
    p: [cw * co - sw * so * ci, cw * so + sw * co * ci, sw * si],
    q: [-sw * co - cw * so * ci, -sw * so + cw * co * ci, cw * si],
  };
}

/** The eccentric anomaly E for mean anomaly `m`, solving Kepler's equation M = E − e sin E. */
export function solveKepler(m: number, e: number): number {
  let ecc = m + e * Math.sin(m);
  for (let k = 0; k < 8; k++) {
    const step = (ecc - e * Math.sin(ecc) - m) / (1 - e * Math.cos(ecc));
    ecc -= step;
    if (Math.abs(step) < 1e-12) break;
  }
  return ecc;
}

/**
 * Where a body on `orbit` is `years` after the epoch, from the Sun, in AU, in
 * the orbit's own plane: along `p` and along `q`.
 */
function inPlane(orbit: Ellipse, years: number): [number, number] {
  const ecc = solveKepler(orbit.m0 + orbit.n * years, orbit.e);
  return [orbit.a * (Math.cos(ecc) - orbit.e), orbit.a * Math.sqrt(1 - orbit.e * orbit.e) * Math.sin(ecc)];
}

/** Heliocentric ecliptic position (J2000 ecliptic and equinox) `years` after the epoch of `orbit`, in AU. */
export function heliocentricPosition(orbit: Ellipse, years: number): EclipticVec {
  const [x, y] = inPlane(orbit, years);
  const { p, q } = orbit;
  return [x * p[0] + y * q[0], x * p[1] + y * q[1], x * p[2] + y * q[2]];
}

/** The Moon's orbit's tilt to the ecliptic (Meeus, Astronomical Algorithms, ch. 47). */
export const MOON_INCLINATION_DEG = 5.145;

/**
 * The Moon's path round Earth: a circle at its mean longitude (Meeus 47.1,
 * which leaves out its periodic terms, so within about 8° of where it really
 * is), tilted `MOON_INCLINATION_DEG` about its ascending node, which goes
 * backward round the ecliptic every 18.6 years (Meeus 47.7). Both are moved
 * from the equinox of date to J2000's.
 */
export interface MoonOrbit {
  /** Mean longitude at the epoch, radians. */
  lon0: number;
  /** Radians per sidereal year. */
  n: number;
  /** Ascending node's longitude at the epoch, radians. */
  node0: number;
  /** Radians per sidereal year; negative, since the node goes backward. */
  nodeRate: number;
  inclination: number;
}

/** Degrees per Julian century to radians per sidereal year. */
const perYear = (degPerCentury: number) => ((degPerCentury * SIDEREAL_YEAR_DAYS) / 36525) * DEG;

/** Precession in longitude, degrees per Julian century: the equinox of date moves on from J2000's this fast. */
const PRECESSION = 1.3969713;

export function moonOrbitAt(epochMs: number): MoonOrbit {
  const t = centuriesSinceJ2000(epochMs);
  return {
    lon0: moonLongitude(epochMs),
    n: perYear(481267.88123421 - PRECESSION),
    node0: wrapRadians((125.0445479 - (1934.1362891 + PRECESSION) * t) * DEG),
    nodeRate: perYear(-1934.1362891 - PRECESSION),
    inclination: MOON_INCLINATION_DEG * DEG,
  };
}

/** The Moon's direction from Earth `years` after its epoch, a unit vector in J2000 ecliptic coordinates. */
export function moonDirection(orbit: MoonOrbit, years: number): EclipticVec {
  const node = orbit.node0 + orbit.nodeRate * years;
  // The argument of latitude: how far round from the node, along the orbit.
  const arg = orbit.lon0 + orbit.n * years - node;
  const [cn, sn, ca, sa, ci] = [Math.cos(node), Math.sin(node), Math.cos(arg), Math.sin(arg), Math.cos(orbit.inclination)];
  return [cn * ca - sn * sa * ci, sn * ca + cn * sa * ci, sa * Math.sin(orbit.inclination)];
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
  return wrapRadians((ofDate - PRECESSION * t) * DEG);
}

export interface Orbits {
  earth: Ellipse;
  moon: MoonOrbit;
  planets: Readonly<Record<PlanetId, Ellipse>>;
}

/** Every body's orbit as it is at the date `epochMs`, which is t = 0. */
export function orbitsAt(epochMs: number): Orbits {
  const planets = {} as Record<PlanetId, Ellipse>;
  for (const id of Object.keys(ELEMENTS) as (PlanetId | "earth")[]) {
    if (id !== "earth") planets[id] = orbitAt(id, epochMs);
  }
  return { earth: orbitAt("earth", epochMs), moon: moonOrbitAt(epochMs), planets };
}

function wrapRadians(a: number): number {
  const full = 2 * Math.PI;
  return ((a % full) + full) % full;
}
