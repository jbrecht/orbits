import { describe, expect, it } from "vitest";
import {
  dotColor,
  drawnAsDot,
  EARTH_SPHERE_RADIUS,
  EARTH_TRUE_RADIUS,
  PLANETS,
  SUN_MIN_RADIUS_PX,
  SUN_SPHERE_RADIUS,
  SUN_TRUE_RADIUS,
  sunScale,
  TRUE_SIZE_DOT_RADIUS_PX,
  TRUE_SIZE_LABEL_GAP_PX,
  trueRadius,
  trueSizeLabelOffset,
} from "./bodies";
import { auToUnits, WORLD_UNITS_PER_AU } from "./constants";
import { ELEMENTS } from "./ephemeris";

describe("sunScale", () => {
  it("draws the Sun at least its minimum radius on screen", () => {
    for (const px of [0.3, 1, 2.5, 4.9]) expect(px * sunScale(px)).toBeCloseTo(SUN_MIN_RADIUS_PX, 9);
  });

  it("leaves the Sun its own size once it's that big, and when it's behind the camera", () => {
    for (const px of [SUN_MIN_RADIUS_PX, 8, 200, 0, -3]) expect(sunScale(px)).toBe(1);
  });
});

describe("the Sun's sphere against Mercury's orbit", () => {
  const [a, e] = ELEMENTS.mercury.at2000;
  const perihelion = auToUnits(a * (1 - e));
  const aphelion = auToUnits(a * (1 + e));

  it("lies well inside Mercury's perihelion", () => {
    expect(SUN_SPHERE_RADIUS).toBeLessThan(perihelion / 2);
  });

  // From the Sun's centre, Mercury's aphelion is 1.52 times its perihelion. Measured from the
  // sphere's edge, as the eye does, a larger Sun makes the orbit look more eccentric than it is.
  it("leaves the gap from its edge to Mercury under twice as wide at aphelion as at perihelion", () => {
    expect(aphelion / perihelion).toBeCloseTo(1.52, 2);
    expect((aphelion - SUN_SPHERE_RADIUS) / (perihelion - SUN_SPHERE_RADIUS)).toBeLessThan(2);
  });
});

describe("true sizes", () => {
  const KM_PER_UNIT = 149597870.7 / WORLD_UNITS_PER_AU;
  const radius = (id: string) => trueRadius(PLANETS.find((p) => p.id === id)!);

  it("are each body's real radius at the orbits' scale", () => {
    expect(SUN_TRUE_RADIUS * KM_PER_UNIT).toBeCloseTo(695700, 6);
    expect(EARTH_TRUE_RADIUS * KM_PER_UNIT).toBeCloseTo(6371, 6);
    const km = { mercury: 2439.7, venus: 6051.8, mars: 3389.5, jupiter: 69911, saturn: 58232, uranus: 25362, neptune: 24622 };
    expect(Object.keys(km)).toEqual(PLANETS.map((p) => p.id));
    for (const [id, r] of Object.entries(km)) expect(radius(id) * KM_PER_UNIT).toBeCloseTo(r, 6);
  });

  it("put the Sun at about 0.014 units, a 215th of Earth's distance, and Earth at a 109th of the Sun", () => {
    expect(SUN_TRUE_RADIUS).toBeCloseTo(0.01395, 5);
    expect(auToUnits(1) / SUN_TRUE_RADIUS).toBeCloseTo(215, 0);
    expect(SUN_TRUE_RADIUS / EARTH_TRUE_RADIUS).toBeCloseTo(109.2, 1);
  });

  it("are far smaller than the spheres drawn without the mode", () => {
    expect(SUN_SPHERE_RADIUS / SUN_TRUE_RADIUS).toBeGreaterThan(25);
    expect(EARTH_SPHERE_RADIUS / EARTH_TRUE_RADIUS).toBeGreaterThan(1500);
    for (const p of PLANETS) expect(p.sphereRadius / trueRadius(p), p.id).toBeGreaterThan(300);
  });

  it("draw a body as a dot only where it would be under the dot's radius on screen, or behind the camera", () => {
    for (const px of [0, 0.01, 0.99]) expect(drawnAsDot(px)).toBe(true);
    for (const px of [TRUE_SIZE_DOT_RADIUS_PX, 1.5, 40]) expect(drawnAsDot(px)).toBe(false);
  });

  it("keep a label's edge the same gap from its body's edge, whatever the label's height and the body's size", () => {
    for (const height of [26, 34]) {
      // A dot is its own radius, however small the body.
      for (const px of [0, 0.05, 1]) expect(trueSizeLabelOffset(px, height) - height / 2 - TRUE_SIZE_DOT_RADIUS_PX).toBe(TRUE_SIZE_LABEL_GAP_PX);
      for (const px of [2.5, 30]) expect(trueSizeLabelOffset(px, height) - height / 2 - px).toBe(TRUE_SIZE_LABEL_GAP_PX);
    }
  });

  it("colour a dot halfway from its body's colour to white", () => {
    expect(dotColor(0x000000)).toBe(0x808080);
    expect(dotColor(0xffffff)).toBe(0xffffff);
    expect(dotColor(0x6366f1)).toBe(0xb1b3f8);
  });
});
