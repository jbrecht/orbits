import * as THREE from "three";
import type { InterleavedBufferAttribute } from "three";
import { describe, expect, it } from "vitest";
import { PLANETS } from "../bodies";
import { MOON_VISUAL_RADIUS_UNITS } from "../constants";
import type { Vec3 } from "../cameraFit";
import { orbitsAt } from "../ephemeris";
import { bodyPosition, helixFrame, sceneOrbits, trailEnd } from "../physics";
import { orbitalPlane } from "../sky";
import { INITIAL_VIEW } from "../view";
import { makeCurveLine, ParametricCurve } from "./geometry";
import { cutTrail, newTrailCut, SEGMENT_FLOATS } from "./trails";

const SPAN = 2;
const SEGMENTS = 96;
const orbits = sceneOrbits(orbitalPlane("lsr"), orbitsAt(INITIAL_VIEW.epoch));
const frame = helixFrame(INITIAL_VIEW.pitchAU, SPAN);
const MARS = PLANETS.find((p) => p.id === "mars")!;

/** A path built as `OrbitScene` builds it, and its segments' ends. */
function path(body: "earth" | "moon" | typeof MARS) {
  const curve = new ParametricCurve((t, target) => target.set(...bodyPosition(orbits, frame, body, t * SPAN)));
  const line = makeCurveLine(curve, SEGMENTS, 0xffffff, 1, new THREE.Vector2(800, 600));
  const start = line.geometry.getAttribute("instanceStart") as InterleavedBufferAttribute;
  return { array: start.data.array as Float32Array, segments: start.count, original: Float32Array.from(start.data.array as Float32Array) };
}

const endOf = (array: Float32Array, segment: number): Vec3 => {
  const i = segment * SEGMENT_FLOATS + 3;
  return [array[i], array[i + 1], array[i + 2]];
};

const expectNear = (a: Vec3, b: Vec3) => {
  for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(b[i], 4);
};

describe.each(["earth", "moon", MARS] as const)("the trail of %s", (body) => {
  it("ends at the body, on the segment it's partway along", () => {
    const { array, segments } = path(body);
    expect(segments).toBe(SEGMENTS);
    const trail = newTrailCut();
    const phase = 0.4321;
    const { partial } = trailEnd(phase, SPAN, segments, false);
    const at = bodyPosition(orbits, frame, body, phase);
    cutTrail(array, trail, partial, at);
    expectNear(endOf(array, partial), at);
    expect(trail.from).toBe(partial * SEGMENT_FLOATS + 3);
    expect(trail.to).toBe(trail.from + 3);
  });

  it("puts each segment's own end back once the body has moved on", () => {
    const { array, original, segments } = path(body);
    const trail = newTrailCut();
    for (const phase of [0.4321, 0.4322, 0.9, 1.5]) {
      const { partial } = trailEnd(phase, SPAN, segments, false);
      cutTrail(array, trail, partial, bodyPosition(orbits, frame, body, phase));
    }
    // Only the segment the body is on now is cut; every other end is the curve's own, which is the body's place at that segment's end.
    const { partial } = trailEnd(1.5, SPAN, segments, false);
    for (let s = 0; s < segments; s++) {
      if (s === partial) continue;
      expect(endOf(array, s)).toEqual(endOf(original, s));
      expectNear(endOf(array, s), bodyPosition(orbits, frame, body, ((s + 1) / segments) * SPAN));
    }
    // Every start is untouched.
    for (let s = 0; s < segments; s++) expect(array[s * SEGMENT_FLOATS]).toBe(original[s * SEGMENT_FLOATS]);
  });
});

describe("bodyPosition", () => {
  it("puts the Moon its distance from Earth, wherever Earth is along its path", () => {
    for (const years of [0, 0.3, 1.1, 1.9]) {
      const earth = bodyPosition(orbits, frame, "earth", years);
      const moon = bodyPosition(orbits, frame, "moon", years);
      expect(Math.hypot(moon[0] - earth[0], moon[1] - earth[1], moon[2] - earth[2])).toBeCloseTo(MOON_VISUAL_RADIUS_UNITS, 6);
    }
  });
});

describe("cutTrail", () => {
  it("restores the cut and writes nothing else once no segment is partial", () => {
    const { array, original, segments } = path("earth");
    const trail = newTrailCut();
    const { partial } = trailEnd(0.7, SPAN, segments, false);
    cutTrail(array, trail, partial, bodyPosition(orbits, frame, "earth", 0.7));
    cutTrail(array, trail, -1, [0, 0, 0]);
    expect(Array.from(array)).toEqual(Array.from(original));
    expect(trail).toMatchObject({ cut: -1, from: partial * SEGMENT_FLOATS + 3, to: partial * SEGMENT_FLOATS + 6 });
    cutTrail(array, trail, -1, [0, 0, 0]);
    expect(trail.from).toBe(-1);
  });

  it("reports both the restored end and the new cut when the body moves to another segment", () => {
    const { array, segments } = path("earth");
    const trail = newTrailCut();
    cutTrail(array, trail, 10, bodyPosition(orbits, frame, "earth", 0.21));
    cutTrail(array, trail, 12, bodyPosition(orbits, frame, "earth", 0.26));
    expect(segments).toBeGreaterThan(12);
    expect(trail).toMatchObject({ cut: 12, from: 10 * SEGMENT_FLOATS + 3, to: 12 * SEGMENT_FLOATS + 6 });
  });
});
