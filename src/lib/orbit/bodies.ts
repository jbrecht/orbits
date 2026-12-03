import { periodFromRate } from "./ephemeris";

export type PlanetGroup = "inner" | "outer";

export interface PlanetConfig {
  id: PlanetId;
  name: string;
  symbol: string;
  group: PlanetGroup;
  /** Orbital period in Earth (sidereal) years, from the rate of its mean longitude. */
  periodYr: number;
  sphereRadius: number;
  /** Width of the orbit path on screen, in CSS pixels. */
  pathWidthPx: number;
  color: number;
  emissive: number;
  /** In place of `SOUTH_PATH_SHADE`, for a path whose colour is too dark to stay visible at it. */
  southShade?: number;
}

/**
 * How bright a path's stretch south of the ecliptic is drawn with the Sun at
 * rest, against 1 north of it: its colour is multiplied by this, so Face-on
 * shows which half of each orbit dips below the disc.
 */
export const SOUTH_PATH_SHADE = 0.45;

export const PLANET_IDS = [
  "mercury",
  "venus",
  "mars",
  "jupiter",
  "saturn",
  "uranus",
  "neptune",
] as const;
export type PlanetId = (typeof PLANET_IDS)[number];
export type BodyId = "sun" | "earth" | "moon" | PlanetId;

/**
 * Every planet moves forward at the Sun's speed, so a planet's pitch is
 * Earth's pitch × its period.
 */
export const PLANETS: readonly PlanetConfig[] = [
  { id: "mercury", name: "Mercury", symbol: "☿", group: "inner", periodYr: periodFromRate("mercury"), sphereRadius: 0.15, pathWidthPx: 1.6, color: 0xa8a29e, emissive: 0x57534e },
  { id: "venus", name: "Venus", symbol: "♀", group: "inner", periodYr: periodFromRate("venus"), sphereRadius: 0.215, pathWidthPx: 2, color: 0xfde68a, emissive: 0xb45309 },
  { id: "mars", name: "Mars", symbol: "♂", group: "inner", periodYr: periodFromRate("mars"), sphereRadius: 0.18, pathWidthPx: 1.8, color: 0xf87171, emissive: 0x991b1b },
  { id: "jupiter", name: "Jupiter", symbol: "♃", group: "outer", periodYr: periodFromRate("jupiter"), sphereRadius: 0.46, pathWidthPx: 2.8, color: 0xfb923c, emissive: 0x9a3412 },
  { id: "saturn", name: "Saturn", symbol: "♄", group: "outer", periodYr: periodFromRate("saturn"), sphereRadius: 0.39, pathWidthPx: 2.6, color: 0xfcd34d, emissive: 0x92400e },
  { id: "uranus", name: "Uranus", symbol: "♅", group: "outer", periodYr: periodFromRate("uranus"), sphereRadius: 0.31, pathWidthPx: 2.4, color: 0x5eead4, emissive: 0x115e59 },
  { id: "neptune", name: "Neptune", symbol: "♆", group: "outer", periodYr: periodFromRate("neptune"), sphereRadius: 0.3, pathWidthPx: 2.4, color: 0x6366f1, emissive: 0x312e81, southShade: 0.6 },
];

/** The Sun's sphere, Earth's and the Moon's, in world units: far larger than true scale against the orbits, or they'd be too small to see. */
export const SUN_SPHERE_RADIUS = 0.4;
export const EARTH_SPHERE_RADIUS = 0.23;
export const MOON_SPHERE_RADIUS = 0.09;
/** The Sun is never drawn smaller than this radius on screen, in CSS pixels, so it can be found from far out. */
export const SUN_MIN_RADIUS_PX = 5;

/** What to scale the Sun by when `SUN_SPHERE_RADIUS` would be `radiusPx` on screen: up to `SUN_MIN_RADIUS_PX`, and never down. */
export function sunScale(radiusPx: number): number {
  return radiusPx > 0 && radiusPx < SUN_MIN_RADIUS_PX ? SUN_MIN_RADIUS_PX / radiusPx : 1;
}
/** An arrowhead's base radius, as a share of its length. */
export const ARROWHEAD_RADIUS = 0.45;
/** The Sun's arrowhead may always be drawn this long on screen, as a share of the view's height. */
export const ARROWHEAD_MAX_VIEW_SHARE = 0.03;
/** The Sun's arrowhead may always be drawn this long on screen, as a share of the Sun across. */
export const ARROWHEAD_MAX_SUN_SHARE = 1;

/**
 * What to scale the Sun's arrowhead by when it would be `lengthPx` long on
 * screen, in a view `viewHeightPx` tall, with the Sun `sunPx` across:
 * it's drawn no longer than the larger of the two shares. Fitted views draw it
 * shorter than that, except where perspective brings its end of the axis close
 * while the Sun stays far (Face-on at Nearby Stars), where it would otherwise
 * outweigh the Sun. The Sun's share leaves it its size where the Sun is drawn
 * large, as at slow speeds; zooming in can still trim it where it's long
 * against the Sun (Galactic, long spans).
 */
export function arrowHeadScale(lengthPx: number, viewHeightPx: number, sunPx: number): number {
  const maxPx = Math.max(ARROWHEAD_MAX_VIEW_SHARE * viewHeightPx, ARROWHEAD_MAX_SUN_SHARE * sunPx);
  return lengthPx > maxPx ? maxPx / lengthPx : 1;
}
/** How far Jupiter's band and Saturn's rings reach from the planet's centre, in sphere radii. */
export const JUPITER_BAND_OUTER = 1.42;
export const SATURN_RINGS_OUTER = 2.35;

/**
 * Where each body's label is anchored, above its centre (the Sun's below), in
 * world units. A label is centred on its anchor.
 */
export const SUN_LABEL_DROP = 0.65;
export const EARTH_LABEL_LIFT = 0.66;
export const MOON_LABEL_LIFT = 0.36;
/** A planet's label sits this far above the top of its sphere. */
export const PLANET_LABEL_GAP = 0.65;

/** How far a planet's sphere, band or rings reach from its centre. */
export function planetReach(p: PlanetConfig): number {
  const scale = p.id === "saturn" ? SATURN_RINGS_OUTER : p.id === "jupiter" ? JUPITER_BAND_OUTER : 1;
  return p.sphereRadius * scale;
}

export interface BodyLabelInfo {
  id: BodyId;
  name: string;
  symbol: string;
  title: string;
}

export const BODY_LABELS: readonly BodyLabelInfo[] = [
  { id: "sun", name: "Sun", symbol: "☉", title: "Sun" },
  { id: "earth", name: "Earth", symbol: "⊕", title: "Earth" },
  { id: "moon", name: "Moon", symbol: "☽", title: "Moon (13.37 orbits/yr)" },
  ...PLANETS.map((p) => ({ id: p.id, name: p.name, symbol: p.symbol, title: p.name })),
];
