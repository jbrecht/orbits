import { describe, expect, it } from "vitest";
import { apexLabelCentre, beyondTip, fadeOverlappingLabels, type LabelBox } from "./labelLayout";

const box = (x: number, y: number, depth: number, shown = true): LabelBox => ({
  x,
  y,
  width: 60,
  height: 20,
  depth,
  shown,
  faded: false,
});

describe("fadeOverlappingLabels", () => {
  it("fades the farther of two overlapping labels and sorts nearest first", () => {
    const far = box(100, 100, 0.9);
    const near = box(110, 105, 0.5);
    const boxes = [far, near];
    fadeOverlappingLabels(boxes);
    expect(near.faded).toBe(false);
    expect(far.faded).toBe(true);
    expect(boxes).toEqual([near, far]);
  });

  it("lets a higher priority win over a nearer label", () => {
    const sun = box(100, 100, 0.5);
    const earth = { ...box(110, 105, 0.9), priority: 1 };
    const boxes = [sun, earth];
    fadeOverlappingLabels(boxes);
    expect(earth.faded).toBe(false);
    expect(sun.faded).toBe(true);
    expect(boxes).toEqual([earth, sun]);
  });

  it("leaves labels that don't overlap alone", () => {
    const a = box(100, 100, 0.5);
    const b = box(200, 100, 0.9);
    fadeOverlappingLabels([a, b]);
    expect(a.faded || b.faded).toBe(false);
  });

  it("ignores hidden labels", () => {
    const hidden = box(100, 100, 0.1, false);
    const shown = box(100, 100, 0.9);
    fadeOverlappingLabels([hidden, shown]);
    expect(shown.faded).toBe(false);
  });

  it("only lets unfaded labels fade others", () => {
    // b overlaps a and is faded; c overlaps only b, so it stays readable.
    const a = box(100, 100, 0.1);
    const b = box(150, 100, 0.5);
    const c = box(200, 100, 0.9);
    fadeOverlappingLabels([c, b, a]);
    expect([a.faded, b.faded, c.faded]).toEqual([false, true, false]);
  });
});

describe("beyondTip", () => {
  it("puts the label past the tip of an arrow pointing right, clear of it", () => {
    expect(beyondTip({ x: 100, y: 50 }, { x: 80, y: 50 }, 60, 20, 8)).toEqual({ x: 138, y: 50 });
  });

  it("uses the label's height for an arrow pointing up the screen", () => {
    expect(beyondTip({ x: 100, y: 50 }, { x: 100, y: 70 }, 60, 20, 8)).toEqual({ x: 100, y: 32 });
  });

  it("puts the label above an arrow pointing at the camera", () => {
    expect(beyondTip({ x: 100, y: 50 }, { x: 100.1, y: 50 }, 60, 20, 8)).toEqual({ x: 100, y: 32 });
  });
});

describe("apexLabelCentre", () => {
  const AREA = { left: 12, top: 12, right: 788, bottom: 488 };

  it("puts the label past the tip when it fits there", () => {
    expect(apexLabelCentre({ x: 400, y: 200 }, { x: 380, y: 200 }, 160, 20, AREA, 5, 8)).toEqual({ x: 488, y: 200 });
  });

  it("puts the label above an arrowhead too near the edge it points at, its right edge at the tip, clear of the head", () => {
    // Past the tip it would need x up to 948; clamped, it would sit over the arrow (x 628–788, at y 200).
    const at = apexLabelCentre({ x: 760, y: 200 }, { x: 720, y: 200 }, 160, 20, AREA, 5, 8);
    expect(at).toEqual({ x: 680, y: 177 });
    expect(at.y + 10).toBeLessThanOrEqual(200 - 5);
  });

  it("goes on the upper side of an arrow that slopes down to the bottom edge", () => {
    // Past the tip would run off the bottom; above the arrow there's room.
    const at = apexLabelCentre({ x: 600, y: 470 }, { x: 570, y: 440 }, 160, 20, AREA, 5, 8);
    expect(at.x).toBeCloseTo(609.2, 0);
    expect(at.y).toBeCloseTo(370.8, 0);
  });

  it("goes below an arrowhead too near the top for the upper side, still clear of the head", () => {
    const at = apexLabelCentre({ x: 760, y: 20 }, { x: 720, y: 20 }, 160, 20, AREA, 5, 8);
    expect(at).toEqual({ x: 680, y: 43 });
    expect(at.y - 10).toBeGreaterThanOrEqual(20 + 5);
  });

  it("goes on the lower side when the upper one runs off the right edge", () => {
    // An arrow pointing nearly straight down at the bottom-right corner: its upper side is to the right.
    const at = apexLabelCentre({ x: 780, y: 480 }, { x: 779, y: 440 }, 160, 20, AREA, 5, 8);
    expect(at.x).toBeCloseTo(686.5, 0);
    expect(at.x + 80).toBeLessThan(780 - 5);
  });

  it("stays on the upper side when it runs off less far than the lower one would", () => {
    // An arrow pointing down-left from the lower right: the upper side overflows the right edge a little, the lower a lot.
    const at = apexLabelCentre({ x: 698, y: 446 }, { x: 796, y: 377 }, 160, 20, AREA, 5, 8);
    expect(at.y).toBeCloseTo(350.1, 0);
  });

  it("keeps the label inside the area", () => {
    const at = apexLabelCentre({ x: 785, y: 14 }, { x: 760, y: 14 }, 160, 20, AREA, 5, 8);
    expect(at.x + 80).toBeLessThanOrEqual(AREA.right);
    expect(at.y - 10).toBeGreaterThanOrEqual(AREA.top);
  });
});
