import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLANETS } from "./bodies";
import type { Vec3 } from "./cameraFit";
import { ELEMENTS, orbitsAt, type EclipticVec } from "./ephemeris";
import { HORIZONS } from "./horizons.testing";
import {
  CIRCUMFERENCE_AU,
  MAX_ORBITS_PER_SECOND,
  EARTH_ORBIT_SEEN_PX,
  ORBIT_SEEN_SHARE,
  ORBIT_RADIUS_AU,
  RADIUS_UNITS,
  REST_YEARS_PER_SECOND,
  SIDEREAL_YEAR_DAYS,
  SWEEP_SECONDS,
  auToUnits,
} from "./constants";
import {
  advancePlayback,
  trailEnd,
  aphelionUnits,
  axialScale,
  axisExtension,
  bodyOffset,
  carryPhase,
  cappingBody,
  playbackRate,
  playbackSlowedFor,
  turnsAllowed,
  restAxisReach,
  eclipticDiscRadius,
  helixFrame,
  orbitOffset,
  perihelionSpeedUp,
  sceneOrbits,
  type SceneOrbits,
  sunSpeedKms,
  sunX,
} from "./physics";
import { orbitalPlane } from "./sky";
import {
  PRESETS,
  INITIAL_VIEW,
  describeScene,
  formatBodyLabel,
  formatDrawnDate,
  formatKms,
  formatPlaybackSpeed,
  helixInputsChanged,
  PLAYBACK_SPEEDS,
  stepPlaybackSpeed,
  sunAtRest,
  type ViewState,
} from "./view";

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const FRAMES = ["lsr", "galactic"] as const;
const MERCURY = PLANETS.find((p) => p.id === "mercury")!;
const orbitsIn = (frame: (typeof FRAMES)[number], epoch = INITIAL_VIEW.epoch): SceneOrbits => sceneOrbits(orbitalPlane(frame), orbitsAt(epoch));
/** Earth and Mercury (the fastest planet, on the most eccentric and most tilted orbit), with their periods. */
const BODIES: ["Earth" | "Mercury", "earth" | typeof MERCURY, number][] = [
  ["Earth", "earth", 1],
  ["Mercury", MERCURY, MERCURY.periodYr],
];

describe("presets", () => {
  it.each([
    ["galactic", 251.0],
    ["lsr", 19.5],
  ])("%s moves the Sun at ~%s km/s", (id, kms) => {
    const preset = PRESETS.find((p) => p.id === id)!;
    expect(sunSpeedKms(preset.pitchAU).toFixed(1)).toBe(kms.toFixed(1));
  });

  it("starts on the LSR preset, where the coils are visible", () => {
    const lsr = PRESETS.find((p) => p.id === "lsr")!;
    expect(INITIAL_VIEW.preset).toBe("lsr");
    expect(INITIAL_VIEW.pitchAU).toBe(lsr.pitchAU);
  });

  it("holds the Sun still at Heliocentric, keeping the last sky frame", () => {
    const heliocentric = PRESETS.find((p) => p.id === "heliocentric")!;
    expect(heliocentric.pitchAU).toBe(0);
    expect(heliocentric.skyFrame).toBeNull();
    expect(sunAtRest(heliocentric.pitchAU)).toBe(true);
    expect(PRESETS.filter((p) => sunAtRest(p.pitchAU))).toEqual([heliocentric]);
    expect(formatKms(sunSpeedKms(0))).toBe("0.0 km/s");
    expect(axialScale(0).toFixed(2)).toBe("0.00");
  });

  it("puts the galactic preset at ~251 km/s and 1.00× scale", () => {
    const galactic = PRESETS.find((p) => p.id === "galactic")!;
    expect(sunSpeedKms(galactic.pitchAU)).toBeCloseTo(251.0, 0);
    expect(axialScale(galactic.pitchAU).toFixed(2)).toBe("1.00");
  });
});

describe("helix geometry", () => {
  it("centres the visible helix on the origin", () => {
    const frame = helixFrame(4.11, 10);
    expect(sunX(frame, 0)).toBeCloseTo(-frame.totalLength / 2);
    expect(sunX(frame, 5)).toBeCloseTo(0);
    expect(sunX(frame, 10)).toBeCloseTo(frame.totalLength / 2);
  });

  it("uses one scale for the axis and the radius, so the drawn shape is true to scale", () => {
    const axisUnitsPerAU = helixFrame(1, 1).pitchUnits;
    expect(RADIUS_UNITS / ORBIT_RADIUS_AU).toBeCloseTo(axisUnitsPerAU, 12);

    const pitchAU = 4.11;
    const drawnCircumference = 2 * Math.PI * RADIUS_UNITS;
    const drawnAngle = Math.atan(helixFrame(pitchAU, 1).pitchUnits / drawnCircumference);
    expect(drawnAngle).toBeCloseTo(Math.atan(pitchAU / CIRCUMFERENCE_AU), 10);
  });

  it("returns a body to its start after one period", () => {
    const plane = orbitalPlane("lsr");
    const start = orbitOffset(plane, 5, 0, 11.862, 1.7);
    const end = orbitOffset(plane, 5, 11.862, 11.862, 1.7);
    for (let i = 0; i < 3; i++) expect(end[i]).toBeCloseTo(start[i]);
  });

  it("puts longitude 0 at the vernal equinox and 90° at the plane's v", () => {
    const plane = orbitalPlane("lsr");
    const start = orbitOffset(plane, 3, 0, 1);
    const quarter = orbitOffset(plane, 3, 0.25, 1);
    for (let i = 0; i < 3; i++) {
      expect(start[i]).toBeCloseTo(3 * plane.u[i]);
      expect(quarter[i]).toBeCloseTo(3 * plane.v[i]);
    }
  });
});

describe("bodyOffset", () => {
  const DEG = Math.PI / 180;
  /** A drawn offset turned back into ecliptic coordinates. */
  const toEcliptic = (o: Vec3, plane: ReturnType<typeof orbitalPlane>): EclipticVec => [dot(o, plane.u), dot(o, plane.v), dot(o, plane.normal)];
  const angle = (a: EclipticVec, b: EclipticVec) => Math.acos(Math.min(1, dot(a as Vec3, b as Vec3) / Math.hypot(...a) / Math.hypot(...b))) / DEG;

  for (const frame of FRAMES) {
    const plane = orbitalPlane(frame);
    for (const [date, bodies] of Object.entries(HORIZONS)) {
      it(`draws Earth and every planet within half a degree of Horizons for a century from ${date.slice(0, 10)} (${frame})`, () => {
        const orbits = orbitsIn(frame, Date.parse(date));
        for (const [id, rows] of Object.entries(bodies)) {
          const body = id === "earth" ? "earth" : PLANETS.find((p) => p.id === id)!;
          for (const [days, ...p] of rows) {
            const drawn = toEcliptic(bodyOffset(orbits, body, days / SIDEREAL_YEAR_DAYS), plane);
            expect(angle(drawn, p as EclipticVec), `${id} +${days} days`).toBeLessThan(0.5);
          }
        }
      });
    }
  }

  it("writes into the tuple it's given, so a frame allocates nothing", () => {
    const out: Vec3 = [0, 0, 0];
    const orbits = orbitsIn("lsr");
    for (const body of ["earth", MERCURY] as const) expect(bodyOffset(orbits, body, 0.7, out)).toBe(out);
  });
});

describe("the Sun at rest", () => {
  it.each([1, 2.5, 100])("keeps the Sun at the origin over a %s-year span", (span) => {
    const frame = helixFrame(0, span);
    expect(frame.totalLength).toBe(0);
    for (const years of [0, 0.3, span / 2, span]) expect(sunX(frame, years)).toBeCloseTo(0, 12);
  });

  it.each(BODIES)("closes %s's path into a ring: one period on, it's back where it started", (_, body, period) => {
    const orbits = orbitsIn("lsr");
    const frame = helixFrame(0, 2);
    const at = (years: number) => {
      const o = bodyOffset(orbits, body, years);
      return [o[0] + sunX(frame, years), o[1], o[2]];
    };
    const start = at(0.3);
    at(0.3 + period).forEach((v, i) => expect(v).toBeCloseTo(start[i], 9));
  });

  it("keeps the axis at its shortest", () => {
    expect(axisExtension(0)).toEqual({ extend: 5, arrowSize: 0.7 });
  });

  it("reaches the axis a little past the outermost orbit drawn, never shorter than its shortest", () => {
    expect(restAxisReach(INITIAL_VIEW)).toBe(5);
    const mars = aphelionUnits("mars", INITIAL_VIEW.epoch);
    expect(restAxisReach({ ...INITIAL_VIEW, showInnerPlanets: true })).toBeCloseTo(mars * 1.25);
    const neptune = aphelionUnits("neptune", INITIAL_VIEW.epoch);
    expect(restAxisReach({ ...INITIAL_VIEW, showOuterPlanets: true })).toBeCloseTo(neptune * 1.25);
  });

  it("makes the ecliptic's disc 19% wider than the farthest any body shown gets from the Sun", () => {
    const widerBy = (view: ViewState, radius: number) => eclipticDiscRadius(view) / radius;
    const neptune = aphelionUnits("neptune", INITIAL_VIEW.epoch);
    const earth = aphelionUnits("earth", INITIAL_VIEW.epoch);
    for (const [view, radius] of [
      [INITIAL_VIEW, earth],
      [{ ...INITIAL_VIEW, showInnerPlanets: true }, aphelionUnits("mars", INITIAL_VIEW.epoch)],
      [{ ...INITIAL_VIEW, showInnerPlanets: true, showOuterPlanets: true }, neptune],
    ] as const) {
      expect(widerBy(view, radius)).toBeCloseTo(1.19, 12);
    }
  });

  it("keeps the disc wider than every path drawn at rest, out to each aphelion", () => {
    for (const frame of FRAMES) {
      const view = { ...INITIAL_VIEW, pitchAU: 0, skyFrame: frame, showInnerPlanets: true, showOuterPlanets: true };
      const orbits = orbitsIn(frame);
      for (const body of ["earth", ...PLANETS] as const) {
        for (let i = 0; i < 360; i++) {
          const period = body === "earth" ? 1 : body.periodYr;
          expect(Math.hypot(...bodyOffset(orbits, body, (i / 360) * period))).toBeLessThan(eclipticDiscRadius(view) / 1.18);
        }
      }
    }
  });

  it("rebuilds the paths on coming to rest and on moving again", () => {
    const atRest = { ...INITIAL_VIEW, pitchAU: 0 };
    expect(helixInputsChanged(INITIAL_VIEW, atRest)).toBe(true);
    expect(helixInputsChanged(atRest, { ...atRest, pitchAU: 0.05 })).toBe(true);
  });

  it("rebuilds them when True Sizes changes, since the velocity arrows start at the Sun's edge, and it's off to begin with", () => {
    expect(INITIAL_VIEW.trueSize).toBe(false);
    expect(helixInputsChanged(INITIAL_VIEW, { ...INITIAL_VIEW, trueSize: true })).toBe(true);
  });
});

describe("orbits", () => {
  for (const frame of FRAMES) {
    const plane = orbitalPlane(frame);
    const orbits = orbitsIn(frame);

    it(`keeps Earth in the ecliptic (${frame})`, () => {
      for (let i = 0; i < 24; i++) expect(Math.abs(dot(bodyOffset(orbits, "earth", i / 24), plane.normal))).toBeLessThan(1e-5);
    });

    it.each(PLANETS.map((p) => [p.name, p] as const))(`keeps %s on an ellipse with the Sun at a focus, in a plane tilted by its inclination (${frame})`, (_, p) => {
      const [a, e, inc] = ELEMENTS[p.id].at2000;
      const samples = Array.from({ length: 72 }, (_, i) => bodyOffset(orbits, p, (i / 72) * p.periodYr));
      const distances = samples.map((o) => Math.hypot(...o));
      expect(Math.min(...distances) / auToUnits(a * (1 - e))).toBeCloseTo(1, 3);
      expect(Math.max(...distances) / auToUnits(a * (1 + e))).toBeCloseTo(1, 3);
      // Every sample lies in one plane through the Sun, whose normal is tilted from the ecliptic's by the orbit's inclination.
      const normal = cross(samples[0], samples[18]);
      const unit = normal.map((n) => n / Math.hypot(...normal)) as Vec3;
      for (const o of samples) expect(dot(o, unit) / Math.hypot(...o)).toBeCloseTo(0, 9);
      expect((Math.acos(dot(unit, plane.normal)) * 180) / Math.PI).toBeCloseTo(inc, 1);
    });

    it.each(BODIES)(`sends %s round prograde, anticlockwise seen from ecliptic north (${frame})`, (_, body, period) => {
      for (let i = 0; i < 8; i++) {
        const years = (i / 8) * period;
        const r = bodyOffset(orbits, body, years);
        const ahead = bodyOffset(orbits, body, years + period / 1000);
        const spin = cross(r, ahead);
        expect(dot(spin, plane.normal) / Math.hypot(...spin)).toBeGreaterThan(0.99);
      }
    });
  }

  it("centres Earth's orbit where its centre says, off the Sun", () => {
    const orbits = orbitsIn("lsr");
    for (let i = 0; i < 24; i++) {
      const o = bodyOffset(orbits, "earth", i / 24);
      const fromCentre = Math.hypot(o[0] - orbits.earth.centre[0], o[1] - orbits.earth.centre[1], o[2] - orbits.earth.centre[2]);
      expect(Math.abs(fromCentre - RADIUS_UNITS)).toBeLessThan(0.01);
    }
  });

  it("rebuilds the paths when the epoch changes, so they start where the bodies were then", () => {
    expect(helixInputsChanged(INITIAL_VIEW, { ...INITIAL_VIEW, epoch: Date.UTC(2026, 10, 29) })).toBe(true);
  });

  it("rebuilds the paths when only the sky frame changes, so a preset re-tilts them", () => {
    expect(helixInputsChanged(INITIAL_VIEW, { ...INITIAL_VIEW, skyFrame: "galactic" })).toBe(true);
    expect(helixInputsChanged(INITIAL_VIEW, { ...INITIAL_VIEW, isPlaying: false, preset: null })).toBe(false);
  });
});

describe("playback", () => {
  const earthOnly = { ...INITIAL_VIEW, showInnerPlanets: false, showOuterPlanets: false };
  const mercury = PLANETS.find((p) => p.id === "mercury")!;
  const mercuryTurnYr = mercury.periodYr / perihelionSpeedUp(ELEMENTS.mercury.at2000[1]);

  it.each([1, 2, 29])("sweeps a %s-year span in SWEEP_SECONDS while Earth turns slowly enough", (spanYears) => {
    expect(advancePlayback(0, SWEEP_SECONDS / 2, { ...earthOnly, spanYears })).toBeCloseTo(spanYears / 2);
  });

  it("wraps back to the start of the span", () => {
    expect(advancePlayback(9, SWEEP_SECONDS * 0.2, { ...earthOnly, spanYears: 10 })).toBeCloseTo(1);
  });

  it("leaves the default span's speed alone, even with the inner planets shown", () => {
    expect(playbackRate({ ...INITIAL_VIEW, showInnerPlanets: true })).toBeCloseTo(INITIAL_VIEW.spanYears / SWEEP_SECONDS);
    expect(playbackSlowedFor({ ...INITIAL_VIEW, showInnerPlanets: true })).toBeNull();
  });

  it.each([
    ["Earth", earthOnly, 1 / perihelionSpeedUp(ELEMENTS.earth.at2000[1])],
    ["Mercury", { ...earthOnly, showInnerPlanets: true }, mercuryTurnYr],
  ])("slows a 100-year span so %s turns at most MAX_ORBITS_PER_SECOND, even at its fastest", (name, view, turnYr) => {
    expect(cappingBody(view)).toMatchObject({ name, turnYr });
    const rate = playbackRate({ ...view, spanYears: 100 });
    expect(rate).toBeLessThan(100 / SWEEP_SECONDS);
    expect(rate / turnYr).toBeCloseTo(MAX_ORBITS_PER_SECOND);
    expect(playbackSlowedFor({ ...view, spanYears: 100 })).toBe(name);
  });

  it.each([
    ["Earth", "earth", earthOnly],
    ["Mercury", mercury, { ...earthOnly, showInnerPlanets: true }],
    ["Mars", PLANETS.find((p) => p.id === "mars")!, { ...earthOnly, showInnerPlanets: true }],
  ] as const)("keeps %s under MAX_ORBITS_PER_SECOND as drawn, at perihelion too", (_, body, view) => {
    const orbits = orbitsIn("lsr");
    const plane = orbitalPlane("lsr");
    const rate = playbackRate({ ...view, spanYears: 100 });
    const period = body === "earth" ? 1 : body.periodYr;
    const dt = period / 20000;
    let fastest = 0;
    for (let i = 0; i < 2000; i++) {
      const years = (i / 2000) * period;
      const a = bodyOffset(orbits, body, years);
      const b = bodyOffset(orbits, body, years + dt);
      const turned = Math.atan2(dot(cross(a, b), plane.normal) / Math.hypot(...a) / Math.hypot(...b), dot(a, b) / Math.hypot(...a) / Math.hypot(...b));
      fastest = Math.max(fastest, turned / dt);
    }
    // Turns a second, at its fastest.
    expect((fastest * rate) / (2 * Math.PI)).toBeLessThanOrEqual(MAX_ORBITS_PER_SECOND * 1.001);
  });

  it("says playback is slowed only once the cap applies, allowing for Earth's speed at perihelion", () => {
    expect(playbackSlowedFor({ ...earthOnly, spanYears: 29 })).toBeNull();
    expect(playbackSlowedFor({ ...earthOnly, spanYears: 29.5 })).toBe("Earth");
  });

  it("isn't slowed by the outer planets, which all turn slower than Earth", () => {
    expect(cappingBody({ ...earthOnly, showOuterPlanets: true }).name).toBe("Earth");
  });

  it.each([1, 2, 100])("with the Sun at rest, runs at a year every 5 s past the end of a %s-year span", (spanYears) => {
    expect(REST_YEARS_PER_SECOND).toBe(0.2);
    expect(advancePlayback(spanYears - 0.1, 5, { ...earthOnly, pitchAU: 0, spanYears })).toBeCloseTo(spanYears + 0.9);
  });

  it("with the Sun at rest, plays at REST_YEARS_PER_SECOND even with the inner planets shown, which keeps it under the cap", () => {
    expect(playbackRate({ ...earthOnly, pitchAU: 0, showInnerPlanets: true })).toBe(REST_YEARS_PER_SECOND);
    expect(playbackSlowedFor({ ...earthOnly, pitchAU: 0, showInnerPlanets: true })).toBeNull();
    expect(REST_YEARS_PER_SECOND / mercuryTurnYr).toBeLessThanOrEqual(MAX_ORBITS_PER_SECOND);
  });

  it.each([0.25, 0.5, 2, 4])("advances the phase at %s× the usual rate", (playbackSpeed) => {
    const view = { ...earthOnly, spanYears: 2 };
    expect(advancePlayback(0, 1, { ...view, playbackSpeed })).toBeCloseTo(advancePlayback(0, 1, view) * playbackSpeed);
    expect(playbackSlowedFor({ ...view, playbackSpeed })).toBeNull();
  });

  it("scales the Sun-at-rest rate too", () => {
    expect(playbackRate({ ...earthOnly, pitchAU: 0, playbackSpeed: 0.5 })).toBeCloseTo(REST_YEARS_PER_SECOND / 2);
  });

  it("slows what 1× plays even when the cap holds it", () => {
    const capped = { ...earthOnly, showInnerPlanets: true, spanYears: 100 };
    expect(playbackRate({ ...capped, playbackSpeed: 0.25 })).toBeCloseTo(playbackRate(capped) / 4);
    expect(playbackSlowedFor({ ...capped, playbackSpeed: 0.25 })).toBe("Mercury");
  });

  it("stops a faster speed at the cap, and says which body holds it there", () => {
    const view = { ...earthOnly, showInnerPlanets: true, spanYears: 2 };
    expect(playbackSlowedFor(view)).toBeNull();
    // 2× is still under Mercury's cap.
    expect(playbackSlowedFor({ ...view, playbackSpeed: 2 })).toBeNull();
    expect(playbackRate({ ...view, playbackSpeed: 2 })).toBeCloseTo(playbackRate(view) * 2);
    const rate = playbackRate({ ...view, playbackSpeed: 4 });
    expect(rate).toBeLessThan(playbackRate(view) * 4);
    expect(rate / mercuryTurnYr).toBeCloseTo(MAX_ORBITS_PER_SECOND);
    expect(playbackSlowedFor({ ...view, playbackSpeed: 4 })).toBe("Mercury");
  });

  describe("with how wide the orbits are drawn", () => {
    const inner = { ...earthOnly, showInnerPlanets: true, spanYears: 100 };
    const long100 = { ...earthOnly, spanYears: 100 };
    const mercuryUnits = 2 * auToUnits(ELEMENTS.mercury.at2000[0]);
    // Widths in pixels as in a view 800 px tall, where the planets' threshold is 32 px.
    const HEIGHT = 800;
    const ORBIT_SEEN_PX = ORBIT_SEEN_SHARE * HEIGHT;
    /** A view `viewHeight` tall in which a world unit covers `px` pixels. */
    const unitPx = (px: number, viewHeight = HEIGHT) => ({ unitShare: px / viewHeight, viewHeight });
    /** The scale that draws Mercury's orbit `px` wide in the 800 px view. */
    const drawn = (px: number) => unitPx(px / mercuryUnits);

    it.each([ORBIT_SEEN_PX, ORBIT_SEEN_PX * 10])("holds Mercury to MAX_ORBITS_PER_SECOND where its orbit is %s px wide, as with no width given", (px) => {
      expect(playbackRate(inner, drawn(px))).toBeCloseTo(playbackRate(inner), 12);
      expect(playbackSlowedFor(inner, drawn(px))).toBe("Mercury");
    });

    it("lets a body on a narrower orbit turn faster in proportion, so it crosses the screen no faster", () => {
      expect(turnsAllowed(ORBIT_SEEN_SHARE, ORBIT_SEEN_SHARE)).toBe(MAX_ORBITS_PER_SECOND);
      expect(turnsAllowed(ORBIT_SEEN_SHARE / 4, ORBIT_SEEN_SHARE)).toBeCloseTo(MAX_ORBITS_PER_SECOND * 4);
      for (const share of [0.001, 0.005, ORBIT_SEEN_SHARE / 2]) expect(turnsAllowed(share, ORBIT_SEEN_SHARE) * share).toBeCloseTo(MAX_ORBITS_PER_SECOND * ORBIT_SEEN_SHARE);
      expect(playbackRate({ ...inner, spanYears: 30 }, drawn(ORBIT_SEEN_PX / 4)) / mercuryTurnYr).toBeCloseTo(MAX_ORBITS_PER_SECOND * 4);
    });

    it("plays at the speed chosen once every orbit is too narrow to hold it back, and says so", () => {
      expect(playbackRate(inner, drawn(0.1))).toBeCloseTo(100 / SWEEP_SECONDS);
      expect(playbackSlowedFor(inner, drawn(0.1))).toBeNull();
      expect(playbackRate({ ...inner, playbackSpeed: 4 }, drawn(0.02))).toBeCloseTo(400 / SWEEP_SECONDS);
    });

    it("never holds playback back for bodies that aren't on screen (a scale of 0)", () => {
      expect(turnsAllowed(0, ORBIT_SEEN_SHARE)).toBe(Infinity);
      expect(playbackRate(inner, unitPx(0))).toBeCloseTo(100 / SWEEP_SECONDS);
      expect(playbackSlowedFor(inner, unitPx(0))).toBeNull();
    });

    it("holds Earth, for its label, to MAX_ORBITS_PER_SECOND down to EARTH_ORBIT_SEEN_PX, well below the planets' width", () => {
      const earthUnits = 2 * auToUnits(ELEMENTS.earth.at2000[0]);
      const earthTurnYr = 1 / perihelionSpeedUp(ELEMENTS.earth.at2000[1]);
      const long = { ...earthOnly, spanYears: 100 };
      for (const px of [EARTH_ORBIT_SEEN_PX, 6, 12, ORBIT_SEEN_PX, 300]) {
        expect(playbackRate(long, unitPx(px / earthUnits)) / earthTurnYr).toBeCloseTo(MAX_ORBITS_PER_SECOND);
        expect(playbackSlowedFor(long, unitPx(px / earthUnits))).toBe("Earth");
      }
      expect(playbackRate(long, unitPx(EARTH_ORBIT_SEEN_PX / 2 / earthUnits)) / earthTurnYr).toBeCloseTo(MAX_ORBITS_PER_SECOND * 2);
      expect(playbackSlowedFor(long, unitPx(1 / earthUnits))).toBeNull();
    });

    it("goes by pixels for Earth and by the share of the view's height for a planet, whatever the view's size", () => {
      const earthUnits = 2 * auToUnits(ELEMENTS.earth.at2000[0]);
      const long = { ...earthOnly, spanYears: 100 };
      // Earth's orbit 3 px wide, under its 4 px, in a small view and a large one: the same rate.
      expect(playbackRate(long, unitPx(3 / earthUnits, 600))).toBe(playbackRate(long, unitPx(3 / earthUnits, 2400)));
      expect(playbackRate(long, unitPx(3 / earthUnits, 600))).toBeGreaterThan(playbackRate(long));
      // Mercury's orbit a hundredth of the view's height, in both: the same rate, though it's 6 px wide in one and 24 in the other.
      const mercuryOnly = (viewHeight: number) => cappingBody(inner, { unitShare: 0.01 / mercuryUnits, viewHeight });
      expect(mercuryOnly(600).name).toBe("Mercury");
      expect(mercuryOnly(2400).maxRate).toBe(mercuryOnly(600).maxRate);
      expect(mercuryOnly(600).maxRate / mercuryTurnYr).toBeCloseTo(MAX_ORBITS_PER_SECOND * 4);
    });

    it("is slowed for Mercury where its orbit is drawn wide, and for Earth once Mercury's is narrow enough to turn faster", () => {
      expect(cappingBody(inner, drawn(200)).name).toBe("Mercury");
      expect(cappingBody(inner, drawn(ORBIT_SEEN_PX)).name).toBe("Mercury");
      // Mercury's orbit 4 px wide: it may turn 24 times a second, and Earth, on a 10 px loop, still only 3.
      expect(cappingBody(inner, drawn(4)).name).toBe("Earth");
      expect(playbackSlowedFor(inner, drawn(4))).toBe("Earth");
      for (const px of [0.5, 5, 20, 200]) expect(cappingBody(earthOnly, drawn(px)).name).toBe("Earth");
    });

    it("isn't slowed for an outer planet, even where its orbit is drawn wide and Earth's narrow", () => {
      const jupiterUnits = 2 * auToUnits(ELEMENTS.jupiter.at2000[0]);
      const outer = { ...earthOnly, showOuterPlanets: true, spanYears: 100 };
      for (const px of [ORBIT_SEEN_PX / 2, ORBIT_SEEN_PX, ORBIT_SEEN_PX * 4]) {
        expect(cappingBody(outer, unitPx(px / jupiterUnits)).name).toBe("Earth");
        expect(playbackRate(outer, unitPx(px / jupiterUnits))).toBe(playbackRate(long100, unitPx(px / jupiterUnits)));
      }
    });

    it("says playback is slowed at a slower speed too, wherever 1× is held at the cap", () => {
      // A 10-year span: 1 year a second at 1×, over Mercury's cap; a quarter of that is under it, but ¼× plays a quarter of the capped rate.
      const view = { ...earthOnly, showInnerPlanets: true, spanYears: 10 };
      for (const scale of [undefined, drawn(ORBIT_SEEN_PX), drawn(ORBIT_SEEN_PX * 0.9)]) {
        expect(playbackSlowedFor(view, scale)).toBe("Mercury");
        for (const playbackSpeed of [0.25, 0.5]) {
          expect(playbackRate({ ...view, playbackSpeed }, scale)).toBeLessThan((10 / SWEEP_SECONDS) * playbackSpeed);
          expect(playbackSlowedFor({ ...view, playbackSpeed }, scale)).toBe("Mercury");
        }
      }
      // Where the orbits are narrow enough that 1× runs free, so does ¼×, and there's no note.
      expect(playbackSlowedFor({ ...view, playbackSpeed: 0.25 }, drawn(1))).toBeNull();
    });

    it("never plays slower for a width than without one, nor faster as the orbits widen", () => {
      let last = Infinity;
      for (let px = 0.25; px < 500; px *= 1.3) {
        const rate = playbackRate(inner, drawn(px));
        expect(rate).toBeGreaterThanOrEqual(playbackRate(inner));
        expect(rate).toBeLessThanOrEqual(last);
        last = rate;
      }
    });

    it("with the Sun at rest, lets 4× run past Mercury's full cap only where its orbit is drawn narrow", () => {
      const rest = { ...earthOnly, pitchAU: 0, showInnerPlanets: true, playbackSpeed: 4 };
      expect(playbackRate(rest, drawn(ORBIT_SEEN_PX)) / mercuryTurnYr).toBeCloseTo(MAX_ORBITS_PER_SECOND);
      expect(playbackRate(rest, drawn(ORBIT_SEEN_PX / 4))).toBeCloseTo(REST_YEARS_PER_SECOND * 4);
      expect(advancePlayback(1, 1, rest, drawn(ORBIT_SEEN_PX / 4))).toBeCloseTo(1 + REST_YEARS_PER_SECOND * 4);
    });
  });

  it("doesn't rebuild the paths or move the phase when only the playback speed changes", () => {
    expect(helixInputsChanged(INITIAL_VIEW, { ...INITIAL_VIEW, playbackSpeed: 4 })).toBe(false);
    const faster: ViewState = { ...INITIAL_VIEW, playbackSpeed: 4 };
    expect(carryPhase(1.3, faster)).toBe(1.3);
  });

  it("keeps the date drawn when the span grows, or shrinks but still reaches it", () => {
    expect(carryPhase(1.5, { pitchAU: 4.11, spanYears: 10 })).toBe(1.5);
    expect(carryPhase(1.5, { pitchAU: 4.11, spanYears: 2 })).toBe(1.5);
  });

  it("goes back to today when the span no longer reaches the date", () => {
    expect(carryPhase(7.3, { pitchAU: 4.11, spanYears: 2 })).toBe(0);
    expect(carryPhase(2, { pitchAU: 4.11, spanYears: 2 })).toBe(0);
  });

  it("carries the phase on unchanged as the Sun stops, and through a span change at rest", () => {
    expect(carryPhase(1.9, { pitchAU: 0, spanYears: 2 })).toBe(1.9);
    expect(carryPhase(7.3, { pitchAU: 0, spanYears: 2 })).toBe(7.3);
  });

  it("goes back to today once the Sun moves again, if the span doesn't reach the date", () => {
    expect(carryPhase(7.3, { pitchAU: 0.05, spanYears: 2 })).toBe(0);
    expect(carryPhase(1.3, { pitchAU: 0.05, spanYears: 2 })).toBe(1.3);
  });
});

describe("labels", () => {
  it.each([
    [true, false, "☉"],
    [false, true, "Sun"],
    [true, true, "☉ Sun"],
    [false, false, ""],
  ])("symbols=%s names=%s → %j", (showSymbols, showNames, expected) => {
    expect(formatBodyLabel({ ...INITIAL_VIEW, showSymbols, showNames }, "☉", "Sun")).toBe(expected);
  });
});

describe("playback speeds", () => {
  it("offers ¼× to 4×, starting at 1×", () => {
    expect(PLAYBACK_SPEEDS.map(formatPlaybackSpeed)).toEqual(["¼×", "½×", "1×", "2×", "4×"]);
    expect(INITIAL_VIEW.playbackSpeed).toBe(1);
  });

  it("steps up and down, staying at the ends", () => {
    expect(stepPlaybackSpeed(1, 1)).toBe(2);
    expect(stepPlaybackSpeed(1, -1)).toBe(0.5);
    expect(stepPlaybackSpeed(4, 1)).toBe(4);
    expect(stepPlaybackSpeed(0.25, -1)).toBe(0.25);
  });

  it("goes round to the other end when wrapping", () => {
    expect(stepPlaybackSpeed(4, 1, true)).toBe(0.25);
    expect(stepPlaybackSpeed(0.25, -1, true)).toBe(4);
    expect(stepPlaybackSpeed(2, 1, true)).toBe(4);
  });
});

describe("formatDrawnDate", () => {
  const zone = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = "America/Los_Angeles";
  });
  afterAll(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  it("shows the viewer's own date, not UTC's", () => {
    // 05:00 UTC on 30 Nov is 21:00 on 29 Nov in Los Angeles.
    expect(formatDrawnDate(Date.UTC(2026, 10, 30, 5), 0)).toBe("29 Nov 2026");
  });

  it("pads the day, so the date is always 11 characters", () => {
    expect(formatDrawnDate(Date.UTC(2026, 11, 1, 20), 0)).toBe("01 Dec 2026");
  });

  it("adds the years drawn to the epoch, in sidereal years", () => {
    expect(formatDrawnDate(Date.UTC(2026, 10, 29, 20), 1)).toBe("29 Nov 2027");
    expect(formatDrawnDate(Date.UTC(2026, 10, 29, 20), 0.5)).toBe("31 May 2027");
  });
});

describe("formatKms", () => {
  it.each([
    [251.04, "251 km/s"],
    [100, "100 km/s"],
    [94.83, "94.8 km/s"],
    [19.48, "19.5 km/s"],
  ])("%s → %s", (kms, expected) => {
    expect(formatKms(kms)).toBe(expected);
  });
});

describe("describeScene", () => {
  it("names Earth alone by default", () => {
    expect(describeScene(INITIAL_VIEW)).toBe("Helical path of Earth around the Sun’s straight path, over 2 years");
  });

  it("says year for a one-year span", () => {
    expect(describeScene({ ...INITIAL_VIEW, spanYears: 1 })).toBe(
      "Helical path of Earth around the Sun’s straight path, over 1 year",
    );
  });

  it("lists every body shown", () => {
    const view = { ...INITIAL_VIEW, showInnerPlanets: true };
    expect(describeScene(view)).toBe(
      "Helical paths of Earth, Mercury, Venus and Mars around the Sun’s straight path, over 2 years",
    );
  });

  it("says when the bodies are drawn at their real sizes, moving and at rest", () => {
    const sizes = ", with the Sun and planets drawn at their real sizes";
    expect(describeScene({ ...INITIAL_VIEW, trueSize: true })).toBe(`Helical path of Earth around the Sun’s straight path, over 2 years${sizes}`);
    expect(describeScene({ ...INITIAL_VIEW, trueSize: true, pitchAU: 0, showVelocities: true })).toBe(
      `Orbit of Earth around the Sun, which is held still${sizes}. ${arrows}`,
    );
  });

  const arrows = "Arrows from the Sun show its motion relative to nearby stars, the galaxy, the Local Group and the cosmic microwave background.";
  it.each([
    [INITIAL_VIEW, "Orbit of Earth around the Sun, which is held still"],
    [{ ...INITIAL_VIEW, showVelocities: true }, `Orbit of Earth around the Sun, which is held still. ${arrows}`],
    [
      { ...INITIAL_VIEW, showOuterPlanets: true, showVelocities: true },
      `Orbits of Earth, Jupiter, Saturn, Uranus and Neptune around the Sun, which is held still. ${arrows}`,
    ],
  ])("describes closed orbits, not helices, and the Sun's velocity arrows when shown, with the Sun at rest", (view, expected) => {
    expect(describeScene({ ...view, pitchAU: 0 })).toBe(expected);
  });
});

describe("trailEnd", () => {
  it("draws a path while the Sun moves up to its body, cutting short the segment it's on so nothing reaches ahead", () => {
    expect(trailEnd(0, 2, 360, false)).toEqual({ count: 0, partial: -1 });
    expect(trailEnd(0.001, 2, 360, false)).toEqual({ count: 1, partial: 0 });
    expect(trailEnd(1, 2, 360, false)).toEqual({ count: 180, partial: -1 });
    expect(trailEnd(1.003, 2, 360, false)).toEqual({ count: 181, partial: 180 });
    expect(trailEnd(1.999, 2, 360, false)).toEqual({ count: 360, partial: 359 });
  });

  it("writes into the span it's given, which the scene reuses every frame", () => {
    const out = { count: 7, partial: 3 };
    expect(trailEnd(1.003, 2, 360, false, out)).toBe(out);
    expect(out).toEqual({ count: 181, partial: 180 });
    trailEnd(0.5, 1, 360, true, out);
    expect(out).toEqual({ count: 360, partial: -1 });
  });

  it("draws the whole orbit with the Sun at rest, wherever playback is", () => {
    expect(trailEnd(0, 1, 360, true)).toEqual({ count: 360, partial: -1 });
    expect(trailEnd(-1.8, 1, 360, true)).toEqual({ count: 360, partial: -1 });
    expect(trailEnd(57, 1, 360, true)).toEqual({ count: 360, partial: -1 });
  });
});

describe("carryPhase from before the span's start", () => {
  it("goes back to today for a moving Sun, as a date past the span does", () => {
    expect(carryPhase(-1.1, { pitchAU: 4.11, spanYears: 2 })).toBe(0);
    expect(carryPhase(-1.1, { pitchAU: 0, spanYears: 2 })).toBe(-1.1);
  });
});

describe("trailEnd at the span's edges", () => {
  it("draws none before the span's start and no more than the path past its end", () => {
    expect(trailEnd(-1, 2, 360, false)).toEqual({ count: 0, partial: -1 });
    expect(trailEnd(2.5, 2, 360, false)).toEqual({ count: 360, partial: -1 });
  });
});
