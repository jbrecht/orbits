import { describe, expect, it } from "vitest";
import { PITCH_RANGE } from "./constants";
import { viewAtSpeed, viewOffered } from "./view";

const MOVING = PITCH_RANGE.step;

describe("viewOffered", () => {
  it.each(["angled", "alongPath", "side"] as const)("offers %s only while the Sun moves", (view) => {
    expect(viewOffered(view, MOVING)).toBe(true);
    expect(viewOffered(view, 0)).toBe(false);
  });

  it("offers Face-on only with the Sun at rest", () => {
    expect(viewOffered("faceOn", 0)).toBe(true);
    expect(viewOffered("faceOn", MOVING)).toBe(false);
  });
});

describe("viewAtSpeed", () => {
  it.each(["angled", "alongPath", "side"] as const)("keeps %s while the Sun moves and gives Face-on at rest", (view) => {
    expect(viewAtSpeed(view, MOVING)).toBe(view);
    expect(viewAtSpeed(view, 0)).toBe("faceOn");
  });

  it("keeps Face-on at rest and gives Angled once the Sun moves", () => {
    expect(viewAtSpeed("faceOn", 0)).toBe("faceOn");
    expect(viewAtSpeed("faceOn", MOVING)).toBe("angled");
  });

  it("keeps no view at either", () => {
    expect(viewAtSpeed(null, 0)).toBeNull();
    expect(viewAtSpeed(null, MOVING)).toBeNull();
  });
});
