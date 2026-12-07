import { describe, expect, it, vi } from "vitest";
import { ORBIT_SEEN_SHARE, SWEEP_SECONDS, auToUnits } from "./constants";
import { ELEMENTS } from "./ephemeris";
import { playbackRate } from "./physics";
import { PlaybackStep } from "./playbackStep";
import { INITIAL_VIEW } from "./view";

// A 100-year span with the inner planets: held back for Mercury where its orbit is drawn wide, free where it's a speck.
const view = { ...INITIAL_VIEW, showInnerPlanets: true, showOuterPlanets: false, spanYears: 100, isPlaying: true };
const mercuryUnits = 2 * auToUnits(ELEMENTS.mercury.at2000[0]);
const WIDE = { unitShare: ORBIT_SEEN_SHARE / mercuryUnits, viewHeight: 800 };
const SPECK = { unitShare: ORBIT_SEEN_SHARE / 160 / mercuryUnits, viewHeight: 800 };

describe("PlaybackStep", () => {
  it("moves the phase on at the rate the orbits' width on screen allows", () => {
    const step = new PlaybackStep(() => {});
    expect(step.advance(1, 0.5, view, WIDE, false)).toBeCloseTo(1 + 0.5 * playbackRate(view, WIDE), 12);
    expect(step.rate).toBe(playbackRate(view, WIDE));
    expect(step.advance(1, 0.5, view, SPECK, false)).toBeCloseTo(1 + (0.5 * 100) / SWEEP_SECONDS, 12);
    // Told apart: a step that ignored the width would give the same phase for both.
    expect(playbackRate(view, SPECK)).toBeGreaterThan(playbackRate(view, WIDE) * 10);
  });

  it("starts the span over at its end, but not with the Sun at rest", () => {
    const step = new PlaybackStep(() => {});
    expect(step.advance(99.9, 0.05, view, SPECK, false)).toBeCloseTo(0.4, 9);
    expect(step.advance(99.9, 1, { ...view, pitchAU: 0 }, SPECK, false)).toBeGreaterThan(100);
  });

  it("tells the body playback is slowed for only when it changes", () => {
    const tell = vi.fn();
    const step = new PlaybackStep(tell);
    step.advance(0, 0.016, view, SPECK, false);
    expect(tell).not.toHaveBeenCalled();
    step.advance(0, 0.016, view, WIDE, false);
    step.advance(0, 0.016, view, WIDE, false);
    expect(tell.mock.calls).toEqual([["Mercury"]]);
    step.advance(0, 0.016, view, SPECK, false);
    step.advance(0, 0.016, view, SPECK, false);
    expect(tell.mock.calls).toEqual([["Mercury"], [null]]);
  });

  it("while paused holds the phase, and still tells the body as the camera closes in", () => {
    const tell = vi.fn();
    const step = new PlaybackStep(tell);
    expect(step.advance(3, 1, { ...view, isPlaying: false }, WIDE, false)).toBe(3);
    expect(tell.mock.calls).toEqual([["Mercury"]]);
  });

  it("during the intro neither moves the phase nor tells anything, and catches up on the first frame after it", () => {
    const tell = vi.fn();
    const step = new PlaybackStep(tell);
    expect(step.advance(3, 1, view, WIDE, true)).toBe(3);
    expect(tell).not.toHaveBeenCalled();
    expect(step.advance(3, 1, view, WIDE, false)).toBeGreaterThan(3);
    expect(tell.mock.calls).toEqual([["Mercury"]]);
  });
});
