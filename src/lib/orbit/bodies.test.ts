import { describe, expect, it } from "vitest";
import { SUN_MIN_RADIUS_PX, sunScale } from "./bodies";

describe("sunScale", () => {
  it("draws the Sun at least its minimum radius on screen", () => {
    for (const px of [0.3, 1, 2.5, 4.9]) expect(px * sunScale(px)).toBeCloseTo(SUN_MIN_RADIUS_PX, 9);
  });

  it("leaves the Sun its own size once it's that big, and when it's behind the camera", () => {
    for (const px of [SUN_MIN_RADIUS_PX, 8, 200, 0, -3]) expect(sunScale(px)).toBe(1);
  });
});
