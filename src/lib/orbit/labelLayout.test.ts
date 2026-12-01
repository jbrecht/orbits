import { describe, expect, it } from "vitest";
import {
  apexLabelCentre,
  beyondTip,
  fadeOverlappingLabels,
  type LabelBox,
  type ScreenRect,
} from "./labelLayout";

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
    const low = box(100, 100, 0.5);
    const high = { ...box(110, 105, 0.9), priority: 1 };
    const boxes = [low, high];
    fadeOverlappingLabels(boxes);
    expect(high.faded).toBe(false);
    expect(low.faded).toBe(true);
    expect(boxes).toEqual([high, low]);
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

describe("fadeOverlappingLabels with discs", () => {
  const glow = { x: 100, y: 100, r: 10, priority: 1 };

  it("fades a body's label over a disc that outranks it", () => {
    const planet = box(100, 85, 0.5);
    fadeOverlappingLabels([planet], 2, [glow]);
    expect(planet.faded).toBe(true);
  });

  it("tests the disc as a circle, not its bounding box", () => {
    // The label's corner sits in the disc's bounding box's corner, clear of the circle.
    const planet = { ...box(100 + 9 + 30, 100 - 9 - 10, 0.5) };
    fadeOverlappingLabels([planet], 2, [glow]);
    expect(planet.faded).toBe(false);
  });

  it("leaves labels that rank as high as the disc, and the arrows' labels, alone", () => {
    const sun = { ...box(100, 100, 0.5), priority: 1 };
    const earth = { ...box(300, 100, 0.5), priority: 2 };
    const arrow = { ...box(500, 100, 0.5), priority: -1 };
    fadeOverlappingLabels([sun, earth, arrow], 2, [glow, { ...glow, x: 300 }, { ...glow, x: 500 }]);
    expect([sun.faded, earth.faded, arrow.faded]).toEqual([false, false, false]);
  });

  it("ignores a disc that isn't on screen", () => {
    const planet = box(100, 100, 0.5);
    fadeOverlappingLabels([planet], 2, [{ ...glow, r: 0 }]);
    expect(planet.faded).toBe(false);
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
    expect(apexLabelCentre({ x: 400, y: 200 }, { x: 380, y: 200 }, 160, 20, AREA, 5, {}, 8)).toEqual({ x: 488, y: 200 });
  });

  it("puts the label above an arrowhead too near the edge it points at, its right edge at the tip, clear of the head", () => {
    // Past the tip it would need x up to 948; clamped, it would sit over the arrow (x 628–788, at y 200).
    const at = apexLabelCentre({ x: 760, y: 200 }, { x: 720, y: 200 }, 160, 20, AREA, 5, {}, 8);
    expect(at).toEqual({ x: 680, y: 177 });
    expect(at.y + 10).toBeLessThanOrEqual(200 - 5);
  });

  it("goes on the upper side of an arrow that slopes down to the bottom edge", () => {
    // Past the tip would run off the bottom; above the arrow there's room.
    const at = apexLabelCentre({ x: 600, y: 470 }, { x: 570, y: 440 }, 160, 20, AREA, 5, {}, 8);
    expect(at.x).toBeCloseTo(609.2, 0);
    expect(at.y).toBeCloseTo(370.8, 0);
  });

  it("goes below an arrowhead too near the top for the upper side, still clear of the head", () => {
    const at = apexLabelCentre({ x: 760, y: 20 }, { x: 720, y: 20 }, 160, 20, AREA, 5, {}, 8);
    expect(at).toEqual({ x: 680, y: 43 });
    expect(at.y - 10).toBeGreaterThanOrEqual(20 + 5);
  });

  it("goes on the lower side when the upper one runs off the right edge", () => {
    // An arrow pointing nearly straight down at the bottom-right corner: its upper side is to the right.
    const at = apexLabelCentre({ x: 780, y: 480 }, { x: 779, y: 440 }, 160, 20, AREA, 5, {}, 8);
    expect(at.x).toBeCloseTo(686.5, 0);
    expect(at.x + 80).toBeLessThan(780 - 5);
  });

  it("stays on the upper side when it runs off less far than the lower one would", () => {
    // An arrow pointing down-left from the lower right: the upper side overflows the right edge a little, the lower a lot.
    const at = apexLabelCentre({ x: 698, y: 446 }, { x: 796, y: 377 }, 160, 20, AREA, 5, {}, 8);
    expect(at.y).toBeCloseTo(350.1, 0);
  });

  it("keeps the label inside the area", () => {
    const at = apexLabelCentre({ x: 785, y: 14 }, { x: 760, y: 14 }, 160, 20, AREA, 5, {}, 8);
    expect(at.x + 80).toBeLessThanOrEqual(AREA.right);
    expect(at.y - 10).toBeGreaterThanOrEqual(AREA.top);
  });

  describe("with panels over the view", () => {
    // An 800×500 view with desktop's Help button (36 px, 20 px in from the top right) and info panel
    // (top left), each grown by the label's 12 px clearance.
    const HELP: ScreenRect = { left: 732, top: 8, right: 792, bottom: 68 };
    const INFO: ScreenRect = { left: 8, top: 8, right: 416, bottom: 142 };
    const obstacles = [INFO, HELP];
    const overlapsRect = (at: { x: number; y: number }, w: number, h: number, r: ScreenRect) =>
      at.x + w / 2 > r.left && at.x - w / 2 < r.right && at.y + h / 2 > r.top && at.y - h / 2 < r.bottom;

    it("moves a label pinned in the top-right corner below the Help button, beside the arrowhead", () => {
      const tip = { x: 770, y: 30 };
      const at = apexLabelCentre(tip, { x: 730, y: 30 }, 160, 22, AREA, 5, {
        obstacles,
        arrowhead: { left: 755, top: 25, right: 775, bottom: 35 },
      });
      expect(at).toEqual({ x: 690, y: 79 });
      expect(overlapsRect(at, 160, 22, HELP)).toBe(false);
    });

    it("moves a label past a tip under the info panel to just below the panel", () => {
      const at = apexLabelCentre({ x: 300, y: 100 }, { x: 260, y: 100 }, 160, 22, AREA, 5, {
        obstacles,
        arrowhead: { left: 290, top: 95, right: 300, bottom: 105 },
      });
      expect(at).toEqual({ x: 388, y: 153 });
    });

    it("follows the tip out from under a panel, nudged just below it", () => {
      // Past the tip, at (488, 200), would be 5 px under the panel.
      const panel = { left: 230, top: 100, right: 600, bottom: 195 };
      const arrowhead = { left: 390, top: 195, right: 400, bottom: 205 };
      expect(apexLabelCentre({ x: 400, y: 200 }, { x: 360, y: 200 }, 160, 20, AREA, 5, { obstacles: [panel], arrowhead }, 8)).toEqual({
        x: 488,
        y: 205,
      });
    });

    it("goes on the lower side of the arrowhead when only that one is clear of a panel", () => {
      // Past the tip runs off the right edge, and the upper side is under the panel.
      const panel = { left: 500, top: 100, right: 788, bottom: 195 };
      expect(apexLabelCentre({ x: 760, y: 200 }, { x: 720, y: 200 }, 160, 20, AREA, 5, { obstacles: [panel] }, 8)).toEqual({
        x: 680,
        y: 223,
      });
    });

    it("goes below a panel rather than beside it when the two are as near", () => {
      // An arrow pointing at the camera puts the label above its tip, at (400, 182), under the panel's corner:
      // 30 px down or 30 px left would clear it.
      const panel = { left: 450, top: 150, right: 600, bottom: 202 };
      expect(apexLabelCentre({ x: 400, y: 200 }, { x: 400.1, y: 200 }, 160, 20, AREA, 5, { obstacles: [panel] }, 8)).toEqual({
        x: 400,
        y: 212,
      });
    });

    it("doesn't move off a panel onto the arrowhead", () => {
      // Past the tip runs off the area's right edge, and both places beside the arrow are under the panel. Just
      // left of it, 20 px from the upper one, would come within 8 px of the arrowhead, so it goes above instead.
      const area = { ...AREA, right: 560 };
      const panel = { left: 380, top: 150, right: 600, bottom: 250 };
      const arrowhead = { left: 382, top: 192, right: 408, bottom: 208 };
      const at = apexLabelCentre({ x: 400, y: 200 }, { x: 360, y: 200 }, 160, 20, area, 5, { obstacles: [panel], arrowhead }, 8);
      expect(at).toEqual({ x: 320, y: 140 });
      expect(apexLabelCentre({ x: 400, y: 200 }, { x: 360, y: 200 }, 160, 20, area, 5, { obstacles: [panel] }, 8)).toEqual({
        x: 300,
        y: 177,
      });
    });

    it("keeps the label inside the view and off both panels wherever the arrow is", () => {
      for (let x = 0; x <= 800; x += 20) {
        for (let y = 0; y <= 500; y += 20) {
          for (let a = 0; a < 360; a += 30) {
            const dx = Math.cos((a * Math.PI) / 180);
            const dy = Math.sin((a * Math.PI) / 180);
            const tip = { x, y };
            const at = apexLabelCentre(tip, { x: x - 40 * dx, y: y - 40 * dy }, 180, 22, AREA, 5, {
              obstacles,
              // The tip, and the rim of a base 10 px back and 5 px either side of the axis.
              arrowhead: {
                left: Math.min(x, x - 10 * dx - 5 * Math.abs(dy)),
                top: Math.min(y, y - 10 * dy - 5 * Math.abs(dx)),
                right: Math.max(x, x - 10 * dx + 5 * Math.abs(dy)),
                bottom: Math.max(y, y - 10 * dy + 5 * Math.abs(dx)),
              },
            });
            const where = `tip (${x}, ${y}) at ${a}°: label at (${at.x}, ${at.y})`;
            expect(at.x - 90, where).toBeGreaterThanOrEqual(AREA.left);
            expect(at.x + 90, where).toBeLessThanOrEqual(AREA.right);
            expect(at.y - 11, where).toBeGreaterThanOrEqual(AREA.top);
            expect(at.y + 11, where).toBeLessThanOrEqual(AREA.bottom);
            expect(overlapsRect(at, 180, 22, HELP), where).toBe(false);
            expect(overlapsRect(at, 180, 22, INFO), where).toBe(false);
          }
        }
      }
    });
  });
});
