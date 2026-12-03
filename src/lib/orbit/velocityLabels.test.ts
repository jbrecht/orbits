import { describe, expect, it } from "vitest";
import type { Vec3 } from "./cameraFit";
import type { VelocityArrow } from "./velocities";
import {
  ARROW_FADE_IN_SECONDS,
  ARROW_FADE_OUT_SECONDS,
  HOLD_SECONDS,
  boxToHead,
  fadeToward,
  headCorners,
  newHold,
  placeVelocityLabels,
  velocityArrowOnScreen,
  velocityArrowShown,
  velocityLabelCentre,
  type VelocityArrowOnScreen,
} from "./velocityLabels";

const AREA = { left: 0, top: 0, right: 1000, bottom: 800 };

/** An arrow on screen from `start` to `tip`, its head `head` px long and reaching `clear` px either side. */
function arrow(start: [number, number], tip: [number, number], head = 20, clear = 9): VelocityArrowOnScreen {
  const len = Math.hypot(tip[0] - start[0], tip[1] - start[1]);
  const dx = (tip[0] - start[0]) / len;
  const dy = (tip[1] - start[1]) / len;
  return {
    start: { x: start[0], y: start[1] },
    tip: { x: tip[0], y: tip[1] },
    base: { x: tip[0] - dx * head, y: tip[1] - dy * head },
    back: { x: tip[0] - dx * head * 4, y: tip[1] - dy * head * 4 },
    clearPx: clear,
    depth: 0.5,
    inFront: true,
    drawn: true,
    labelled: true,
  };
}

describe("velocityLabelCentre", () => {
  it("puts the label straight past the tip when that's clear", () => {
    const at = velocityLabelCentre([arrow([100, 400], [300, 400])], 0, 100, 20, AREA, { obstacles: [] });
    expect(at!.y).toBeCloseTo(400);
    expect(at!.x).toBeCloseTo(300 + 50 + 8);
  });

  it("goes beside its head, away from a neighbour, when the spot past the tip is taken", () => {
    // A short arrow under a longer one pointing the same way, past whose tip a label already sits.
    const arrows = [arrow([100, 400], [300, 400]), arrow([100, 380], [500, 330])];
    const taken = { left: 300, top: 380, right: 480, bottom: 420 };
    const at = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [taken] })!;
    expect(at.y).toBeGreaterThan(400);
    const own = boxToHead(at.x, at.y, 50, 10, headCorners(arrows[0]));
    const other = boxToHead(at.x, at.y, 50, 10, headCorners(arrows[1]));
    expect(own).toBeLessThan(other);
  });

  it("keeps off the Sun", () => {
    const sun = { x: 380, y: 400, r: 40 };
    const at = velocityLabelCentre([arrow([100, 400], [300, 400])], 0, 100, 20, AREA, { obstacles: [], discs: [sun] })!;
    const gap = Math.hypot(Math.max(Math.abs(sun.x - at.x) - 50, 0), Math.max(Math.abs(sun.y - at.y) - 10, 0));
    expect(gap).toBeGreaterThanOrEqual(sun.r);
  });

  it("holds its spot while it's clear, and goes back to a nearer one only once that has stayed clear", () => {
    const arrows = [arrow([100, 400], [300, 400])];
    const pastTip = { left: 300, top: 380, right: 420, bottom: 420 };
    const hold = newHold();
    const home = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] })!;
    // Fresh, it takes the spot beside the head at once.
    const aside = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [pastTip] }, hold, 0)!;
    expect(aside).not.toBeNull();
    expect(aside).not.toEqual(home);
    // The spot past the tip clears: the label stays aside until that has been clear HOLD_SECONDS.
    const step = HOLD_SECONDS / 4;
    for (let k = 1; k < 4; k++) expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] }, hold, step)).toEqual(aside);
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] }, hold, step)).toEqual(home);
  });

  it("goes straight to the nearest spot while paused", () => {
    const arrows = [arrow([100, 400], [300, 400])];
    const pastTip = { left: 300, top: 380, right: 420, bottom: 420 };
    const hold = newHold();
    const home = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] })!;
    const aside = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [pastTip] }, hold, 0)!;
    expect(aside).not.toEqual(home);
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] }, hold, 0.01, false)).toEqual(home);
    // And a covered spot doesn't hide it: it moves.
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [pastTip] }, hold, 0.01, false)).toEqual(aside);
  });

  it("waits to show, once it has had no room since the view jumped, until a spot has stayed clear", () => {
    const arrows = [arrow([100, 400], [300, 400])];
    const everything = { left: 150, top: 250, right: 500, bottom: 550 };
    const hold = newHold();
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [everything] }, hold, 0)).toBeNull();
    const step = HOLD_SECONDS / 4;
    for (let k = 1; k < 4; k++) expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] }, hold, step)).toBeNull();
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] }, hold, step)).not.toBeNull();
  });

  it("hides when its spot is covered, and comes back only once a spot has stayed clear", () => {
    const arrows = [arrow([100, 400], [300, 400])];
    const everything = { left: 150, top: 250, right: 500, bottom: 550 };
    const hold = newHold();
    const home = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] }, hold, 0)!;
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [everything] }, hold, 0.1)).toBeNull();
    const step = HOLD_SECONDS / 4;
    for (let k = 1; k < 4; k++) expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] }, hold, step)).toBeNull();
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] }, hold, step)).toEqual(home);
  });

  it("keeps a held spot on its side as the arrow turns through upright", () => {
    // Pointing up and a little left, then up and a little right: "toward the top of the screen" flips sides.
    const left = [arrow([400, 400], [399, 200])];
    const right = [arrow([400, 400], [401, 200])];
    const pastTip = { left: 330, top: 150, right: 470, bottom: 190 };
    const hold = newHold();
    const before = velocityLabelCentre(left, 0, 100, 20, AREA, { obstacles: [pastTip] }, hold, 0)!;
    const after = velocityLabelCentre(right, 0, 100, 20, AREA, { obstacles: [pastTip] }, hold, 0.01)!;
    expect(Math.sign(after.x - 400)).toBe(Math.sign(before.x - 400));
  });

  it("finds no spot when everything near the head is covered", () => {
    const at = velocityLabelCentre([arrow([100, 400], [300, 400])], 0, 100, 20, AREA, { obstacles: [{ left: 150, top: 250, right: 500, bottom: 550 }] });
    expect(at).toBeNull();
  });

  it("finds no spot by a head as near another arrow's as its own", () => {
    // Two arrows nearly on top of each other: no spot is clearly by one rather than the other.
    const arrows = [arrow([100, 400], [300, 400]), arrow([100, 401], [302, 401])];
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] })).toBeNull();
  });
});

describe("velocityArrowOnScreen", () => {
  const world: VelocityArrow = { id: "lsr", dir: [1, 0, 0], start: [1, 0, 0], tip: [3, 0, 0], length: 2, headLength: 0.6, color: 0 };
  const scaled = (k: number, behind: (p: Vec3) => boolean = () => false) => (p: Vec3) => ({ x: p[0] * k, y: p[1] * k, z: behind(p) ? 2 : 0.5 });

  const noSun = { x: 0, y: 0, r: 0 };

  it("is drawn once its tip lands 12 px past the Sun on screen", () => {
    // Scaled by k, the tip is at 3k and the Sun reaches k.
    expect(velocityArrowOnScreen(world, 0.27, scaled(5.9), { x: 0, y: 0, r: 5.9 }).drawn).toBe(false);
    expect(velocityArrowOnScreen(world, 0.27, scaled(6), { x: 0, y: 0, r: 6 }).drawn).toBe(true);
  });

  it("isn't drawn when it points nearly along the line of sight, its tip just past the Sun, however long it is", () => {
    // 40 px from start to tip on screen, but the tip only 8 px outside a 100 px Sun.
    const along = (p: Vec3) => ({ x: p[0] === 3 ? 108 : 68, y: 0, z: 0.5 });
    expect(velocityArrowOnScreen(world, 0.27, along, { x: 0, y: 0, r: 100 }).drawn).toBe(false);
  });

  it("measures from where it leaves the Sun when the Sun's behind the camera", () => {
    expect(velocityArrowOnScreen(world, 0.27, scaled(5.9), noSun).drawn).toBe(false);
    expect(velocityArrowOnScreen(world, 0.27, scaled(6), noSun).drawn).toBe(true);
  });

  it("is drawn but unlabelled when its tip is behind the camera, however short it lands", () => {
    const on = velocityArrowOnScreen(world, 0.27, scaled(1, (p) => p[0] > 2), noSun);
    expect(on.drawn).toBe(true);
    expect(on.labelled).toBe(false);
  });
});

describe("placeVelocityLabels", () => {
  const label = () => ({ x: 0, y: 0, width: 100, height: 20, depth: 0, shown: false, faded: false });
  const arrows = [arrow([100, 400], [300, 400])];

  it("labels an arrow whose head is clear", () => {
    const l = label();
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [] }, true);
    expect(l.shown).toBe(true);
  });

  it("hides the label of an arrow whose head is under a body label", () => {
    const l = label();
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], covering: [{ left: 270, top: 390, right: 320, bottom: 410 }] }, true);
    expect(l.shown).toBe(false);
  });

  it("during playback, keeps the label of an arrow whose head was covered hidden until a spot has stayed clear", () => {
    const l = label();
    const hold = newHold();
    const head = { left: 270, top: 390, right: 320, bottom: 410 };
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [] }, true, [hold], 0);
    expect(l.shown).toBe(true);
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], covering: [head] }, true, [hold], 0.1);
    expect(l.shown).toBe(false);
    const step = HOLD_SECONDS / 4;
    for (let k = 1; k < 4; k++) {
      placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [] }, true, [hold], step);
      expect(l.shown).toBe(false);
    }
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [] }, true, [hold], step);
    expect(l.shown).toBe(true);
  });

  it("hides the label of an arrow whose head is behind Earth", () => {
    const l = label();
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], coveringDiscs: [{ x: 292, y: 400, r: 15 }] }, true);
    expect(l.shown).toBe(false);
  });
});

describe("velocityArrowShown", () => {
  const VIEW = { left: 0, top: 0, right: 1000, bottom: 700 };
  const PANEL = { left: 20, top: 20, right: 380, bottom: 150 };
  // Its head's centre lands at (290, 400).
  const a = arrow([100, 400], [300, 400]);
  const shown = (arrow: VelocityArrowOnScreen, named: boolean, labelsOn = true) => velocityArrowShown(arrow, named, labelsOn, VIEW, [PANEL]);

  it("draws an arrow whose label shows", () => {
    expect(shown(a, true)).toBe(true);
  });

  it("hides an arrow whose head is in view and whose label is hidden", () => {
    expect(shown(a, false)).toBe(false);
  });

  it("never draws an arrow too short on screen, named or not, labels on or off", () => {
    const short = { ...a, drawn: false, labelled: false };
    expect(shown(short, true)).toBe(false);
    expect(shown(short, false, false)).toBe(false);
  });

  it("draws every arrow long enough, unnamed, with labels off", () => {
    expect(shown(a, false, false)).toBe(true);
  });

  it("draws an unnamed arrow whose head is behind the camera", () => {
    expect(shown({ ...a, labelled: false }, false)).toBe(true);
  });

  it.each([
    ["off the left of the view", arrow([300, 400], [-40, 400])],
    ["off the right", arrow([700, 400], [1040, 400])],
    ["off the top", arrow([500, 300], [500, -40])],
    ["under the control bar", arrow([500, 500], [500, 740])],
    ["under a panel", arrow([500, 300], [200, 100])],
  ])("draws an unnamed arrow whose head is %s", (_, arrow) => {
    expect(shown(arrow, false)).toBe(true);
  });

  it("hides an unnamed arrow whose head is just inside the view's edge, or just outside a panel", () => {
    // Head centres at (4, 400) and at (390, 100), 10 px right of the panel.
    expect(shown(arrow([300, 400], [-6, 400]), false)).toBe(false);
    expect(shown(arrow([700, 100], [380, 100]), false)).toBe(false);
  });
});

describe("fadeToward", () => {
  it("reaches 1 in the fade-in time and 0 in the fade-out time, and stops there", () => {
    let opacity = 0;
    for (let k = 0; k < 10; k++) opacity = fadeToward(opacity, true, ARROW_FADE_IN_SECONDS / 10);
    expect(opacity).toBeCloseTo(1);
    expect(fadeToward(opacity, true, 1)).toBe(1);
    for (let k = 0; k < 10; k++) opacity = fadeToward(opacity, false, ARROW_FADE_OUT_SECONDS / 10);
    expect(opacity).toBeCloseTo(0);
    expect(fadeToward(opacity, false, 1)).toBe(0);
  });

  it("is partway there before then", () => {
    expect(fadeToward(0, true, ARROW_FADE_IN_SECONDS / 2)).toBeCloseTo(0.5);
    expect(fadeToward(1, false, ARROW_FADE_OUT_SECONDS / 2)).toBeCloseTo(0.5);
  });
});
