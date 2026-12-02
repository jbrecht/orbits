import {
  ARROWHEAD_RADIUS,
  EARTH_GLOW_RADIUS,
  EARTH_LABEL_LIFT,
  EARTH_RING_HALF_WIDTH,
  MOON_LABEL_LIFT,
  MOON_SPHERE_RADIUS,
  PLANET_LABEL_GAP,
  PLANETS,
  SUN_GLOW_RADIUS,
  SUN_LABEL_DROP,
  planetReach,
} from "./bodies";
import type { Vec3 } from "./cameraFit";
import { MOON_PERIOD_YR, RADIUS_UNITS } from "./constants";
import { orbitsAt } from "./ephemeris";
import { bodyOffset, eclipticDiscRadius, helixFrame, orbitOffset, sceneOrbits, sunX } from "./physics";
import { orbitalPlane } from "./sky";
import { VELOCITY_LABEL_REACH, velocityArrows } from "./velocities";
import { isPlanetVisible, sunAtRest, velocitiesShown, type ViewState } from "./view";

export interface DrawnPoint {
  /**
   * What the point is on: a body's path ("sun" for the Sun's sphere), "ring" for
   * the ring of Earth's orbit around where the Sun is, "disc" for the edge of the
   * ecliptic's disc (with the Sun at rest), "arrow" for a velocity arrow's head,
   * or "label" for a label's anchor.
   */
  orbit: string;
  p: Vec3;
  /** How far the sphere riding there reaches from it; 0 for a ring's edge or a label's anchor. */
  pad: number;
}

/** Samples per orbit, four times as many as `sceneBounds` takes. */
const PER_ORBIT = 384;
/** Samples across the whole span, between the first and last orbits. */
const ACROSS_SPAN = 2000;

/**
 * Points along everything the view draws away from the axis: each path with the
 * sphere that rides on it and its label's anchor, the Moon and its label all
 * round Earth, the Sun's sphere and label, and the ring of Earth's orbit at
 * every moment of playback, or with the Sun at rest the ecliptic's disc, the
 * velocity arrows' heads and the room past each tip for its label. Test-only.
 *
 * Each body is sampled finely over its first and last orbits, where its path
 * reaches farthest back and forward (every orbit reaches as far across the
 * path), and more coarsely between them.
 */
export function drawnPoints(view: ViewState): DrawnPoint[] {
  const atRest = sunAtRest(view.pitchAU);
  const frame = helixFrame(view.pitchAU, view.spanYears);
  const plane = orbitalPlane(view.skyFrame);
  const points: DrawnPoint[] = [];

  const times = (periodYr: number): number[] => {
    // At rest each path is one full orbit.
    const span = atRest ? periodYr : view.spanYears;
    const window = Math.min(periodYr, span);
    const t: number[] = [];
    for (let i = 0; i <= PER_ORBIT; i++) t.push((i / PER_ORBIT) * window, span - window + (i / PER_ORBIT) * window);
    for (let i = 0; i <= ACROSS_SPAN; i++) t.push((i / ACROSS_SPAN) * span);
    return t;
  };

  for (const years of [0, atRest ? 0 : view.spanYears]) {
    const x = sunX(frame, years);
    points.push({ orbit: "sun", p: [x, 0, 0], pad: SUN_GLOW_RADIUS }, { orbit: "label", p: [x, -SUN_LABEL_DROP, 0], pad: 0 });
  }

  const orbits = sceneOrbits(plane, orbitsAt(view.epoch));
  for (const years of times(1)) {
    const earth = bodyOffset(orbits, "earth", years);
    earth[0] += sunX(frame, years);
    points.push(
      { orbit: "earth", p: earth, pad: EARTH_GLOW_RADIUS },
      { orbit: "label", p: [earth[0], earth[1] + EARTH_LABEL_LIFT, earth[2]], pad: 0 },
    );
    // The Moon goes round 13 times a year, too fast to sample by time, so it's tried all round Earth.
    for (let k = 0; view.showMoon && k < 24; k++) {
      const moon = bodyOffset(orbits, "moon", years + (k / 24) * MOON_PERIOD_YR);
      const m: Vec3 = [earth[0] + moon[0], earth[1] + moon[1], earth[2] + moon[2]];
      points.push({ orbit: "moon", p: m, pad: MOON_SPHERE_RADIUS }, { orbit: "label", p: [m[0], m[1] + MOON_LABEL_LIFT, m[2]], pad: 0 });
    }
  }

  for (const planet of PLANETS) {
    if (!isPlanetVisible(view, planet)) continue;
    for (const years of times(planet.periodYr)) {
      const o = bodyOffset(orbits, planet, years);
      o[0] += sunX(frame, years);
      points.push(
        { orbit: planet.id, p: o, pad: planetReach(planet) },
        { orbit: "label", p: [o[0], o[1] + planet.sphereRadius + PLANET_LABEL_GAP, o[2]], pad: 0 },
      );
    }
  }

  if (atRest) {
    for (const { tip, dir, headLength } of velocitiesShown(view) ? velocityArrows(view.skyFrame) : []) {
      const radius = headLength * ARROWHEAD_RADIUS;
      // The head's point, and its base's rim all round.
      points.push({ orbit: "arrow", p: tip, pad: 0 });
      const base = tip.map((t, i) => t - dir[i] * headLength) as Vec3;
      const across = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const u = normalize(cross(dir, across as Vec3));
      const v = cross(dir, u);
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * 2 * Math.PI;
        points.push({ orbit: "arrow", p: base.map((b, i) => b + radius * (Math.cos(a) * u[i] + Math.sin(a) * v[i])) as Vec3, pad: 0 });
      }
      points.push({ orbit: "label", p: tip.map((t, i) => t + dir[i] * VELOCITY_LABEL_REACH) as Vec3, pad: 0 });
    }
    const radius = eclipticDiscRadius(view);
    for (let i = 0; i < 360; i++) {
      const o = orbitOffset(plane, radius, i / 360, 1);
      points.push({ orbit: "disc", p: [frame.xStart + o[0], o[1], o[2]], pad: 0 });
    }
  } else {
    const c = orbits.earth.centre;
    for (let t = 0; t <= 40; t++) {
      const x = sunX(frame, (t / 40) * view.spanYears);
      for (let i = 0; i < 360; i++) {
        const o = orbitOffset(plane, RADIUS_UNITS, i / 360, 1);
        points.push({ orbit: "ring", p: [x + c[0] + o[0], c[1] + o[1], c[2] + o[2]], pad: EARTH_RING_HALF_WIDTH });
      }
    }
  }
  return points;
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = (v: Vec3): Vec3 => {
  const len = Math.hypot(...v);
  return [v[0] / len, v[1] / len, v[2] / len];
};
