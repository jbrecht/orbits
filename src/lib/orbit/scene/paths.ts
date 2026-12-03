import type * as THREE from "three";
import type { Line2 } from "three/examples/jsm/lines/Line2.js";
import { SOUTH_PATH_SHADE, type PlanetConfig } from "../bodies";
import { ELEMENTS } from "../ephemeris";
import { bodyPosition, perihelionSpeedUp, southOfEcliptic, type HelixFrame, type SceneOrbits } from "../physics";
import type { OrbitalPlane } from "../sky";
import { makeCurveLine, ParametricCurve } from "./geometry";

export const PLANET_PATH_OPACITY = 0.85;

/**
 * A planet's path over `years` from the epoch. Given `ecliptic`, the plane
 * `orbits` was placed by, the path is drawn fainter where the planet is south
 * of it, each point by its own side, so the change at a node takes one segment.
 */
export function makePlanetPath(
  orbits: SceneOrbits,
  frame: HelixFrame,
  planet: PlanetConfig,
  years: number,
  resolution: THREE.Vector2,
  ecliptic: OrbitalPlane | null = null,
): Line2 {
  const curve = new ParametricCurve((t, target) => target.set(...bodyPosition(orbits, frame, planet, t * years)));
  // Sampled evenly in time, so more finely for a body that speeds up more at perihelion (Mercury by half again).
  const segments = clampSegments((years / planet.periodYr) * 72 * perihelionSpeedUp(ELEMENTS[planet.id].at2000[1]), 200, 12000);
  const south = planet.southShade ?? SOUTH_PATH_SHADE;
  const shade = ecliptic ? (t: number) => (southOfEcliptic(orbits, ecliptic, planet, t * years) ? south : 1) : undefined;
  return makeCurveLine(curve, segments, planet.color, planet.pathWidthPx, resolution, PLANET_PATH_OPACITY, shade);
}

export function clampSegments(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(n)));
}
