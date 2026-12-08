import { describe, expect, it } from "vitest";
import type { Vec3 } from "./cameraFit";
import type { VelocityArrow } from "./velocities";
import {
  ARROW_FADE_IN_SECONDS,
  ARROW_FADE_OUT_SECONDS,
  MIN_HIDDEN_SECONDS,
  boxToHead,
  type VelocityLabelAhead,
  fadeToward,
  headCorners,
  newHold,
  PlaybackWatch,
  placeVelocityLabels,
  recheckHolds,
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

  it("during playback, holds its spot while it's clear, whatever nearer one opens", () => {
    const arrows = [arrow([100, 400], [300, 400])];
    const pastTip = { left: 300, top: 380, right: 420, bottom: 420 };
    const hold = newHold();
    const home = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] })!;
    const aside = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [pastTip] }, hold, 0)!;
    expect(aside).not.toBeNull();
    expect(aside).not.toEqual(home);
    // The spot past the tip clears, and will stay clear: the label stays aside all the same.
    for (let k = 0; k < 40; k++) expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] }, hold, 0.1)).toEqual(aside);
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

  // The playback to come, in two stretches: nothing moves in the first, and `box` arrives in the second.
  const arriving = (box: { left: number; top: number; right: number; bottom: number }): VelocityLabelAhead[] => [
    { obstacles: [], covering: [], discs: [], coveringDiscs: [] },
    { obstacles: [box], covering: [], discs: [], coveringDiscs: [] },
  ];
  const pastTip = { left: 300, top: 380, right: 420, bottom: 420 };
  const everything = { left: 150, top: 250, right: 500, bottom: 550 };

  it("during playback, takes no spot that's clear now and will be covered", () => {
    const arrows = [arrow([100, 400], [300, 400])];
    const home = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] })!;
    // The spot past the tip will be covered: it goes beside the head, where it will stay clear.
    const aside = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [], ahead: arriving(pastTip) }, newHold(), 0)!;
    expect(aside).not.toBeNull();
    expect(aside).not.toEqual(home);
    // Every spot will be covered: it stays hidden, though every spot is clear now.
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [], ahead: arriving(everything) }, newHold(), 0)).toBeNull();
  });

  it("during playback, takes a spot that will stay clear at once", () => {
    const arrows = [arrow([100, 400], [300, 400])];
    const hold = newHold();
    const elsewhere = { left: 600, top: 100, right: 700, bottom: 130 };
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [everything] }, hold, 0)).toBeNull();
    const home = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [], ahead: arriving(elsewhere) }, hold, 1 / 60);
    expect(home).toEqual(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] }));
  });

  it("keeps clear of a sphere to come as of a label's", () => {
    const arrows = [arrow([100, 400], [300, 400])];
    const home = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] })!;
    const ahead = [{ obstacles: [], covering: [], discs: [{ x: home.x, y: home.y, r: 10 }], coveringDiscs: [] }];
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [], ahead }, newHold(), 0)).not.toEqual(home);
  });

  it("ignores the playback to come while paused, and with no hold", () => {
    const arrows = [arrow([100, 400], [300, 400])];
    const home = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] })!;
    const avoid = { obstacles: [], ahead: arriving(everything), unsettled: true, reserved: [everything] };
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, avoid, newHold(), 0, false)).toEqual(home);
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, avoid)).toEqual(home);
  });

  it("keeps the spot it holds while that's clear, whatever is coming, and is hidden once it's covered, though another is clear", () => {
    const arrows = [arrow([100, 400], [300, 400])];
    const hold = newHold();
    const home = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] }, hold, 0)!;
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [], ahead: arriving(pastTip) }, hold, 0.1)).toEqual(home);
    // Covered, with a spot beside the head clear: it doesn't jump there.
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [pastTip] }, hold, 0.1)).toBeNull();
  });

  it("once covered, stays hidden MIN_HIDDEN_SECONDS at the least, however clear things are", () => {
    const arrows = [arrow([100, 400], [300, 400])];
    const hold = newHold();
    const home = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] }, hold, 0)!;
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [everything] }, hold, 0.1)).toBeNull();
    const step = MIN_HIDDEN_SECONDS / 4;
    for (let k = 1; k < 4; k++) expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] }, hold, step)).toBeNull();
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] }, hold, step)).toEqual(home);
  });

  it("takes no spot while the camera moves, and keeps the one it holds", () => {
    const arrows = [arrow([100, 400], [300, 400])];
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [], unsettled: true }, newHold(), 0)).toBeNull();
    const hold = newHold();
    const home = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] }, hold, 0)!;
    expect(velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [], unsettled: true }, hold, 0.1)).toEqual(home);
  });

  it("takes no spot over one another label holds", () => {
    const arrows = [arrow([100, 400], [300, 400])];
    const home = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [] })!;
    const at = velocityLabelCentre(arrows, 0, 100, 20, AREA, { obstacles: [], reserved: [pastTip] }, newHold(), 0)!;
    expect(at).not.toBeNull();
    expect(at).not.toEqual(home);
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

  const head = { left: 270, top: 390, right: 320, bottom: 410 };
  const nothing: VelocityLabelAhead = { obstacles: [], covering: [], discs: [], coveringDiscs: [] };

  it("during playback, keeps a hidden label hidden while its arrow's head will be covered, by a label or by Earth", () => {
    const earth = { x: 292, y: 400, r: 15 };
    for (const coming of [{ ...nothing, covering: [head] }, { ...nothing, discs: [earth], coveringDiscs: [earth] }]) {
      const l = label();
      const hold = newHold();
      placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], ahead: [nothing, coming] }, true, [hold], 0);
      expect(l.shown).toBe(false);
      // Paused, it shows: nothing covers the head now.
      placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], ahead: [nothing, coming] }, true, [hold], 0, false);
      expect(l.shown).toBe(true);
    }
  });

  // #109: a planet passing over the head keeps the label off it, but doesn't hide the arrow, as Earth does.
  it("during playback, shows a label beside a head a planet will pass over", () => {
    const l = label();
    const planet = { x: 292, y: 400, r: 15 };
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], ahead: [nothing, { ...nothing, discs: [planet] }] }, true, [newHold()], 0);
    expect(l.shown).toBe(true);
    expect(Math.hypot(Math.max(Math.abs(l.x - planet.x) - l.width / 2, 0), Math.max(Math.abs(l.y - planet.y) - l.height / 2, 0))).toBeGreaterThanOrEqual(planet.r);
  });

  it("during playback, hides a label when its arrow's head is covered, not before, and shows it again once the head will stay clear", () => {
    const l = label();
    const hold = newHold();
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], ahead: [nothing] }, true, [hold], 0);
    expect(l.shown).toBe(true);
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], ahead: [nothing, { ...nothing, covering: [head] }] }, true, [hold], 0.1);
    expect(l.shown).toBe(true);
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], covering: [head], ahead: [nothing] }, true, [hold], 0.1);
    expect(l.shown).toBe(false);
    // The time it waits with its head still covered, or about to be again, counts toward MIN_HIDDEN_SECONDS.
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], covering: [head], ahead: [nothing] }, true, [hold], MIN_HIDDEN_SECONDS / 2);
    expect(l.shown).toBe(false);
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], ahead: [{ ...nothing, covering: [head] }] }, true, [hold], MIN_HIDDEN_SECONDS);
    expect(l.shown).toBe(false);
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], ahead: [nothing] }, true, [hold], 0.01);
    expect(l.shown).toBe(true);
  });

  it("during playback, once its arrow's head has been covered, keeps a label hidden MIN_HIDDEN_SECONDS at the least", () => {
    const l = label();
    const hold = newHold();
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [] }, true, [hold], 0);
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], covering: [head] }, true, [hold], 0.1);
    expect(l.shown).toBe(false);
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [] }, true, [hold], MIN_HIDDEN_SECONDS * 0.9);
    expect(l.shown).toBe(false);
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [] }, true, [hold], MIN_HIDDEN_SECONDS * 0.2);
    expect(l.shown).toBe(true);
  });

  it("during playback, shows no hidden label while the camera moves, and keeps one that's shown", () => {
    const l = label();
    const hold = newHold();
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], unsettled: true }, true, [hold], 0);
    expect(l.shown).toBe(false);
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [] }, true, [hold], 0.1);
    expect(l.shown).toBe(true);
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], unsettled: true }, true, [hold], 0.1);
    expect(l.shown).toBe(true);
  });

  it("as playback starts, hides a label shown while paused whose arrow's head will be covered, for MIN_HIDDEN_SECONDS at the least", () => {
    const l = label();
    const holds = [newHold()];
    const scene = { area: AREA, obstacles: [], ahead: [nothing, { ...nothing, covering: [head] }] };
    placeVelocityLabels(arrows, [l], [0], scene, true, holds, 0, false);
    expect(l.shown).toBe(true);
    // Left alone, it would hold on until the head is covered.
    placeVelocityLabels(arrows, [l], [0], scene, true, holds, 0.1);
    expect(l.shown).toBe(true);
    recheckHolds(holds);
    placeVelocityLabels(arrows, [l], [0], scene, true, holds, 0.1);
    expect(l.shown).toBe(false);
    // Though everything is clear from then on.
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], ahead: [nothing] }, true, holds, MIN_HIDDEN_SECONDS * 0.9);
    expect(l.shown).toBe(false);
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], ahead: [nothing] }, true, holds, MIN_HIDDEN_SECONDS * 0.2);
    expect(l.shown).toBe(true);
  });

  it("as playback starts, hides a label whose spot will be covered rather than move it, and keeps one that will stay clear where it is", () => {
    const l = label();
    const holds = [newHold()];
    // Paused beside the head, the spot past the tip being taken.
    const pastTip = { left: 300, top: 380, right: 420, bottom: 420 };
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [pastTip] }, true, holds, 0, false);
    const paused = { x: l.x, y: l.y };
    // Playback starts with the spot past the tip clear, and nothing coming: it stays where it was, not the nearer spot.
    recheckHolds(holds);
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], ahead: [nothing] }, true, holds, 0.1);
    expect(l.shown).toBe(true);
    expect({ x: l.x, y: l.y }).toEqual(paused);
    // Checked again (a new speed) with a label coming over its spot: hidden, though the spot past the tip will stay clear.
    recheckHolds(holds);
    const over = { left: paused.x - 10, top: paused.y - 5, right: paused.x + 10, bottom: paused.y + 5 };
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], ahead: [nothing, { ...nothing, obstacles: [over] }] }, true, holds, 0.1);
    expect(l.shown).toBe(false);
    // And it stays hidden, as one covered does, though all is clear a moment later.
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], ahead: [nothing] }, true, holds, 0.1);
    expect(l.shown).toBe(false);
  });

  it("as playback starts with the camera moving, keeps each label until what's ahead can be told, and checks it then", () => {
    const l = label();
    const holds = [newHold()];
    const coming = [nothing, { ...nothing, covering: [head] }];
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [] }, true, holds, 0, false);
    recheckHolds(holds);
    // Unsettled: nothing is known of what's coming, and it isn't hidden for that.
    for (let k = 0; k < 3; k++) {
      placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], unsettled: true }, true, holds, 0.1);
      expect(l.shown).toBe(true);
    }
    // Settled, with its head about to be covered: now it goes.
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], ahead: coming }, true, holds, 0.1);
    expect(l.shown).toBe(false);
  });

  it("checks a label only once: afterwards it holds its spot until that's covered", () => {
    const l = label();
    const holds = [newHold()];
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [] }, true, holds, 0, false);
    recheckHolds(holds);
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], ahead: [nothing] }, true, holds, 0.1);
    expect(l.shown).toBe(true);
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], ahead: [nothing, { ...nothing, covering: [head] }] }, true, holds, 0.1);
    expect(l.shown).toBe(true);
  });

  it("paused, shows a label again as soon as its arrow's head is uncovered", () => {
    const l = label();
    const holds = [newHold()];
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [] }, true, holds, 0, false);
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [], covering: [head] }, true, holds, 0.1, false);
    expect(l.shown).toBe(false);
    placeVelocityLabels(arrows, [l], [0], { area: AREA, obstacles: [] }, true, holds, 0.1, false);
    expect(l.shown).toBe(true);
  });

  it("during playback, doesn't bring a longer arrow's label back over the spot a shorter one's holds", () => {
    // Two arrows pointing at each other, so the spot past each tip overlaps the other's.
    const pair = [arrow([100, 400], [300, 400]), arrow([600, 400], [430, 400])];
    const labels = [label(), label()];
    const holds = [newHold(), newHold()];
    // The longer's head is covered, so only the shorter's label shows, past its tip.
    placeVelocityLabels(pair, labels, [0, 1], { area: AREA, obstacles: [], covering: [{ left: 285, top: 395, right: 295, bottom: 405 }] }, true, holds, 0);
    expect(labels.map((l) => l.shown)).toEqual([false, true]);
    const short = { x: labels[1].x, y: labels[1].y };
    placeVelocityLabels(pair, labels, [0, 1], { area: AREA, obstacles: [] }, true, holds, 0.1);
    expect(labels.map((l) => l.shown)).toEqual([true, true]);
    expect({ x: labels[1].x, y: labels[1].y }).toEqual(short);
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

describe("PlaybackWatch", () => {
  it("tells when playback starts, and when its speed changes while playing", () => {
    const watch = new PlaybackWatch();
    expect(watch.update(false, 1)).toBe(false);
    expect(watch.update(true, 1)).toBe(true);
    expect(watch.update(true, 1)).toBe(false);
    expect(watch.update(true, 2)).toBe(true);
    expect(watch.update(true, 2)).toBe(false);
    expect(watch.update(false, 2)).toBe(false);
    // A speed changed while paused is the speed playback starts at.
    expect(watch.update(false, 4)).toBe(false);
    expect(watch.update(true, 4)).toBe(true);
    expect(watch.update(true, 4)).toBe(false);
  });
});
