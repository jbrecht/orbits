import { describe, expect, it } from "vitest";
import type { Vec3 } from "./cameraFit";
import {
  HOLD_RATE,
  INTRO_END_SPAN_YEARS,
  INTRO_SPAN_YEARS,
  INTRO_TIMES,
  LABEL_SECONDS,
  OUTRO_SECONDS,
  SUBTITLE_TEXT,
  introAt,
  introEndView,
  introView,
  lookFrom,
  outroAt,
  type SubtitleId,
} from "./intro";
import { formatKms, INITIAL_VIEW, PRESETS, sunAtRest } from "./view";
import { DEFAULT_ANGLES } from "./scene/OrbitCameraController";
import { apexOf, blendedVelocity, blendForPitch, orbitalPlane, SOLAR_APEX, turnShare } from "./sky";
import { carryPhase, playbackRate, sunSpeedKms } from "./physics";

const LSR = PRESETS.find((p) => p.id === "lsr")!.pitchAU;
const GALACTIC = PRESETS.find((p) => p.id === "galactic")!.pitchAU;
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const expectSameDirection = (a: Vec3, b: Vec3) => expect(dot(a, b)).toBeCloseTo(1, 9);
/** Every 20 ms through the intro and into its hold. */
const STEPS = Array.from({ length: 5400 }, (_, i) => i * 0.02);
const ACT_SECONDS = INTRO_TIMES.hold - INTRO_TIMES.galaxy;

describe("the intro's opening", () => {
  it("starts paused, Face-on onto the Sun at rest, framing every planet, with the first subtitle", () => {
    const f = introAt(1);
    expect(f.pitchAU).toBe(0);
    expect(f.isPlaying).toBe(false);
    expect(f.zoom).toBe(1);
    expect(f.subtitle).toBe("picture");
    expectSameDirection(introAt(0).look, orbitalPlane("lsr").normal);
    expect(introView(INITIAL_VIEW, f)).toMatchObject({ showInnerPlanets: true, showOuterPlanets: true, showMoon: false, showVelocities: false });
  });

  it("closes in on the inner planets as it swings round to nearby stars", () => {
    expect(introAt(INTRO_TIMES.turn[0]).zoom).toBe(1);
    expect(introAt(INTRO_TIMES.turn[1]).zoom).toBe(0);
    expect(introAt(INTRO_TIMES.outer - 0.01).zoom).toBe(0);
  });

  it("plays from 3 s, reaching today's date just as the Sun starts moving", () => {
    expect(introAt(INTRO_TIMES.play - 0.01).isPlaying).toBe(false);
    expect(introAt(INTRO_TIMES.play).isPlaying).toBe(true);
    expect(introAt(INTRO_TIMES.move - 1e-9).phase).toBeCloseTo(0, 6);
    expect(introAt(INTRO_TIMES.move).phase).toBe(0);
    expect(introAt(INTRO_TIMES.move - 1e-9).pitchAU).toBe(0);
    expect(introAt(INTRO_TIMES.move + 0.1).pitchAU).toBeGreaterThan(0);
  });

  it("swings to the Angled view at nearby stars, crossing the orbits edge-on halfway through the swing", () => {
    expectSameDirection(introAt(INTRO_TIMES.turn[1]).look, lookFrom(DEFAULT_ANGLES.lsr));
    const normal = orbitalPlane("lsr").normal;
    const crossing = STEPS.find((t) => dot(introAt(t).look, normal) < 0)!;
    expect(crossing).toBeCloseTo((INTRO_TIMES.turn[0] + INTRO_TIMES.turn[1]) / 2, 1);
  });

  it("fades the ecliptic's disc out before the Sun moves, and the axis in after", () => {
    expect(introAt(INTRO_TIMES.discFade[0]).discFade).toBe(1);
    expect(introAt(INTRO_TIMES.move - 0.05).discFade).toBe(0);
    expect(introAt(INTRO_TIMES.move).axisFade).toBe(0);
    expect(introAt(INTRO_TIMES.axisFade[1]).axisFade).toBe(1);
    expect(introAt(INTRO_TIMES.apexLabel - 0.01).apexLabel).toBe(0);
    expect(introAt(INTRO_TIMES.apexLabel + 1).apexLabel).toBe(1);
  });

  it("shows labels for each shot's first seconds only, then fades them out", () => {
    expect(introAt(0).labels).toBe(1);
    expect(introAt(LABEL_SECONDS - 0.01).labels).toBe(1);
    expect(introAt(LABEL_SECONDS + 2).labels).toBe(0);
    expect(introAt(INTRO_TIMES.turn[1] + 1).labels).toBe(1);
    expect(introAt(INTRO_TIMES.turn[1] + LABEL_SECONDS + 2).labels).toBe(0);
    expect(introAt(INTRO_TIMES.apexLabel + LABEL_SECONDS + 2).apexLabel).toBe(0);
    // Each shot shows them for the same few seconds: no more than a quarter of the intro.
    const shown = STEPS.filter((t) => t < INTRO_TIMES.hold && introAt(t).labels > 0).length;
    expect(shown / STEPS.filter((t) => t < INTRO_TIMES.hold).length).toBeLessThan(0.25);
  });
});

describe("the Sun's speed through the intro", () => {
  it("reaches each preset's speed exactly, and never slows on the way", () => {
    expect(introAt(INTRO_TIMES.lsrRamp[1]).pitchAU).toBe(LSR);
    expect(introAt(INTRO_TIMES.galacticRamp[0]).pitchAU).toBe(LSR);
    expect(introAt(INTRO_TIMES.galacticRamp[1]).pitchAU).toBe(GALACTIC);
    let last = 0;
    for (const t of STEPS) {
      expect(introAt(t).pitchAU).toBeGreaterThanOrEqual(last);
      last = introAt(t).pitchAU;
    }
  });

  it("turns toward Cygnus as it speeds up round the galaxy, heading where the blend of the two velocities at its speed heads", () => {
    for (let t = INTRO_TIMES.galacticRamp[0] + 0.1; t < INTRO_TIMES.galacticRamp[1]; t += 0.5) {
      const f = introAt(t);
      expect(typeof f.sky).not.toBe("string");
      expectSameDirection(apexOf(f.sky), blendedVelocity(blendForPitch(f.pitchAU)).apex);
      // The arrow's label would name the wrong place mid-turn.
      expect(f.apexLabel).toBe(0);
    }
    expect(introAt(INTRO_TIMES.galacticRamp[1]).sky).toBe("galactic");
    expect(introAt(INTRO_TIMES.galacticRamp[1] + 1).apexLabel).toBe(1);
  });

  it("turns steadily: the share of the turn made only grows over the ramp", () => {
    let last = 0;
    for (let t = INTRO_TIMES.galacticRamp[0]; t <= INTRO_TIMES.galacticRamp[1]; t += 0.05) {
      const share = turnShare(apexOf(introAt(t).sky));
      expect(share).toBeGreaterThanOrEqual(last - 1e-12);
      last = share;
    }
    expect(last).toBeCloseTo(1, 9);
  });

  it("ends the turn on the galaxy's Angled view, and keeps the camera off the Sun's path while it turns", () => {
    for (let t = INTRO_TIMES.turn[1]; t <= INTRO_TIMES.galacticRamp[1]; t += 0.25) {
      // From the side, not along the path, where the helices would be end-on.
      expect(Math.abs(introAt(t).look[0])).toBeLessThan(Math.cos((45 * Math.PI) / 180));
    }
    expectSameDirection(introAt(INTRO_TIMES.galacticRamp[1]).look, lookFrom(DEFAULT_ANGLES.galactic));
  });
});

describe("where the bodies are through the intro", () => {
  it("starts the span over only as one act gives way to the next, never partway through one", () => {
    const actStarts = [INTRO_TIMES.outer, INTRO_TIMES.galaxy, INTRO_TIMES.hold, INTRO_TIMES.hold + ACT_SECONDS, INTRO_TIMES.hold + 2 * ACT_SECONDS];
    for (let i = 1; i < STEPS.length; i++) {
      const [before, now] = [introAt(STEPS[i - 1]), introAt(STEPS[i])];
      if (!sunAtRest(now.pitchAU)) expect(now.phase).toBeLessThan(now.spanYears);
      if (now.phase < before.phase) expect(actStarts.some((t) => STEPS[i - 1] < t && t <= STEPS[i] + 1e-9)).toBe(true);
    }
  });

  it("grows the span from 2 to 50 years while the camera pulls back to the outer planets", () => {
    expect(introAt(INTRO_TIMES.outer - 0.01)).toMatchObject({ spanYears: INTRO_SPAN_YEARS, zoom: 0 });
    expect(introAt(INTRO_TIMES.spanGrowth[1])).toMatchObject({ spanYears: INTRO_END_SPAN_YEARS });
    expect(introAt(INTRO_TIMES.zoomOut[1]).zoom).toBe(1);
  });

  it("frames only what's been traced from the galaxy's act on", () => {
    expect(introAt(INTRO_TIMES.galaxy - 0.01).track).toBe(false);
    expect(introAt(INTRO_TIMES.galaxy).track).toBe(true);
    expect(introAt(INTRO_TIMES.hold + 5).track).toBe(true);
  });

  it("sweeps the galaxy's act at the rate it holds at", () => {
    const t = INTRO_TIMES.hold + 3;
    expect(introAt(t + 1).phase - introAt(t).phase).toBeCloseTo(HOLD_RATE, 9);
  });
});

describe("the intro's subtitles", () => {
  it("shows each once, in order, with a gap between, and then the choice", () => {
    const order: SubtitleId[] = [];
    let last: SubtitleId | null = null;
    for (const t of STEPS) {
      const { subtitle } = introAt(t);
      if (subtitle && subtitle !== last) {
        // Each fades out before the next fades in.
        expect(last).toBeNull();
        order.push(subtitle);
      }
      last = subtitle;
    }
    expect(order).toEqual(["picture", "notStill", "nearbyStars", "outerPlanets", "galaxy"]);
    expect(introAt(INTRO_TIMES.choice - 0.01).choice).toBe(false);
    expect(introAt(INTRO_TIMES.choice).choice).toBe(true);
  });

  it("gives the presets' speeds as the help does", () => {
    const unbroken = (s: string) => s.replace(" ", "\u00a0");
    expect(SUBTITLE_TEXT.nearbyStars).toContain(unbroken(formatKms(sunSpeedKms(LSR))));
    expect(SUBTITLE_TEXT.galaxy).toContain(unbroken(formatKms(sunSpeedKms(GALACTIC))));
    expect(SUBTITLE_TEXT.outerPlanets).toContain("165 years");
  });
});

describe("the outro", () => {
  const endRate = playbackRate(introEndView(INITIAL_VIEW));

  it("brings the Sun back to nearby stars, turning with it, tracing the span afresh at the app's rate", () => {
    const start = outroAt(0, endRate);
    expect(start).toMatchObject({ pitchAU: GALACTIC, sky: "galactic", phase: 0, labels: 0, showControls: false, done: false });
    expectSameDirection(start.look, lookFrom(DEFAULT_ANGLES.galactic));
    expect(outroAt(2, endRate).phase - outroAt(1, endRate).phase).toBeCloseTo(endRate, 9);
    const end = outroAt(OUTRO_SECONDS - 1e-9, endRate);
    expect(end).toMatchObject({ pitchAU: LSR, sky: "lsr", skyFrame: "lsr", showControls: true });
    expectSameDirection(end.look, lookFrom(DEFAULT_ANGLES.lsr));
    expect(outroAt(OUTRO_SECONDS, endRate).done).toBe(true);
  });

  it("never reaches the end of the span it hands over, so playback doesn't start over as control passes", () => {
    for (let s = 0; s <= OUTRO_SECONDS; s += 0.05) expect(outroAt(s, endRate).phase).toBeLessThan(INTRO_SPAN_YEARS);
  });

  it("brings the controls and labels back only in its last second", () => {
    expect(outroAt(OUTRO_SECONDS - 1.01, endRate)).toMatchObject({ showControls: false, labels: 0 });
    expect(outroAt(OUTRO_SECONDS - 0.01, endRate).labels).toBeGreaterThan(0.99);
  });

  it("hands over a view the scene needn't rebuild: the outro's last, with every planet over 2 years", () => {
    const end = introEndView({ ...INITIAL_VIEW, showMoon: true, showVelocities: true, pitchAU: 0 });
    expect(end).toMatchObject({
      pitchAU: LSR,
      preset: "lsr",
      skyFrame: "lsr",
      spanYears: INTRO_SPAN_YEARS,
      showMoon: false,
      showInnerPlanets: true,
      showOuterPlanets: true,
      showVelocities: false,
    });
    expect(SOLAR_APEX.lsr).toEqual(apexOf(outroAt(OUTRO_SECONDS, 0.5).sky));
  });
});

describe("handing over to the page", () => {
  it("never leaves the page before the span's start or past its end, whenever the intro is skipped", () => {
    const end = introEndView(INITIAL_VIEW);
    for (const t of STEPS) {
      const phase = carryPhase(introAt(t).phase, end);
      expect(phase).toBeGreaterThanOrEqual(0);
      expect(phase).toBeLessThan(end.spanYears);
    }
  });
});
