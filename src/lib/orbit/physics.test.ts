import { describe, expect, it } from "vitest";
import { PLANETS } from "./bodies";
import type { Vec3 } from "./cameraFit";
import {
  CIRCUMFERENCE_AU,
  MAX_ORBITS_PER_SECOND,
  MOON_PERIOD_YR,
  MOON_VISUAL_RADIUS_UNITS,
  ORBIT_RADIUS_AU,
  RADIUS_UNITS,
  REST_YEARS_PER_SECOND,
  SWEEP_SECONDS,
  auToUnits,
} from "./constants";
import {
  advancePlayback,
  axialScale,
  axisExtension,
  carryPhase,
  fastestBody,
  playbackRate,
  playbackSlowedFor,
  restAxisReach,
  eclipticDiscRadius,
  helixFrame,
  orbitOffset,
  rescalePhase,
  sunSpeedKms,
  sunX,
} from "./physics";
import { orbitalPlane } from "./sky";
import {
  PRESETS,
  INITIAL_VIEW,
  describeScene,
  formatBodyLabel,
  formatElapsed,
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
/** Earth, Mercury (the fastest planet) and the Moon around Earth: radius, period and phase. */
const BODIES: [string, number, number, number][] = [
  ["Earth", RADIUS_UNITS, 1, 0],
  ["Mercury", auToUnits(PLANETS[0].radiusAU), PLANETS[0].periodYr, PLANETS[0].phaseOffset],
  ["the Moon", MOON_VISUAL_RADIUS_UNITS, MOON_PERIOD_YR, 0],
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

  it("starts Earth toward the vernal equinox and reaches the plane's v a quarter of a year later", () => {
    const plane = orbitalPlane("lsr");
    const start = orbitOffset(plane, 3, 0, 1);
    const quarter = orbitOffset(plane, 3, 0.25, 1);
    for (let i = 0; i < 3; i++) {
      expect(start[i]).toBeCloseTo(3 * plane.u[i]);
      expect(quarter[i]).toBeCloseTo(3 * plane.v[i]);
    }
  });
});

describe("the Sun at rest", () => {
  it.each([1, 2.5, 100])("keeps the Sun at the origin over a %s-year span", (span) => {
    const frame = helixFrame(0, span);
    expect(frame.totalLength).toBe(0);
    for (const years of [0, 0.3, span / 2, span]) expect(sunX(frame, years)).toBeCloseTo(0, 12);
  });

  it.each(BODIES.filter(([name]) => name !== "the Moon"))("closes %s's path into a ring: one period on, it's back where it started", (_, radius, period, phase) => {
    const plane = orbitalPlane("lsr");
    const frame = helixFrame(0, 2);
    const at = (years: number) => {
      const o = orbitOffset(plane, radius, years, period, phase);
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
    const mars = auToUnits(PLANETS.find((p) => p.id === "mars")!.radiusAU);
    expect(restAxisReach({ ...INITIAL_VIEW, showInnerPlanets: true })).toBeCloseTo(mars * 1.25);
    const neptune = auToUnits(PLANETS.find((p) => p.id === "neptune")!.radiusAU);
    expect(restAxisReach({ ...INITIAL_VIEW, showOuterPlanets: true })).toBeCloseTo(neptune * 1.25);
  });

  it("makes the ecliptic's disc 19% wider than the outermost orbit shown, the Moon's included", () => {
    const widerBy = (view: ViewState, radius: number) => eclipticDiscRadius(view) / radius;
    const neptune = auToUnits(PLANETS.find((p) => p.id === "neptune")!.radiusAU);
    for (const [view, radius] of [
      [INITIAL_VIEW, RADIUS_UNITS],
      [{ ...INITIAL_VIEW, showMoon: true }, RADIUS_UNITS + MOON_VISUAL_RADIUS_UNITS],
      [{ ...INITIAL_VIEW, showMoon: true, showInnerPlanets: true, showOuterPlanets: true }, neptune],
    ] as const) {
      expect(widerBy(view, radius)).toBeCloseTo(1.19, 12);
    }
  });

  it("rebuilds the paths on coming to rest and on moving again", () => {
    const atRest = { ...INITIAL_VIEW, pitchAU: 0 };
    expect(helixInputsChanged(INITIAL_VIEW, atRest)).toBe(true);
    expect(helixInputsChanged(atRest, { ...atRest, pitchAU: 0.05 })).toBe(true);
  });
});

describe("orbits in the ecliptic", () => {
  for (const frame of FRAMES) {
    const plane = orbitalPlane(frame);
    it.each(BODIES)(`keeps %s in the ecliptic, at its radius (${frame})`, (_, radius, period, phase) => {
      for (let i = 0; i < 24; i++) {
        const offset = orbitOffset(plane, radius, (i / 24) * 3 * period, period, phase);
        expect(dot(offset, plane.normal)).toBeCloseTo(0, 10);
        expect(Math.hypot(...offset)).toBeCloseTo(radius, 10);
      }
    });

    it.each(BODIES)(`sends %s round prograde, anticlockwise seen from ecliptic north (${frame})`, (_, radius, period, phase) => {
      for (let i = 0; i < 8; i++) {
        const years = (i / 8) * period;
        const r = orbitOffset(plane, radius, years, period, phase);
        const ahead = orbitOffset(plane, radius, years + period / 1000, period, phase);
        const spin = cross(r, ahead);
        expect(dot(spin, plane.normal) / Math.hypot(...spin)).toBeGreaterThan(0.999);
      }
    });
  }

  it("rebuilds the paths when only the sky frame changes, so a preset re-tilts them", () => {
    expect(helixInputsChanged(INITIAL_VIEW, { ...INITIAL_VIEW, skyFrame: "galactic" })).toBe(true);
    expect(helixInputsChanged(INITIAL_VIEW, { ...INITIAL_VIEW, isPlaying: false, preset: null })).toBe(false);
  });
});

describe("playback", () => {
  const earthOnly = { ...INITIAL_VIEW, showMoon: false, showInnerPlanets: false, showOuterPlanets: false };
  const mercury = PLANETS.find((p) => p.id === "mercury")!;

  it.each([1, 2, 30])("sweeps a %s-year span in SWEEP_SECONDS while Earth turns slowly enough", (spanYears) => {
    expect(advancePlayback(0, SWEEP_SECONDS / 2, { ...earthOnly, spanYears })).toBeCloseTo(spanYears / 2);
  });

  it("wraps back to the start of the span", () => {
    expect(advancePlayback(9, SWEEP_SECONDS * 0.2, { ...earthOnly, spanYears: 10 })).toBeCloseTo(1);
  });

  it("leaves the default span's speed alone, even with the Moon shown", () => {
    expect(playbackRate({ ...INITIAL_VIEW, showMoon: true })).toBeCloseTo(INITIAL_VIEW.spanYears / SWEEP_SECONDS);
    expect(playbackSlowedFor({ ...INITIAL_VIEW, showMoon: true })).toBeNull();
  });

  it.each([
    ["Earth", earthOnly, 1],
    ["Mercury", { ...earthOnly, showInnerPlanets: true }, mercury.periodYr],
    ["the Moon", { ...earthOnly, showInnerPlanets: true, showMoon: true }, MOON_PERIOD_YR],
  ])("slows a 100-year span so %s turns at most MAX_ORBITS_PER_SECOND", (name, view, periodYr) => {
    expect(fastestBody(view)).toMatchObject({ name, periodYr });
    const rate = playbackRate({ ...view, spanYears: 100 });
    expect(rate).toBeLessThan(100 / SWEEP_SECONDS);
    expect(rate / periodYr).toBeCloseTo(MAX_ORBITS_PER_SECOND);
    expect(playbackSlowedFor({ ...view, spanYears: 100 })).toBe(name);
  });

  it("says playback is slowed only once the cap applies", () => {
    expect(playbackSlowedFor({ ...earthOnly, spanYears: 30 })).toBeNull();
    expect(playbackSlowedFor({ ...earthOnly, spanYears: 30.5 })).toBe("Earth");
  });

  it("isn't slowed by the outer planets, which all turn slower than Earth", () => {
    expect(fastestBody({ ...earthOnly, showOuterPlanets: true }).name).toBe("Earth");
  });

  it.each([1, 2, 100])("with the Sun at rest, runs at a year every 5 s past the end of a %s-year span", (spanYears) => {
    expect(REST_YEARS_PER_SECOND).toBe(0.2);
    expect(advancePlayback(spanYears - 0.1, 5, { ...earthOnly, pitchAU: 0, spanYears })).toBeCloseTo(spanYears + 0.9);
  });

  it("with the Sun at rest, plays at REST_YEARS_PER_SECOND even with the Moon shown, which keeps it under the cap", () => {
    expect(playbackRate({ ...earthOnly, pitchAU: 0, showMoon: true })).toBe(REST_YEARS_PER_SECOND);
    expect(playbackSlowedFor({ ...earthOnly, pitchAU: 0, showMoon: true })).toBeNull();
    expect(REST_YEARS_PER_SECOND / MOON_PERIOD_YR).toBeLessThanOrEqual(MAX_ORBITS_PER_SECOND);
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
    const capped = { ...earthOnly, showMoon: true, spanYears: 100 };
    expect(playbackRate({ ...capped, playbackSpeed: 0.25 })).toBeCloseTo(playbackRate(capped) / 4);
    expect(playbackSlowedFor({ ...capped, playbackSpeed: 0.25 })).toBe("the Moon");
  });

  it("stops a faster speed at the cap, and says which body holds it there", () => {
    const view = { ...earthOnly, showMoon: true, spanYears: 2 };
    expect(playbackSlowedFor(view)).toBeNull();
    const rate = playbackRate({ ...view, playbackSpeed: 4 });
    expect(rate).toBeLessThan(playbackRate(view) * 4);
    expect(rate / MOON_PERIOD_YR).toBeCloseTo(MAX_ORBITS_PER_SECOND);
    expect(playbackSlowedFor({ ...view, playbackSpeed: 4 })).toBe("the Moon");
  });

  it("doesn't rebuild the paths or move the phase when only the playback speed changes", () => {
    expect(helixInputsChanged(INITIAL_VIEW, { ...INITIAL_VIEW, playbackSpeed: 4 })).toBe(false);
    const faster: ViewState = { ...INITIAL_VIEW, playbackSpeed: 4 };
    expect(carryPhase(1.3, INITIAL_VIEW, faster)).toBe(1.3);
  });

  it("keeps relative progress when the span changes", () => {
    expect(rescalePhase(0.5, 2, 10)).toBe(2.5);
    expect(carryPhase(0.5, { pitchAU: 4.11, spanYears: 2 }, { pitchAU: 4.11, spanYears: 10 })).toBe(2.5);
  });

  it("carries the phase on unchanged as the Sun stops, and through a span change at rest", () => {
    expect(carryPhase(1.9, { pitchAU: 4.11, spanYears: 2 }, { pitchAU: 0, spanYears: 2 })).toBe(1.9);
    expect(carryPhase(7.3, { pitchAU: 0, spanYears: 10 }, { pitchAU: 0, spanYears: 2 })).toBe(7.3);
  });

  it("folds the phase back into the span once the Sun moves again", () => {
    expect(carryPhase(7.3, { pitchAU: 0, spanYears: 2 }, { pitchAU: 0.05, spanYears: 2 })).toBeCloseTo(1.3);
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

describe("formatElapsed", () => {
  it("shows years to one decimal", () => {
    expect(formatElapsed(0.35)).toBe("t = 0.3 yrs");
    expect(formatElapsed(12)).toBe("t = 12.0 yrs");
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
    const view = { ...INITIAL_VIEW, showMoon: true, showInnerPlanets: true };
    expect(describeScene(view)).toBe(
      "Helical paths of Earth, the Moon, Mercury, Venus and Mars around the Sun’s straight path, over 2 years",
    );
  });

  const arrows = "Arrows from the Sun show its motion relative to nearby stars, the galaxy, the Local Group and the cosmic microwave background.";
  it.each([
    [INITIAL_VIEW, `Orbit of Earth around the Sun, which is held still. ${arrows}`],
    [
      { ...INITIAL_VIEW, showMoon: true, showOuterPlanets: true },
      `Orbits of Earth, Jupiter, Saturn, Uranus and Neptune around the Sun, which is held still, with the Moon going round Earth. ${arrows}`,
    ],
  ])("describes closed orbits, not helices, and the Sun's velocity arrows, with the Sun at rest", (view, expected) => {
    expect(describeScene({ ...view, pitchAU: 0 })).toBe(expected);
  });
});
