import { describe, expect, it } from "vitest";
import { circle, rectangle, strokeWidth } from "../../../scripts/glyph-geometry.mjs";

describe("strokeWidth", () => {
  it.each([51, 98, 99])("measures a bar %i units thick, either way round", (t) => {
    expect(Math.abs(strokeWidth(rectangle(0, 0, 500, t)) - t)).toBeLessThanOrEqual(1);
    expect(Math.abs(strokeWidth(rectangle(0, 0, t, 500)) - t)).toBeLessThanOrEqual(1);
  });

  it("measures a diagonal bar across its width, not along the cut", () => {
    const h = 50 / Math.SQRT2;
    const bar = [
      { type: "M", x: 0, y: 0 },
      { type: "L", x: -h, y: h },
      { type: "L", x: 400 - h, y: 400 + h },
      { type: "L", x: 400, y: 400 },
      { type: "Z" },
    ];
    expect(Math.abs(strokeWidth(bar) - 50)).toBeLessThanOrEqual(1);
  });

  it("measures a ring with a dot by its ring", () => {
    const sun = [...circle(400, 400, 380, true), ...circle(400, 400, 325, false), ...circle(400, 400, 76, true)];
    expect(Math.abs(strokeWidth(sun) - 55)).toBeLessThanOrEqual(1);
  });

  it("counts overlapping contours once", () => {
    const plus = [...rectangle(0, 200, 500, 300), ...rectangle(200, 0, 300, 500)];
    expect(Math.abs(strokeWidth(plus) - 100)).toBeLessThanOrEqual(1);
  });
});
