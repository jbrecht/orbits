import { describe, expect, it } from "vitest";
import type { Vec3 } from "./cameraFit";
import {
  INTRO_END_SPAN_YEARS,
  INTRO_SPAN_YEARS,
  INTRO_TIMES,
  LABEL_SECONDS,
  OUTRO_SECONDS,
  SUBTITLE_TEXT,
  NO_FADES,
  introAt,
  introEndView,
  introFades,
  labelFade,
  outroFades,
  introView,
  lookFrom,
  outroAt,
  outroView,
  cameraMove,
  type SubtitleId,
} from "./intro";
import { formatKms, helixInputsChanged, INITIAL_VIEW, PRESETS, sunAtRest } from "./view";
import { DEFAULT_ANGLES } from "./scene/OrbitCameraController";
import { apexOf, blendedVelocity, blendForPitch, orbitalPlane, SOLAR_APEX, turnShare } from "./sky";
import { carryPhase, playbackRate, playbackSlowedFor, sunSpeedKms } from "./physics";

const LSR = PRESETS.find((p) => p.id === "lsr")!.pitchAU;
const GALACTIC = PRESETS.find((p) => p.id === "galactic")!.pitchAU;
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const expectSameDirection = (a: Vec3, b: Vec3) => expect(dot(a, b)).toBeCloseTo(1, 9);
/** Every 20 ms through the intro and on past the choice, where it stops. */
const STEPS = Array.from({ length: 5000 }, (_, i) => i * 0.02);

describe("the intro's opening", () => {
  it("starts paused, Face-on onto the Sun at rest, framing every planet, with the first subtitle", () => {
    const f = introAt(1);
    expect(f.pitchAU).toBe(0);
    expect(f.isPlaying).toBe(false);
    expect(f.zoom).toBe(1);
    expect(f.subtitle).toBe("picture");
    expectSameDirection(introAt(0).look, orbitalPlane("lsr").normal);
    expect(introView(INITIAL_VIEW, f)).toMatchObject({ showInnerPlanets: true, showOuterPlanets: true, showVelocities: false });
    // Its subtitles say the bodies are drawn far larger than they are, so it never draws them at true size.
    expect(introView({ ...INITIAL_VIEW, trueSize: true, showVelocities: true }, f)).toMatchObject({ trueSize: false, showVelocities: false });
  });

  it("closes in on the inner planets once the first shot's labels fade, still Face-on, and the rest of the way through the swing", () => {
    expect(introAt(INTRO_TIMES.closeIn[0]).zoom).toBe(1);
    const beforeSwing = introAt(INTRO_TIMES.turn[0]).zoom;
    expect(beforeSwing).toBeGreaterThan(0);
    expect(beforeSwing).toBeLessThan(0.5);
    expectSameDirection(introAt(INTRO_TIMES.turn[0]).look, orbitalPlane("lsr").normal);
    expect(introAt(INTRO_TIMES.turn[1]).zoom).toBe(0);
    expect(introAt(INTRO_TIMES.outer - 0.01).zoom).toBe(0);
  });

  it("fades the outer planets out as the swing begins, and back in as the outer planets' act starts", () => {
    expect(introAt(INTRO_TIMES.outerFadeOut[0])).toMatchObject({ outerFade: 1, showOuterPlanets: true });
    expect(introAt(INTRO_TIMES.outerFadeOut[1])).toMatchObject({ outerFade: 0, showOuterPlanets: false });
    expect(introAt(INTRO_TIMES.move + 5)).toMatchObject({ outerFade: 0, showOuterPlanets: false });
    expect(introAt(INTRO_TIMES.outerFadeIn[1])).toMatchObject({ outerFade: 1, showOuterPlanets: true });
  });

  it("keeps Mercury, Venus and Mars until the outer planets' act, then fades them out for good", () => {
    expect(introAt(INTRO_TIMES.innerFadeOut[0])).toMatchObject({ innerFade: 1, showInnerPlanets: true });
    for (const t of STEPS.filter((t) => t < INTRO_TIMES.innerFadeOut[0])) expect(introAt(t).innerFade).toBe(1);
    expect(introAt(INTRO_TIMES.innerFadeOut[1])).toMatchObject({ innerFade: 0, showInnerPlanets: false });
    for (const t of STEPS.filter((t) => t >= INTRO_TIMES.innerFadeOut[1])) expect(introAt(t).showInnerPlanets).toBe(false);
    expect(introView(INITIAL_VIEW, introAt(INTRO_TIMES.galaxy))).toMatchObject({ showInnerPlanets: false, showOuterPlanets: true });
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
  });

  it("shows labels for the first seconds of the two shots before the Sun moves, and never once it does", () => {
    expect(introAt(0).labels).toBe(1);
    expect(introAt(LABEL_SECONDS - 0.01).labels).toBe(1);
    expect(introAt(LABEL_SECONDS + 2).labels).toBe(0);
    // Readable for two seconds before the Sun moves.
    for (const t of [INTRO_TIMES.move - 2.5, INTRO_TIMES.move - 1]) expect(introAt(t).labels).toBe(1);
    for (const t of STEPS.filter((t) => t >= INTRO_TIMES.move)) expect(introAt(t).labels).toBe(0);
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
    }
    expect(introAt(INTRO_TIMES.galacticRamp[1]).sky).toBe("galactic");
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
    const actStarts = [INTRO_TIMES.outer, INTRO_TIMES.galaxy];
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
  });

  it("stops at the choice, with the trail nearly full, rather than going round again", () => {
    const atChoice = introAt(INTRO_TIMES.choice);
    expect(atChoice.isPlaying).toBe(false);
    expect(introAt(INTRO_TIMES.choice + 30)).toEqual(atChoice);
    expect(atChoice.phase / atChoice.spanYears).toBeGreaterThan(0.9);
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
    expect(order).toEqual(["picture", "sizes", "notStill", "nearbyStars", "outerPlanets", "galaxy"]);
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

describe("what the intro fades", () => {
  it("fades nothing outside it", () => {
    expect(Object.values(NO_FADES).every((v) => v === 1)).toBe(true);
    for (const kind of ["apex", "velocity", "body"] as const) {
      for (const group of ["inner", "outer", null] as const) expect(labelFade(kind, group, NO_FADES)).toBe(1);
    }
  });

  it("takes each fade from the timeline, and never shows the arrow's label during it", () => {
    for (const t of STEPS) {
      const f = introAt(t);
      expect(introFades(f)).toEqual({ disc: f.discFade, axis: f.axisFade, labels: f.labels, apex: 0, inner: f.innerFade, outer: f.outerFade });
    }
  });

  it("keeps the disc out and the axis in through the outro, bringing the arrow's label back with the others", () => {
    const endRate = playbackRate(introEndView(INITIAL_VIEW));
    for (let s = 0; s <= OUTRO_SECONDS; s += 0.05) {
      const o = outroAt(s, endRate);
      expect(outroFades(o)).toEqual({ disc: 0, axis: 1, labels: o.labels, apex: o.labels, inner: o.innerFade, outer: o.outerFade });
    }
  });

  it("fades a planet's label with its group, the Sun's and Earth's with the labels alone, and velocity labels never", () => {
    const fades = { ...NO_FADES, labels: 0.5, apex: 0.25, inner: 0.4, outer: 0.8 };
    expect(labelFade("body", "inner", fades)).toBeCloseTo(0.2, 9);
    expect(labelFade("body", "outer", fades)).toBeCloseTo(0.4, 9);
    expect(labelFade("body", null, fades)).toBe(0.5);
    expect(labelFade("apex", null, fades)).toBe(0.25);
    expect(labelFade("velocity", null, fades)).toBe(1);
  });
});

describe("the outro", () => {
  const endRate = playbackRate(introEndView(INITIAL_VIEW));

  it("hands over a view playback isn't slowed for, so its rate is the app's however wide the scene then draws the orbits", () => {
    const end = introEndView(INITIAL_VIEW);
    expect(playbackSlowedFor(end)).toBeNull();
    for (const unitShare of [0, 0.00001, 0.001, 0.1, 10]) for (const viewHeight of [600, 2400]) expect(playbackRate(end, { unitShare, viewHeight })).toBe(endRate);
  });

  it("brings the Sun back to nearby stars, turning with it, tracing the span afresh at the app's rate", () => {
    const start = outroAt(0, endRate);
    expect(start).toMatchObject({ pitchAU: GALACTIC, sky: "galactic", phase: 0, labels: 0, showControls: false });
    expectSameDirection(start.look, lookFrom(DEFAULT_ANGLES.galactic));
    expect(outroAt(2, endRate).phase - outroAt(1, endRate).phase).toBeCloseTo(endRate, 9);
    const end = outroAt(OUTRO_SECONDS - 1e-9, endRate);
    expect(end).toMatchObject({ pitchAU: LSR, sky: "lsr", skyFrame: "lsr", showControls: true });
    expectSameDirection(end.look, lookFrom(DEFAULT_ANGLES.lsr));
  });

  it("never reaches the end of the span it hands over, so playback doesn't start over as control passes", () => {
    for (let s = 0; s <= OUTRO_SECONDS; s += 0.05) expect(outroAt(s, endRate).phase).toBeLessThan(INTRO_SPAN_YEARS);
    // Even at a rate that would sweep the span in two seconds.
    expect(outroAt(OUTRO_SECONDS - 0.1, 1).phase).toBeLessThan(INTRO_SPAN_YEARS);
  });

  it("fades the outer planets out and closes in on the inner ones, ending on the view it hands over", () => {
    const base = INITIAL_VIEW;
    expect(outroAt(0, endRate)).toMatchObject({ outerFade: 1, innerFade: 0, showInnerPlanets: false, zoom: 1 });
    // The inner planets come back only once the outer ones have gone.
    expect(outroAt(OUTRO_SECONDS - 3, endRate)).toMatchObject({ outerFade: 0, innerFade: 0, showInnerPlanets: false });
    const last = outroAt(OUTRO_SECONDS, endRate);
    expect(last).toMatchObject({ outerFade: 0, showOuterPlanets: false, innerFade: 1, showInnerPlanets: true });
    expect(last.zoom).toBeCloseTo(0, 6);
    // The scene draws this frame last, so it doesn't rebuild the paths as the page's view takes over.
    expect(helixInputsChanged(outroView(base, last), introEndView(base))).toBe(false);
    // Like the intro, the outro draws the enlarged sizes whatever the page's view says.
    expect(outroView({ ...base, trueSize: true }, last).trueSize).toBe(false);
  });

  it("brings the controls and labels back only in its last second", () => {
    expect(outroAt(OUTRO_SECONDS - 1.01, endRate)).toMatchObject({ showControls: false, labels: 0 });
    expect(outroAt(OUTRO_SECONDS - 0.01, endRate).labels).toBeGreaterThan(0.99);
  });

  it("hands over a view the scene needn't rebuild: the outro's last, with every planet over 2 years", () => {
    const end = introEndView({ ...INITIAL_VIEW, showVelocities: true, pitchAU: 0 });
    expect(end).toMatchObject({
      pitchAU: LSR,
      preset: "lsr",
      skyFrame: "lsr",
      spanYears: INTRO_SPAN_YEARS,
      showInnerPlanets: true,
      showOuterPlanets: false,
      showVelocities: false,
    });
    expect(SOLAR_APEX.lsr).toEqual(apexOf(outroAt(OUTRO_SECONDS, 0.5).sky));
  });
});

describe("how the intro's camera moves", () => {
  it("cuts when playback starts the span over, glides when the Sun starts moving, and otherwise follows", () => {
    expect(cameraMove(false, false, 47, 0)).toBe("cut");
    expect(cameraMove(true, false, 0, 0)).toBe("glide");
    expect(cameraMove(false, false, 1, 1.01)).toBe("follow");
    // At rest the date runs on, from before today: that's no restart.
    expect(cameraMove(true, true, -1.8, -1.79)).toBe("follow");
  });

  it("cuts only where the intro's acts start over", () => {
    const cuts: number[] = [];
    for (let i = 1; i < STEPS.length; i++) {
      const [a, b] = [introAt(STEPS[i - 1]), introAt(STEPS[i])];
      if (cameraMove(sunAtRest(a.pitchAU), sunAtRest(b.pitchAU), a.phase, b.phase) === "cut") cuts.push(STEPS[i]);
    }
    expect(cuts.map((t) => Math.round(t))).toEqual([INTRO_TIMES.outer, INTRO_TIMES.galaxy]);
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
