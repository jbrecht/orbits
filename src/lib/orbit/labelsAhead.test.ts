import { describe, expect, it } from "vitest";
import { EARTH_LABEL_LIFT, EARTH_SPHERE_RADIUS, MOON_LABEL_LIFT, PLANETS, PLANET_LABEL_GAP, type BodyId } from "./bodies";
import { orbitsAt } from "./ephemeris";
import type { LabelBox } from "./labelLayout";
import { LOOK_AHEAD_STEP_SECONDS, LabelsAhead, type AheadScene, type Projector } from "./labelsAhead";
import { bodyOffset, playbackRate, sceneOrbits } from "./physics";
import { orbitalPlane } from "./sky";
import { LOOK_AHEAD_SECONDS, VELOCITY_CLEARANCE_PX } from "./velocityLabels";
import { INITIAL_VIEW, type ViewState } from "./view";

// Looking straight down the scene's z axis from far off: `px` pixels a unit, the Sun at (500, 400).
const PX = 100;
const flat = (px: number): Projector => ({
  point(x, y, z, out) {
    out.x = 500 + x * px;
    out.y = 400 - y * px;
    out.z = 0.5;
  },
  disc(x, y, z, radius, out) {
    out.x = 500 + x * px;
    out.y = 400 - y * px;
    out.r = radius * px;
  },
});
const projector = flat(PX);
const SIZE = { width: 90, height: 26 };
const view: ViewState = { ...INITIAL_VIEW, pitchAU: 0, preset: "heliocentric", showInnerPlanets: true, showVelocities: true };
const orbits = sceneOrbits(orbitalPlane(view.skyFrame), orbitsAt(view.epoch));
const label = (priority: number, at: { x: number; y: number } = { x: 0, y: 0 }): LabelBox => ({ ...at, ...SIZE, depth: 0.5, priority, shown: true, faded: false });

function scene(extra: Partial<AheadScene> = {}): AheadScene {
  const labels: Partial<Record<BodyId, LabelBox>> = { sun: label(1, { x: 500, y: 465 }), earth: label(2), mercury: label(0), venus: label(0), mars: label(0) };
  return {
    view,
    orbits,
    phase: 0.3,
    sunX: 0,
    labelOf: (id) => labels[id],
    sunDisc: { x: 500, y: 400, r: 40, priority: 1 },
    earthPriority: 2,
    projector,
    ...extra,
  };
}

const EARTH = 1;
const MERCURY = 3;
const mercury = PLANETS[0];
const isNothing = (r: { left: number; right: number }) => r.left > r.right;

describe("LabelsAhead", () => {
  it("covers LOOK_AHEAD_SECONDS of playback, at playback's rate", () => {
    const ahead = new LabelsAhead().fill(scene());
    expect(ahead.length * LOOK_AHEAD_STEP_SECONDS).toBeCloseTo(LOOK_AHEAD_SECONDS);
    // Earth's label at the end of the last stretch, where frame() will place it then.
    const years = 0.3 + LOOK_AHEAD_SECONDS * playbackRate(view);
    const [x, y] = bodyOffset(orbits, "earth", years);
    const last = ahead.at(-1)!.obstacles[EARTH];
    const cx = 500 + x * PX;
    const cy = 400 - (y + EARTH_LABEL_LIFT) * PX;
    expect(last.left).toBeLessThanOrEqual(cx - SIZE.width / 2 - VELOCITY_CLEARANCE_PX + 1e-9);
    expect(last.right).toBeGreaterThanOrEqual(cx + SIZE.width / 2 + VELOCITY_CLEARANCE_PX - 1e-9);
    expect(last.top).toBeLessThanOrEqual(cy - SIZE.height / 2 - VELOCITY_CLEARANCE_PX + 1e-9);
    expect(last.bottom).toBeGreaterThanOrEqual(cy + SIZE.height / 2 + VELOCITY_CLEARANCE_PX - 1e-9);
  });

  // At 1× the fit's scale, and at 4× zoomed in, where Mercury's label turns up to 36° a step and its path bows well out.
  it.each([
    ["1×", view, PX],
    ["4×, zoomed in", { ...view, playbackSpeed: 4 }, PX * 5],
  ] as const)("holds, in each stretch, everywhere a label and Earth's sphere are from its start to its end, and little more, at %s", (_, v, px) => {
    const s = scene({ view: v, projector: flat(px) });
    const ahead = new LabelsAhead().fill(s);
    const rate = playbackRate(v);
    for (let k = 0; k < ahead.length; k++) {
      const box = ahead[k].obstacles[MERCURY];
      const disc = ahead[k].discs[0];
      let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
      for (const part of [0, 0.25, 0.5, 0.75, 1]) {
        const years = s.phase + (k + part) * LOOK_AHEAD_STEP_SECONDS * rate;
        const [mx, my] = bodyOffset(orbits, mercury, years);
        const cx = 500 + mx * px;
        const cy = 400 - (my + mercury.sphereRadius + PLANET_LABEL_GAP) * px;
        left = Math.min(left, cx - SIZE.width / 2 - VELOCITY_CLEARANCE_PX);
        right = Math.max(right, cx + SIZE.width / 2 + VELOCITY_CLEARANCE_PX);
        top = Math.min(top, cy - SIZE.height / 2 - VELOCITY_CLEARANCE_PX);
        bottom = Math.max(bottom, cy + SIZE.height / 2 + VELOCITY_CLEARANCE_PX);
        const [ex, ey] = bodyOffset(orbits, "earth", years);
        expect(Math.hypot(500 + ex * px - disc.x, 400 - ey * px - disc.y) + EARTH_SPHERE_RADIUS * px).toBeLessThanOrEqual(disc.r + 1e-6);
      }
      // It holds every place the label is,
      expect(box.left).toBeLessThanOrEqual(left + 1e-6);
      expect(box.right).toBeGreaterThanOrEqual(right - 1e-6);
      expect(box.top).toBeLessThanOrEqual(top + 1e-6);
      expect(box.bottom).toBeGreaterThanOrEqual(bottom - 1e-6);
      // and no more than three tenths again of how far it goes in the stretch: the allowance for a path turning 36°.
      const slack = 0.3 * Math.hypot(right - left - SIZE.width, bottom - top - SIZE.height) + 2 * VELOCITY_CLEARANCE_PX + 1;
      expect(box.right - box.left).toBeLessThanOrEqual(right - left + slack);
      expect(box.bottom - box.top).toBeLessThanOrEqual(bottom - top + slack);
    }
  });

  it("leaves a label that will be faded out of what covers an arrowhead, but not out of what blocks a spot", () => {
    // A Sun so large on screen that Mercury's label is always over it, and so faded.
    const ahead = new LabelsAhead().fill(scene({ sunDisc: { x: 500, y: 400, r: 300, priority: 1 } }));
    for (const stretch of ahead) {
      expect(isNothing(stretch.covering[MERCURY])).toBe(true);
      expect(isNothing(stretch.obstacles[MERCURY])).toBe(false);
      // Earth's label outranks the Sun, so it isn't faded.
      expect(isNothing(stretch.covering[EARTH])).toBe(false);
    }
    // With the Sun its real size, Mercury's label comes out from over it within the two seconds.
    const real = new LabelsAhead().fill(scene());
    expect(real.some((stretch) => !isNothing(stretch.covering[MERCURY]))).toBe(true);
  });

  it("places the Moon's label above the Moon, round Earth", () => {
    const labelled = scene();
    const s: AheadScene = { ...labelled, view: { ...view, showMoon: true }, labelOf: (id) => (id === "moon" ? label(0) : labelled.labelOf(id)) };
    const box = new LabelsAhead().fill(s)[0].obstacles[2];
    const centre = (years: number) => {
      const [ex, ey] = bodyOffset(orbits, "earth", years);
      const [mx, my] = bodyOffset(orbits, "moon", years);
      return { x: 500 + (ex + mx) * PX, y: 400 - (ey + my + MOON_LABEL_LIFT) * PX };
    };
    const from = centre(s.phase);
    const to = centre(s.phase + LOOK_AHEAD_STEP_SECONDS * playbackRate(s.view));
    // The box round both, with the clearance, and at most 5 px more for the path's bow: the lift is 36 px here.
    const want = {
      left: Math.min(from.x, to.x) - SIZE.width / 2 - VELOCITY_CLEARANCE_PX,
      right: Math.max(from.x, to.x) + SIZE.width / 2 + VELOCITY_CLEARANCE_PX,
      top: Math.min(from.y, to.y) - SIZE.height / 2 - VELOCITY_CLEARANCE_PX,
      bottom: Math.max(from.y, to.y) + SIZE.height / 2 + VELOCITY_CLEARANCE_PX,
    };
    for (const [got, edge, outward] of [
      [box.left, want.left, -1],
      [box.right, want.right, 1],
      [box.top, want.top, -1],
      [box.bottom, want.bottom, 1],
    ]) {
      expect((got - edge) * outward).toBeGreaterThanOrEqual(-1e-6);
      expect((got - edge) * outward).toBeLessThan(5);
    }
  });

  it("counts a label as covering through a stretch it's unfaded at either end of", () => {
    // Mercury's label comes out from over the Sun, which alone fades it here: within 2 px of its disc, as fadeOverlappingLabels has it.
    const s = scene();
    const fadedAt = (k: number) => {
      const [mx, my] = bodyOffset(orbits, mercury, s.phase + k * LOOK_AHEAD_STEP_SECONDS * playbackRate(view));
      const dx = Math.max(Math.abs(mx * PX) - SIZE.width / 2, 0);
      const dy = Math.max(Math.abs((my + mercury.sphereRadius + PLANET_LABEL_GAP) * PX) - SIZE.height / 2, 0);
      return Math.hypot(dx, dy) < s.sunDisc.r + 2;
    };
    const covers = new LabelsAhead().fill(s).map((stretch) => !isNothing(stretch.covering[MERCURY]));
    let out = 0;
    while (fadedAt(out)) out++;
    expect(out).toBeGreaterThan(1);
    // Faded at both ends of the stretch before, and unfaded only at the far end of this one.
    expect(covers[out - 2]).toBe(false);
    expect(covers[out - 1]).toBe(true);
  });

  it("leaves out a body that isn't shown, though it has a label, or that has none", () => {
    const labelled = scene();
    const withMoon: AheadScene = { ...labelled, labelOf: (id) => (id === "moon" ? label(0) : labelled.labelOf(id)) };
    const MOON = 2;
    const lookAhead = new LabelsAhead();
    expect(lookAhead.fill({ ...withMoon, view: { ...view, showMoon: true } }).every((stretch) => !isNothing(stretch.obstacles[MOON]))).toBe(true);
    expect(lookAhead.fill(withMoon).every((stretch) => isNothing(stretch.obstacles[MOON]) && isNothing(stretch.covering[MOON]))).toBe(true);
    // The same buffers, filled again with the inner planets turned off.
    expect(lookAhead.fill(scene()).every((stretch) => !isNothing(stretch.obstacles[MERCURY]))).toBe(true);
    const ahead = lookAhead.fill(scene({ view: { ...view, showInnerPlanets: false } }));
    expect(ahead.every((stretch) => isNothing(stretch.obstacles[MERCURY]) && isNothing(stretch.covering[MERCURY]))).toBe(true);
    // And again with labels that have gone.
    expect(lookAhead.fill(scene()).every((stretch) => !isNothing(stretch.obstacles[MERCURY]))).toBe(true);
    expect(lookAhead.fill(scene({ labelOf: () => undefined })).every((stretch) => stretch.obstacles.every(isNothing))).toBe(true);
    const unlabelled = new LabelsAhead().fill(scene({ labelOf: () => undefined }));
    expect(unlabelled.every((stretch) => stretch.obstacles.every(isNothing))).toBe(true);
  });

  it("keeps the Sun's label where it is", () => {
    const ahead = new LabelsAhead().fill(scene());
    for (const stretch of ahead) {
      expect(stretch.obstacles[0]).toEqual({ left: 455 - VELOCITY_CLEARANCE_PX, top: 452 - VELOCITY_CLEARANCE_PX, right: 545 + VELOCITY_CLEARANCE_PX, bottom: 478 + VELOCITY_CLEARANCE_PX });
    }
  });
});
