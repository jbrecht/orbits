import { describe, expect, it } from "vitest";
import { SUN_MIN_RADIUS_PX, SUN_SPHERE_RADIUS, sunScale } from "./bodies";
import { auToUnits } from "./constants";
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
