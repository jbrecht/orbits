import { describe, expect, it } from "vitest";
import {
  apexLabelCentre,
  beyondTip,
  fadeOverlappingLabels,
  easeLabel,
  fadeFromPlaced,
  placeSunAndEarthLabels,
  sunSpotSide,
  type LabelBox,
  type LabelEase,
  type RankedDisc,
  type ScreenDisc,
  type ScreenRect,
  type ScreenSegment,
  type SunEarthAhead,
  type SunEarthLabelState,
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

describe("fadeFromPlaced", () => {
  it("fades labels under where a sliding label is going, not those it's passing over, and leaves it where it's drawn", () => {
    const sliding = { ...box(100, 100, 0.1), priority: 2 };
    const passed = { ...box(100, 100, 0.5), priority: 1 };
    const under = { ...box(300, 100, 0.5), priority: 1 };
    const at = { x: 300, y: 100 };
    fadeFromPlaced([sliding, passed, under], [], [{ box: sliding, at }]);
    expect(passed.faded).toBe(false);
    expect(under.faded).toBe(true);
    expect(sliding).toMatchObject({ x: 100, y: 100 });
    expect(at).toEqual({ x: 300, y: 100 });
  });
});

describe("placeSunAndEarthLabels", () => {
  const AREA: ScreenRect = { left: 12, top: 12, right: 788, bottom: 588 };
  const label = (x: number, y: number, width: number, priority: number): LabelBox => ({
    x,
    y,
    width,
    height: 22,
    depth: 0.5,
    priority,
    shown: true,
    faded: false,
  });
  const fresh = (): SunEarthLabelState => ({ cluster: false, clusterBelow: false, spot: -1, spotAge: 0, sunSpot: -1 });
  // A ring of Earth's orbit `rx` wide and `ry` tall either side of the Sun's centre.
  const ringAround = (d: ScreenDisc, rx: number, ry = rx): ScreenRect => ({
    left: d.x - rx,
    top: d.y - ry,
    right: d.x + rx,
    bottom: d.y + ry,
  });
  const place = (
    sunDisc: ScreenDisc,
    earthDisc: ScreenDisc,
    {
      state = fresh(),
      area = AREA,
      ring = ringAround(sunDisc, 300) as ScreenRect | null,
      dt = 1,
      sunWidth = 40,
      earthWidth = 50,
      sunAnchorDrop = 2,
      earthAnchorLift = 1,
      avoid = [] as ScreenSegment[],
      ahead = [] as SunEarthAhead[],
      obstacles = [] as ScreenRect[],
    } = {},
  ) => {
    const sun = label(sunDisc.x, sunDisc.y + sunAnchorDrop, sunWidth, 1);
    const earth = label(earthDisc.x, earthDisc.y - earthAnchorLift, earthWidth, 2);
    placeSunAndEarthLabels(sun, earth, sunDisc, earthDisc, ring, area, state, dt, 3, avoid, ahead, obstacles);
    return { sun, earth, state };
  };
  // Whether the box comes within `gap` of the disc.
  const nearDisc = (b: LabelBox, d: ScreenDisc, gap = 3) => {
    const dx = Math.max(Math.abs(d.x - b.x) - b.width / 2, 0);
    const dy = Math.max(Math.abs(d.y - b.y) - b.height / 2, 0);
    return Math.hypot(dx, dy) < d.r + gap - 0.01;
  };
  const boxesOverlap = (a: LabelBox, b: LabelBox) =>
    Math.abs(a.x - b.x) * 2 < a.width + b.width && Math.abs(a.y - b.y) * 2 < a.height + b.height;
  const onPanel = (b: LabelBox, r: ScreenRect) =>
    b.x + b.width / 2 > r.left && b.x - b.width / 2 < r.right && b.y + b.height / 2 > r.top && b.y - b.height / 2 < r.bottom;

  it("keeps each label clear of its own body's disc when its world offset is only a pixel or two", () => {
    const { sun, earth } = place({ x: 400, y: 300, r: 10 }, { x: 600, y: 100, r: 4 });
    expect(sun).toMatchObject({ x: 400, y: 300 + 10 + 3 + 11 });
    expect(earth).toMatchObject({ x: 600, y: 100 - 4 - 3 - 11 });
  });

  it("leaves a label whose world offset already clears its disc where it is", () => {
    const { sun, earth } = place({ x: 400, y: 300, r: 10 }, { x: 600, y: 100, r: 4 }, { sunAnchorDrop: 60, earthAnchorLift: 40 });
    expect(sun.y).toBe(360);
    expect(earth.y).toBe(60);
  });

  it("leaves Earth's label where it is when it's clear of the Sun", () => {
    const { earth, state } = place({ x: 400, y: 300, r: 10 }, { x: 400, y: 200, r: 3 });
    expect(earth).toMatchObject({ x: 400, y: 200 - 3 - 3 - 11 });
    expect(state.spot).toBe(-1);
  });

  describe("with Earth's orbit small on screen", () => {
    // The cluster forms below 22 + 22 + 6 = 50 px either side of the Sun.
    const sunDisc = { x: 400, y: 300, r: 10 };

    it("puts Earth's label above the orbit and the Sun's below it, wherever Earth is on it", () => {
      for (const earthDisc of [
        { x: 400, y: 260, r: 3 },
        { x: 440, y: 300, r: 3 },
        { x: 400, y: 340, r: 3 },
      ]) {
        const { sun, earth, state } = place(sunDisc, earthDisc, { ring: ringAround(sunDisc, 40) });
        expect(state.cluster).toBe(true);
        expect(earth).toMatchObject({ x: 400, y: 260 - 3 - 3 - 11 });
        expect(sun).toMatchObject({ x: 400, y: 340 + 3 + 3 + 11 });
        expect(nearDisc(sun, earthDisc) || nearDisc(earth, earthDisc) || nearDisc(sun, sunDisc) || nearDisc(earth, sunDisc)).toBe(false);
      }
    });

    it("clears the Sun's disc when the orbit is inside it", () => {
      const { sun, earth } = place(sunDisc, { x: 401, y: 301, r: 1 }, { ring: ringAround(sunDisc, 2) });
      expect(earth.y).toBe(300 - 10 - 3 - 11);
      expect(sun.y).toBe(300 + 10 + 3 + 11);
    });

    it("forms for a tall, narrow orbit, as seen from the side", () => {
      expect(place(sunDisc, { x: 400, y: 340, r: 3 }, { ring: ringAround(sunDisc, 5, 40) }).state.cluster).toBe(true);
    });

    it("doesn't form for an orbit that is small one way but wide the other", () => {
      expect(place(sunDisc, { x: 400, y: 340, r: 3 }, { ring: ringAround(sunDisc, 200, 40) }).state.cluster).toBe(false);
    });

    it("lasts until the orbit is a quarter larger than the size that formed it", () => {
      const state = fresh();
      const earthDisc = { x: 400, y: 240, r: 3 };
      expect(place(sunDisc, earthDisc, { state, ring: ringAround(sunDisc, 60) }).state.cluster).toBe(false);
      expect(place(sunDisc, earthDisc, { state, ring: ringAround(sunDisc, 45) }).state.cluster).toBe(true);
      expect(place(sunDisc, earthDisc, { state, ring: ringAround(sunDisc, 62) }).state.cluster).toBe(true);
      expect(place(sunDisc, earthDisc, { state, ring: ringAround(sunDisc, 63) }).state.cluster).toBe(false);
    });

    it("puts Earth's label below the Sun's when above the orbit would be under a panel", () => {
      // Above the orbit, Earth's label would span y 232–254; a panel, with its margin, reaches down to 240.
      const panel = { left: 300, top: 0, right: 500, bottom: 240 };
      const { sun, earth, state } = place(sunDisc, { x: 400, y: 260, r: 3 }, { ring: ringAround(sunDisc, 40), obstacles: [panel] });
      expect(state.clusterBelow).toBe(true);
      expect(sun).toMatchObject({ x: 400, y: 340 + 3 + 3 + 11 });
      expect(earth).toMatchObject({ x: 400, y: sun.y + 11 + 3 + 11 });
      expect(onPanel(earth, panel)).toBe(false);
    });

    it("brings Earth's label back above the orbit once a panel no longer covers that", () => {
      const panel = { left: 300, top: 0, right: 500, bottom: 240 };
      const state = fresh();
      const earthDisc = { x: 400, y: 260, r: 3 };
      expect(place(sunDisc, earthDisc, { state, ring: ringAround(sunDisc, 40), obstacles: [panel] }).state.clusterBelow).toBe(true);
      const { earth } = place(sunDisc, earthDisc, { state, ring: ringAround(sunDisc, 40) });
      expect(state.clusterBelow).toBe(false);
      expect(earth).toMatchObject({ x: 400, y: 260 - 3 - 3 - 11 });
    });

    it("keeps Earth's label above the orbit when below the Sun's label is under a panel too", () => {
      const panel = { left: 300, top: 0, right: 500, bottom: 240 };
      // Below the Sun's label, Earth's would span y 371–393.
      const low = { left: 300, top: 380, right: 500, bottom: 420 };
      const { earth, state } = place(sunDisc, { x: 400, y: 260, r: 3 }, { ring: ringAround(sunDisc, 40), obstacles: [panel, low] });
      expect(earth).toMatchObject({ x: 400, y: 260 - 3 - 3 - 11 });
      expect(state.clusterBelow).toBe(false);
    });

    it("keeps Earth's label above the orbit when below the Sun's label isn't inside the area either", () => {
      const panel = { left: 300, top: 0, right: 500, bottom: 240 };
      const { earth } = place(sunDisc, { x: 400, y: 260, r: 3 }, {
        ring: ringAround(sunDisc, 40),
        obstacles: [panel],
        area: { ...AREA, bottom: 380 },
      });
      expect(earth).toMatchObject({ x: 400, y: 260 - 3 - 3 - 11 });
    });

    it("isn't used when the orbit's outline isn't known", () => {
      expect(place(sunDisc, { x: 400, y: 340, r: 3 }, { ring: null }).state.cluster).toBe(false);
    });
  });

  it("steps Earth's label off the Sun's disc, straight up, when Earth passes in front of it", () => {
    const sunDisc = { x: 400, y: 300, r: 30 };
    const earthDisc = { x: 405, y: 310, r: 4 };
    const { sun, earth } = place(sunDisc, earthDisc);
    expect(earth).toMatchObject({ x: 405, y: 300 - 30 - 3 - 11 });
    expect(nearDisc(earth, sunDisc) || boxesOverlap(earth, sun) || nearDisc(earth, earthDisc)).toBe(false);
  });

  it("steps Earth's label off the Sun to a spot clear of a panel, rather than straight up under it", () => {
    const sunDisc = { x: 400, y: 300, r: 30 };
    const earthDisc = { x: 405, y: 310, r: 4 };
    // Straight up, Earth's label would span y 245–267; the panel, with its margin, reaches down to 250.
    const panel = { left: 300, top: 0, right: 500, bottom: 250 };
    const { sun, earth, state } = place(sunDisc, earthDisc, { obstacles: [panel] });
    expect(state.spot).toBeGreaterThanOrEqual(0);
    expect(earth.y).not.toBe(300 - 30 - 3 - 11);
    expect(onPanel(earth, panel)).toBe(false);
    expect(nearDisc(earth, sunDisc) || boxesOverlap(earth, sun) || nearDisc(earth, earthDisc)).toBe(false);
  });

  describe("when Earth's label steps off the Sun beside it", () => {
    // Earth is under the Sun's label, so Earth's label above Earth lands on the Sun's label;
    // there's no room below Earth, and the spots beside the Sun's label are nearest.
    const sunDisc = { x: 400, y: 300, r: 10 };
    const area = { ...AREA, bottom: 370 };
    // `aheadX` is where Earth will be at the moments ahead, 0.1 s apart.
    const at = (x: number, state: SunEarthLabelState, dt = 1, aheadX: number[] = []) =>
      place(sunDisc, { x, y: 345, r: 3 }, {
        state,
        area,
        dt,
        sunWidth: 30,
        earthWidth: 60,
        ahead: aheadX.map((ax, k) => ({ seconds: 0.1 * (k + 1), sun: sunDisc, earth: { x: ax, y: 345, r: 3 } })),
      });

    it("takes the nearer side, clear of everything", () => {
      const { sun, earth, state } = at(399, fresh());
      expect(state.cluster).toBe(false);
      expect(earth.x).toBeLessThan(sun.x - sun.width / 2);
      expect(nearDisc(earth, sunDisc) || boxesOverlap(earth, sun)).toBe(false);
    });

    it("keeps that side as Earth passes under the Sun, rather than hopping across", () => {
      const state = fresh();
      at(399, state);
      expect(at(401, state).earth.x).toBeLessThan(400);
    });

    it("changes sides once the other is nearer by more than half the label's height", () => {
      const state = fresh();
      at(399, state);
      expect(at(413, state).earth.x).toBeGreaterThan(400);
    });

    it("holds a side more firmly for its first 0.4 s, up to a label's height farther than the other", () => {
      // At x 408 the left spot is 56 px from Earth's place and the right one 40 px: 16 px more, between half
      // the label's height and all of it.
      const state = fresh();
      at(399, state, 0.1);
      expect(at(408, state, 0.1).earth.x).toBeLessThan(400);
      expect(at(408, state, 0.25).earth.x).toBeLessThan(400);
      expect(at(408, state, 0.1).earth.x).toBeGreaterThan(400);
    });

    it("holds its side through its first 0.4 s while that stays clear, however much nearer the other", () => {
      const state = fresh();
      at(399, state, 0.1);
      expect(at(430, state, 0.01).earth.x).toBeLessThan(400);
      expect(at(430, state, 0.4).earth.x).toBeGreaterThan(400);
    });

    it("keeps its side rather than change to the other while its own place will be clear in a moment", () => {
      const state = fresh();
      at(399, state, 0.1);
      // Past the first 0.4 s the right side is nearer, as above, but Earth is heading clear of the Sun's label.
      expect(at(430, state, 1, [450, 470, 490]).earth.x).toBeLessThan(400);
      expect(at(430, state, 1).earth.x).toBeGreaterThan(400);
    });

    it("goes back to its own place early only if that will stay clear", () => {
      const state = fresh();
      at(399, state, 0.1);
      // Its own place is clear now, but Earth is heading back under the Sun's label.
      expect(at(330, state, 1, [360, 390, 420]).state.spot).toBeGreaterThanOrEqual(0);
      expect(at(330, state, 0.01, [320, 310, 300]).state.spot).toBe(-1);
    });

    it("goes back to its own place once that's clear, after its first 0.4 s at a spot", () => {
      const state = fresh();
      at(399, state, 0.1);
      // Earth well to the left, clear of the Sun's label.
      expect(at(330, state, 0.01).state.spot).toBeGreaterThanOrEqual(0);
      const { earth } = at(330, state, 0.4);
      expect(earth).toMatchObject({ x: 330, y: 345 - 3 - 3 - 11 });
      expect(state.spot).toBe(-1);
    });
  });

  it("holds a far spot like a near one when nothing within reach of Earth is clear", () => {
    // Earth in front of a large Sun: every spot beside Earth is on the Sun's disc, and the nearest clear ones, either
    // side of the disc, are about as far as each other.
    const sunDisc = { x: 400, y: 200, r: 200 };
    const state = fresh();
    const sides = [398, 399, 400, 401, 402].map((x) => place(sunDisc, { x, y: 200, r: 3 }, { state, dt: 0.01 }).earth.x < 400);
    expect(state.spot).toBeGreaterThanOrEqual(0);
    expect(new Set(sides).size).toBe(1);
  });

  it("with no clear spot inside the area, leaves Earth's label where it was", () => {
    const sunDisc = { x: 400, y: 300, r: 30 };
    const earthDisc = { x: 405, y: 310, r: 4 };
    const tight = { left: 360, top: 260, right: 440, bottom: 340 };
    const { earth, state } = place(sunDisc, earthDisc, { area: tight });
    expect(earth).toMatchObject({ x: 405, y: 310 - 4 - 3 - 11 });
    expect(state.spot).toBe(-1);
  });

  it("only keeps the Sun's label off its disc when Earth's label is hidden", () => {
    const sunDisc = { x: 400, y: 300, r: 12 };
    const sun = label(400, 302, 40, 1);
    const earth = { ...label(400, 329, 50, 2), shown: false };
    const state = { cluster: true, clusterBelow: true, spot: 3, spotAge: 1, sunSpot: 0 };
    placeSunAndEarthLabels(sun, earth, sunDisc, { x: 400, y: 330, r: 3 }, ringAround(sunDisc, 30), AREA, state, 1, 3);
    expect(sun.y).toBe(300 + 12 + 3 + 11);
    expect(state).toEqual({ cluster: false, clusterBelow: false, spot: -1, spotAge: 0, sunSpot: -1 });
  });

  it("leaves both labels readable in a cluster, and fades a planet's over them, as the scene ranks them", () => {
    const sunDisc = { x: 400, y: 300, r: 5, priority: 1 };
    const earthDisc = { x: 402, y: 302, r: 1, priority: 2 };
    const { sun, earth } = place(sunDisc, earthDisc, { ring: ringAround(sunDisc, 3) });
    const mercury = { ...label(403, 296, 60, 0), depth: 0.1 };
    const boxes = [mercury, sun, earth];
    fadeOverlappingLabels(boxes, 2, [sunDisc, earthDisc]);
    expect([earth.faded, sun.faded, mercury.faded]).toEqual([false, false, true]);
    expect(boxes).toEqual([earth, sun, mercury]);
  });

  describe("when Earth passes under the Sun, over the Sun's label's own place", () => {
    const sunDisc = { x: 400, y: 300, r: 30, priority: 1 };
    // The Sun's label's own place is (400, 344), 40 × 22; above the Sun it's at (400, 256).
    const under = { x: 400, y: 345, r: 4, priority: 2 };
    const faded = (sun: LabelBox, earth: LabelBox, earthDisc: RankedDisc) => {
      fadeOverlappingLabels([sun, earth], 2, [sunDisc, earthDisc]);
      return [sun.faded, earth.faded];
    };

    it("steps the Sun's label to above the Sun, so neither label fades", () => {
      const { sun, earth, state } = place(sunDisc, under);
      expect(sun).toMatchObject({ x: 400, y: 300 - 30 - 3 - 11 });
      expect(state.sunSpot).toBe(0);
      expect(boxesOverlap(sun, earth) || nearDisc(sun, under) || nearDisc(earth, sunDisc)).toBe(false);
      expect(faded(sun, earth, under)).toEqual([false, false]);
    });

    it("keeps Earth's label off the place the Sun's label left", () => {
      // Earth is just below the Sun's label's place, so its own label, above it, would sit right on that place.
      const earthDisc = { x: 400, y: 360, r: 4, priority: 2 };
      const { sun, earth, state } = place(sunDisc, earthDisc);
      expect(state.sunSpot).toBe(0);
      expect(boxesOverlap(earth, label(400, 344, 40, 1))).toBe(false);
      expect(faded(sun, earth, earthDisc)).toEqual([false, false]);
    });

    it("moves along from straight above to clear a line it's given, taking the nearest place that does", () => {
      // A line leaving the top of the Sun's glow up and to the left, as the CMB's arrow does.
      const shaft = { x1: 392, y1: 271, x2: 340, y2: 80, r: 4 };
      const { sun, earth, state } = place(sunDisc, under, { avoid: [shaft] });
      expect(sun.y).toBe(256);
      expect(sun.x).toBeGreaterThan(400);
      expect(state.sunSpot).toBeGreaterThan(0);
      // 7 px clear of the line's start, at x 392, in steps of an eighth of the label's width.
      expect(sun.x - 20).toBeGreaterThanOrEqual(392 + 7);
      expect(sun.x - 20).toBeLessThan(392 + 7 + 5);
      expect(faded(sun, earth, under)).toEqual([false, false]);
    });

    it("moves along from straight above to clear a panel", () => {
      // Straight above, the Sun's label would span x 380–420 and y 245–267; the panel, with its margin, reaches 250.
      const panel = { left: 200, top: 0, right: 410, bottom: 250 };
      const { sun, state } = place(sunDisc, under, { obstacles: [panel] });
      expect(state.sunSpot).toBeGreaterThan(0);
      expect(sun.y).toBe(256);
      expect(onPanel(sun, panel)).toBe(false);
    });

    it("ignores a line that isn't on screen", () => {
      const { sun } = place(sunDisc, under, { avoid: [{ x1: 392, y1: 271, x2: 340, y2: 80, r: -1 }] });
      expect(sun.x).toBe(400);
    });

    it("goes left of the Sun when nowhere above is clear", () => {
      const wall = { x1: 300, y1: 256, x2: 500, y2: 256, r: 4 };
      const { sun, state } = place(sunDisc, under, { avoid: [wall] });
      expect(sun).toMatchObject({ x: 400 - 30 - 3 - 20, y: 300 });
      expect(state.sunSpot).toBeGreaterThan(0);
    });

    it("keeps off Earth's label where that sits above the Sun", () => {
      // Earth passes in front of the Sun's lower edge: its label goes above it, over the Sun... and steps straight up, off the Sun's disc.
      const earthDisc = { x: 400, y: 336, r: 4, priority: 2 };
      const { sun, earth } = place(sunDisc, earthDisc);
      expect(boxesOverlap(sun, earth)).toBe(false);
      expect(faded(sun, earth, earthDisc)).toEqual([false, false]);
    });

    it("takes a place clear of Earth's label rather than pushing it out of its own", () => {
      // A small Sun with Earth large in front of its lower half: Earth's label, above Earth, sits just where the
      // Sun's label would go, straight above the Sun, and is clear of everything there.
      const small = { x: 400, y: 300, r: 10, priority: 1 };
      const earthDisc = { x: 400, y: 304, r: 14, priority: 2 };
      const { sun, earth, state } = place(small, earthDisc);
      expect(earth).toMatchObject({ x: 400, y: 304 - 14 - 3 - 11 });
      expect(state.spot).toBe(-1);
      expect(state.sunSpot).toBeGreaterThan(0);
      expect(sun.y).toBe(earth.y);
      expect(boxesOverlap(sun, earth)).toBe(false);
    });

    it("keeps Earth's label, stepping off the Sun, off the Sun's label above it", () => {
      const state = fresh();
      place(sunDisc, under, { state, dt: 0.1 });
      // Earth now in front of the Sun: its label would step straight up, to where the Sun's label still is.
      const { sun, earth } = place(sunDisc, { x: 405, y: 310, r: 4 }, { state, dt: 0.1 });
      expect(sun).toMatchObject({ x: 400, y: 256 });
      expect(state.spot).toBeGreaterThanOrEqual(0);
      expect(boxesOverlap(sun, earth) || nearDisc(earth, sunDisc)).toBe(false);
    });

    it("stays above once Earth has passed, until Earth comes round to it there, then goes back below", () => {
      const state = fresh();
      place(sunDisc, under, { state });
      // Earth well clear of both places, on its way round.
      expect(place(sunDisc, { x: 500, y: 300, r: 4 }, { state }).sun).toMatchObject({ x: 400, y: 256 });
      expect(place(sunDisc, { x: 460, y: 240, r: 4 }, { state, dt: 30 }).sun).toMatchObject({ x: 400, y: 256 });
      // Earth's disc within 3 px of the label above the Sun.
      const above = { x: 400 + 20 + 2 + 4, y: 256, r: 4, priority: 2 };
      const { sun, earth } = place(sunDisc, above, { state });
      expect(sun).toMatchObject({ x: 400, y: 344 });
      expect(state.sunSpot).toBe(-1);
      expect(faded(sun, earth, above)).toEqual([false, false]);
      // And it stays below as Earth goes on.
      expect(place(sunDisc, { x: 460, y: 240, r: 4 }, { state }).sun.y).toBe(344);
    });

    it("says which side of the Sun each spot is on", () => {
      expect(sunSpotSide(-1)).toBe("below");
      expect(sunSpotSide(place(sunDisc, under).state.sunSpot)).toBe("above");
      const shifted = place(sunDisc, under, { avoid: [{ x1: 392, y1: 271, x2: 340, y2: 80, r: 4 }] }).state.sunSpot;
      expect(shifted).not.toBe(0);
      expect(sunSpotSide(shifted)).toBe("above");
      const left = place(sunDisc, under, { avoid: [{ x1: 300, y1: 256, x2: 500, y2: 256, r: 4 }] });
      expect(left.sun.y).toBe(300);
      expect(sunSpotSide(left.state.sunSpot)).toBe("left");
    });

    it("starts in its own place again when the caller clears its spot, as for a new view", () => {
      const state = fresh();
      place(sunDisc, under, { state });
      state.sunSpot = -1;
      expect(place(sunDisc, { x: 500, y: 300, r: 4 }, { state }).sun.y).toBe(344);
    });

    it("keeps its place above while that stays clear, and takes another when it doesn't", () => {
      const state = fresh();
      const shaft = { x1: 392, y1: 271, x2: 340, y2: 80, r: 4 };
      const shifted = place(sunDisc, under, { state, avoid: [shaft] }).sun.x;
      expect(place(sunDisc, { ...under, x: 398 }, { state }).sun.x).toBe(shifted);
      expect(place(sunDisc, { ...under, x: 398 }, { state, avoid: [{ ...shaft, x1: 420, x2: 420 }] }).sun.x).not.toBe(shifted);
    });

    it("with no clear spot inside the area, stays in its own place and fades under Earth", () => {
      const tight = { left: 360, top: 262, right: 440, bottom: 588 };
      const { sun, earth, state } = place(sunDisc, under, { area: tight });
      expect(sun).toMatchObject({ x: 400, y: 344 });
      expect(state.sunSpot).toBe(-1);
      expect(faded(sun, earth, under)).toEqual([true, false]);
    });

    it("leaves the cluster as it is", () => {
      const small = { x: 400, y: 300, r: 10 };
      const state = fresh();
      place(sunDisc, under, { state });
      const { sun } = place(small, { x: 400, y: 340, r: 3 }, { state, ring: ringAround(small, 40) });
      expect(sun).toMatchObject({ x: 400, y: 340 + 3 + 3 + 11 });
      expect(state).toMatchObject({ cluster: true, sunSpot: -1 });
    });
  });
});

describe("easeLabel", () => {
  const ease = (): LabelEase => ({ x: 0, y: 0, dx: 0, dy: 0, shown: false });
  const at = (x: number, y: number, shown = true): LabelBox => ({ x, y, width: 40, height: 20, depth: 0.5, shown, faded: false });

  it("follows its place exactly while the layout holds", () => {
    const e = ease();
    easeLabel(at(100, 80), 100, 100, e, false, 0.5);
    const box = at(130, 90);
    easeLabel(box, 130, 110, e, false, 0.5);
    expect(box).toMatchObject({ x: 130, y: 90 });
  });

  it("slides from where it was drawn after a jump, then settles", () => {
    const e = ease();
    easeLabel(at(100, 80), 100, 100, e, false, 0.5);
    // Now placed 40 px below its body instead of 20 above.
    const box = at(100, 140);
    easeLabel(box, 100, 100, e, true, 0.5);
    expect(box.y).toBe(110);
    const next = at(100, 140);
    easeLabel(next, 100, 100, e, false, 0.5);
    expect(next.y).toBe(125);
  });

  it("snaps when told to, when it was hidden, and for a jump too large to slide", () => {
    const snapped = ease();
    easeLabel(at(100, 80), 100, 100, snapped, false, 0.5);
    const a = at(100, 140);
    easeLabel(a, 100, 100, snapped, true, 0);
    expect(a.y).toBe(140);

    const hidden = ease();
    easeLabel(at(100, 80, false), 100, 100, hidden, false, 0.5);
    const b = at(100, 140);
    easeLabel(b, 100, 100, hidden, true, 0.5);
    expect(b.y).toBe(140);

    const far = ease();
    easeLabel(at(1e19, 80), 100, 100, far, false, 0.5);
    const c = at(100, 140);
    easeLabel(c, 100, 100, far, true, 0.5);
    expect(c).toMatchObject({ x: 100, y: 140 });

    const broken = ease();
    easeLabel(at(NaN, 80), 100, 100, broken, false, 0.5);
    const d = at(100, 140);
    easeLabel(d, 100, 100, broken, true, 0.5);
    expect(d).toMatchObject({ x: 100, y: 140 });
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
