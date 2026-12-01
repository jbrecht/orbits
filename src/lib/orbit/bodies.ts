import { periodFromRate } from "./ephemeris";

export type PlanetGroup = "inner" | "outer";

export interface PlanetConfig {
  id: PlanetId;
  name: string;
  symbol: string;
  group: PlanetGroup;
  /** Semi-major axis. */
  radiusAU: number;
  /** Orbital period in Earth (sidereal) years, from the rate of its mean longitude. */
  periodYr: number;
  sphereRadius: number;
  /** Width of the orbit path on screen, in CSS pixels. */
  pathWidthPx: number;
  color: number;
  emissive: number;
}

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
  { id: "mercury", name: "Mercury", symbol: "☿", group: "inner", radiusAU: 0.387, periodYr: periodFromRate("mercury"), sphereRadius: 0.3, pathWidthPx: 1.6, color: 0xa8a29e, emissive: 0x57534e },
  { id: "venus", name: "Venus", symbol: "♀", group: "inner", radiusAU: 0.723, periodYr: periodFromRate("venus"), sphereRadius: 0.43, pathWidthPx: 2, color: 0xfde68a, emissive: 0xb45309 },
  { id: "mars", name: "Mars", symbol: "♂", group: "inner", radiusAU: 1.524, periodYr: periodFromRate("mars"), sphereRadius: 0.36, pathWidthPx: 1.8, color: 0xf87171, emissive: 0x991b1b },
  { id: "jupiter", name: "Jupiter", symbol: "♃", group: "outer", radiusAU: 5.204, periodYr: periodFromRate("jupiter"), sphereRadius: 0.92, pathWidthPx: 2.8, color: 0xfb923c, emissive: 0x9a3412 },
  { id: "saturn", name: "Saturn", symbol: "♄", group: "outer", radiusAU: 9.582, periodYr: periodFromRate("saturn"), sphereRadius: 0.78, pathWidthPx: 2.6, color: 0xfcd34d, emissive: 0x92400e },
  { id: "uranus", name: "Uranus", symbol: "♅", group: "outer", radiusAU: 19.201, periodYr: periodFromRate("uranus"), sphereRadius: 0.62, pathWidthPx: 2.4, color: 0x5eead4, emissive: 0x115e59 },
  { id: "neptune", name: "Neptune", symbol: "♆", group: "outer", radiusAU: 30.047, periodYr: periodFromRate("neptune"), sphereRadius: 0.6, pathWidthPx: 2.4, color: 0x6366f1, emissive: 0x312e81 },
];

/** The Sun's sphere and glow, Earth's sphere and glow and the Moon's sphere, in world units. */
export const SUN_SPHERE_RADIUS = 0.95;
export const SUN_GLOW_RADIUS = 1.55;
export const EARTH_SPHERE_RADIUS = 0.46;
export const EARTH_GLOW_RADIUS = 0.62;
export const MOON_SPHERE_RADIUS = 0.18;
/** Half the width of the ring that shows Earth's orbit around where the Sun is now. */
export const EARTH_RING_HALF_WIDTH = 0.04;
/** An arrowhead's base radius, as a share of its length. */
export const ARROWHEAD_RADIUS = 0.45;
/** The Sun's arrowhead may always be drawn this long on screen, as a share of the view's height. */
export const ARROWHEAD_MAX_VIEW_SHARE = 0.05;
/** The Sun's arrowhead may always be drawn this long on screen, as a share of the Sun's glow across. */
export const ARROWHEAD_MAX_GLOW_SHARE = 1 / 3;

/**
 * What to scale the Sun's arrowhead by when it would be `lengthPx` long on
 * screen, in a view `viewHeightPx` tall, with the Sun's glow `sunGlowPx` across:
 * it's drawn no longer than the larger of the two shares. Fitted views draw it
 * shorter than that, except where perspective brings its end of the axis close
 * while the Sun stays far (Face-on at Nearby Stars), where it would otherwise
 * outweigh the Sun. The glow's share leaves it its size where the Sun is drawn
 * large, as at slow speeds; zooming in can still trim it where it's long
 * against the Sun (Galactic, long spans).
 */
export function arrowHeadScale(lengthPx: number, viewHeightPx: number, sunGlowPx: number): number {
  const maxPx = Math.max(ARROWHEAD_MAX_VIEW_SHARE * viewHeightPx, ARROWHEAD_MAX_GLOW_SHARE * sunGlowPx);
  return lengthPx > maxPx ? maxPx / lengthPx : 1;
}
/** How far Jupiter's band and Saturn's rings reach from the planet's centre, in sphere radii. */
export const JUPITER_BAND_OUTER = 1.42;
export const SATURN_RINGS_OUTER = 2.35;

/**
 * Where each body's label is anchored, above its centre (the Sun's below), in
 * world units. A label is centred on its anchor, except that the Sun's and
 * Earth's keep clear of their glow on screen and of each other (see
 * `placeSunAndEarthLabels`).
 */
export const SUN_LABEL_DROP = 1.75;
export const EARTH_LABEL_LIFT = 1.05;
export const MOON_LABEL_LIFT = 0.45;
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
