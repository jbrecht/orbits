import { describe, expect, it } from "vitest";
import {
  EARTH_LABEL_LIFT,
  EARTH_SPHERE_RADIUS,
  EARTH_TRUE_RADIUS,
  PLANETS,
  PLANET_LABEL_GAP,
  planetReach,
  TRUE_SIZE_DOT_RADIUS_PX,
  TRUE_SIZE_FADE_RADIUS_PX,
  TRUE_SIZE_LABEL_GAP_PX,
  trueRadius,
  type BodyId,
} from "./bodies";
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
    area: { left: 0, top: 0, right: 2000, bottom: 2000 },
    panels: [],
    sunDisc: { x: 500, y: 400, r: 40, priority: 1 },
    earthPriority: 2,
    projector,
    ...extra,
  };
}

/** Looks ahead at the rate playback runs for the scene's view, as `OrbitScene` passes it, or at `rate`. */
const fill = (ahead: LabelsAhead, s: AheadScene, rate = playbackRate(s.view)) => ahead.fill(s, rate);

const EARTH = 1;
const MERCURY = 2;
const JUPITER = 5;
const mercury = PLANETS[0];
const isNothing = (r: { left: number; right: number }) => r.left > r.right;

describe("LabelsAhead", () => {
  it("covers LOOK_AHEAD_SECONDS of playback, at playback's rate", () => {
    const ahead = fill(new LabelsAhead(), scene());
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

  it("looks as far ahead as playback will run at the rate it's given, faster where the orbits are drawn narrow", () => {
    const fast = { ...view, playbackSpeed: 4 };
    // Mercury's orbit about 2 px wide in a view 800 px tall: 4× is held at Mercury's full cap without the scale, and runs free with it.
    const drawn = { unitShare: 1 / 800, viewHeight: 800 };
    expect(playbackRate(fast, drawn)).toBeGreaterThan(playbackRate(fast) * 1.5);
    const earthAt = (rate: number) => {
      const [x, y] = bodyOffset(orbits, "earth", 0.3 + LOOK_AHEAD_SECONDS * rate);
      return { cx: 500 + x * PX, cy: 400 - (y + EARTH_LABEL_LIFT) * PX };
    };
    const last = fill(new LabelsAhead(), scene({ view: fast }), playbackRate(fast, drawn)).at(-1)!.obstacles[EARTH];
    const { cx, cy } = earthAt(playbackRate(fast, drawn));
    expect(last.left).toBeLessThanOrEqual(cx - SIZE.width / 2);
    expect(last.right).toBeGreaterThanOrEqual(cx + SIZE.width / 2);
    expect(last.top).toBeLessThanOrEqual(cy - SIZE.height / 2);
    expect(last.bottom).toBeGreaterThanOrEqual(cy + SIZE.height / 2);
    // Where it would have stopped at the rate without the scale is outside that last stretch.
    const slow = earthAt(playbackRate(fast));
    expect(slow.cx < last.left + SIZE.width / 2 || slow.cx > last.right - SIZE.width / 2 || slow.cy < last.top + SIZE.height / 2 || slow.cy > last.bottom - SIZE.height / 2).toBe(true);
  });

  // At 1× the fit's scale, and at 4× zoomed in, where Mercury's label turns up to 36° a step and its path bows well out.
  it.each([
    ["1×", view, PX],
    ["4×, zoomed in", { ...view, playbackSpeed: 4 }, PX * 5],
  ] as const)("holds, in each stretch, everywhere a label and Earth's sphere are from its start to its end, and little more, at %s", (_, v, px) => {
    const s = scene({ view: v, projector: flat(px) });
    const ahead = fill(new LabelsAhead(), s);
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

  // #109: the planets' spheres, with Jupiter's band and Saturn's rings, keep a velocity label off them, but only Earth's hides an arrowhead.
  it.each([
    ["enlarged", view, (p: (typeof PLANETS)[number]) => planetReach(p) * PX],
    ["at their true sizes", { ...view, trueSize: true }, () => TRUE_SIZE_FADE_RADIUS_PX],
  ] as const)("holds, in each stretch, everywhere each planet shown is, %s, and nothing for one hidden", (_, v, radiusPx) => {
    const s = scene({ view: { ...v, showOuterPlanets: true, showInnerPlanets: false } });
    const ahead = fill(new LabelsAhead(), s);
    const rate = playbackRate(s.view);
    for (let k = 0; k < ahead.length; k++) {
      expect(ahead[k].coveringDiscs).toEqual([ahead[k].discs[0]]);
      for (const [p, planet] of PLANETS.entries()) {
        const disc = ahead[k].discs[1 + p];
        if (planet.group === "inner") {
          expect(disc.r, planet.id).toBe(0);
          continue;
        }
        for (const part of [0, 0.5, 1]) {
          const [x, y] = bodyOffset(orbits, planet, s.phase + (k + part) * LOOK_AHEAD_STEP_SECONDS * rate);
          expect(Math.hypot(500 + x * PX - disc.x, 400 - y * PX - disc.y) + radiusPx(planet), planet.id).toBeLessThanOrEqual(disc.r + 1e-6);
        }
      }
    }
  });

  it("leaves a label that will be faded out of what covers an arrowhead, but not out of what blocks a spot", () => {
    // A Sun so large on screen that Mercury's label is always over it, and so faded.
    const ahead = fill(new LabelsAhead(), scene({ sunDisc: { x: 500, y: 400, r: 300, priority: 1 } }));
    for (const stretch of ahead) {
      expect(isNothing(stretch.covering[MERCURY])).toBe(true);
      expect(isNothing(stretch.obstacles[MERCURY])).toBe(false);
      // Earth's label outranks the Sun, so it isn't faded.
      expect(isNothing(stretch.covering[EARTH])).toBe(false);
    }
    // With the Sun its real size, Mercury's label comes out from over it within the two seconds.
    const real = fill(new LabelsAhead(), scene());
    expect(real.some((stretch) => !isNothing(stretch.covering[MERCURY]))).toBe(true);
  });

  describe("in True Sizes", () => {
    const trueSize = { ...view, trueSize: true };
    // Earth's label's centre where frame() puts it: the gap above its dot, or below it where a panel is in the way.
    const earthAt = (years: number, up: 1 | -1) => {
      const [x, y] = bodyOffset(orbits, "earth", years);
      const r = Math.max(EARTH_TRUE_RADIUS * PX, TRUE_SIZE_DOT_RADIUS_PX);
      return { x: 500 + x * PX, y: 400 - y * PX - up * (r + TRUE_SIZE_LABEL_GAP_PX + SIZE.height / 2) };
    };
    const centreOf = (r: { left: number; right: number; top: number; bottom: number }) => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 });
    // The first stretch's box is round the label at the start and a step on, grown alike on every side: its centre is halfway between.
    const step = LOOK_AHEAD_STEP_SECONDS * playbackRate(trueSize);
    const halfway = (up: 1 | -1) => {
      const [a, b] = [earthAt(0, up), earthAt(step, up)];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };

    it("places each label a gap from its body's dot on screen, not a lift above its enlarged sphere", () => {
      const s = scene({ view: trueSize, phase: 0 });
      const first = fill(new LabelsAhead(), s)[0].obstacles[EARTH];
      const want = halfway(1);
      expect(centreOf(first).x).toBeCloseTo(want.x, 6);
      expect(centreOf(first).y).toBeCloseTo(want.y, 6);
      // Without the mode, the label is the lift above Earth: far higher on screen.
      const lifted = centreOf(fill(new LabelsAhead(), scene({ phase: 0 }))[0].obstacles[EARTH]);
      expect(want.y - lifted.y).toBeGreaterThan(30);
    });

    it("puts a label below its dot where a panel would be over it, as frame() does", () => {
      const above = earthAt(0, 1);
      // Over the label's usual spot through the stretch (Earth moves some 12 px a step here), and clear of the spot below the dot.
      const panel = { left: above.x - 100, top: above.y - 30, right: above.x + 100, bottom: above.y + 16 };
      const box = fill(new LabelsAhead(), scene({ view: trueSize, phase: 0, panels: [panel] }))[0].obstacles[EARTH];
      expect(centreOf(box).y).toBeCloseTo(halfway(-1).y, 6);
    });

    it("fades the labels over Earth with its true sphere, no smaller than the floor, and no larger", () => {
      expect(EARTH_TRUE_RADIUS * PX).toBeLessThan(TRUE_SIZE_FADE_RADIUS_PX);
      // Only the Sun's label, held still beside Earth's dot, its near edge `clear` px outside the floor's disc. Earth's
      // sphere outranks it and fades what's within 2 px of the disc: then it covers nothing.
      const [x, y] = bodyOffset(orbits, "earth", 0);
      const sunCovers = (clear: number) => {
        const at = { x: 500 + x * PX + SIZE.width / 2 + TRUE_SIZE_FADE_RADIUS_PX + clear, y: 400 - y * PX };
        const s = scene({ view: { ...trueSize, showInnerPlanets: false }, phase: 0, labelOf: (id) => (id === "sun" ? label(1, at) : undefined) });
        return !isNothing(fill(new LabelsAhead(), s)[0].covering[0]);
      };
      // Inside the floor's reach, though Earth's true sphere is a hundredth of a pixel.
      expect(sunCovers(1)).toBe(false);
      // Past it, though the enlarged sphere (23 px here) would reach it.
      expect(sunCovers(3)).toBe(true);
    });

    // Each planet's own true radius: Mercury's a dot at this scale, Jupiter's 2.8 px across zoomed in, past the dot.
    it.each([
      ["Mercury", "mercury", PX, MERCURY, { showInnerPlanets: true }],
      ["Jupiter", "jupiter", 2000, JUPITER, { showOuterPlanets: true, showInnerPlanets: false }],
    ] as const)("places %s's label a gap from its own dot or sphere", (_, id, px, index, shown) => {
      const planet = PLANETS.find((p) => p.id === id)!;
      const v = { ...trueSize, ...shown };
      const labelOf = (b: BodyId) => (b === id || b === "sun" ? label(b === "sun" ? 1 : 0, { x: 500, y: 465 }) : undefined);
      const box = fill(new LabelsAhead(), scene({ view: v, phase: 0, projector: flat(px), labelOf, area: { left: -1e7, top: -1e7, right: 1e7, bottom: 1e7 } }))[0].obstacles[index];
      const centre = (years: number) => {
        const [bx, by] = bodyOffset(orbits, planet, years);
        const r = Math.max(trueRadius(planet) * px, TRUE_SIZE_DOT_RADIUS_PX);
        return { x: 500 + bx * px, y: 400 - by * px - (r + TRUE_SIZE_LABEL_GAP_PX + SIZE.height / 2) };
      };
      const [a, b] = [centre(0), centre(LOOK_AHEAD_STEP_SECONDS * playbackRate(v))];
      expect(centreOf(box).x).toBeCloseTo((a.x + b.x) / 2, 6);
      expect(centreOf(box).y).toBeCloseTo((a.y + b.y) / 2, 6);
      if (id === "jupiter") expect(trueRadius(planet) * px).toBeGreaterThan(TRUE_SIZE_DOT_RADIUS_PX);
    });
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
    const covers = fill(new LabelsAhead(), s).map((stretch) => !isNothing(stretch.covering[MERCURY]));
    let out = 0;
    while (fadedAt(out)) out++;
    expect(out).toBeGreaterThan(1);
    // Faded at both ends of the stretch before, and unfaded only at the far end of this one.
    expect(covers[out - 2]).toBe(false);
    expect(covers[out - 1]).toBe(true);
  });

  it("leaves out a body that isn't shown, though it has a label, or that has none", () => {
    const lookAhead = new LabelsAhead();
    // A planet whose group is hidden, though it has a label.
    const withJupiter = scene({ labelOf: (id) => (id === "jupiter" ? label(0) : scene().labelOf(id)) });
    expect(fill(lookAhead, withJupiter).every((stretch) => isNothing(stretch.obstacles[JUPITER]) && isNothing(stretch.covering[JUPITER]))).toBe(true);
    expect(fill(lookAhead, { ...withJupiter, view: { ...view, showOuterPlanets: true } }).every((stretch) => !isNothing(stretch.obstacles[JUPITER]))).toBe(true);
    // The same buffers, filled again with the inner planets turned off.
    expect(fill(lookAhead, scene()).every((stretch) => !isNothing(stretch.obstacles[MERCURY]))).toBe(true);
    const ahead = fill(lookAhead, scene({ view: { ...view, showInnerPlanets: false } }));
    expect(ahead.every((stretch) => isNothing(stretch.obstacles[MERCURY]) && isNothing(stretch.covering[MERCURY]))).toBe(true);
    // And again with labels that have gone.
    expect(fill(lookAhead, scene()).every((stretch) => !isNothing(stretch.obstacles[MERCURY]))).toBe(true);
    expect(fill(lookAhead, scene({ labelOf: () => undefined })).every((stretch) => stretch.obstacles.every(isNothing))).toBe(true);
    const unlabelled = fill(new LabelsAhead(), scene({ labelOf: () => undefined }));
    expect(unlabelled.every((stretch) => stretch.obstacles.every(isNothing))).toBe(true);
  });

  it("keeps the Sun's label where it is", () => {
    const ahead = fill(new LabelsAhead(), scene());
    for (const stretch of ahead) {
      expect(stretch.obstacles[0]).toEqual({ left: 455 - VELOCITY_CLEARANCE_PX, top: 452 - VELOCITY_CLEARANCE_PX, right: 545 + VELOCITY_CLEARANCE_PX, bottom: 478 + VELOCITY_CLEARANCE_PX });
    }
  });
});
