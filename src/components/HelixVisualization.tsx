"use client";

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { BodyId } from "@/lib/orbit/bodies";
import { introEndView, INTRO_TIMES } from "@/lib/orbit/intro";
import { INTRO_ATTRIBUTE, INTRO_MUTED_KEY, INTRO_SEEN_KEY } from "@/lib/orbit/introScript";
import { appShortcut, keyBelongsToTarget, SHORTCUT_KEYS, trackFocusOrigin, type AppShortcut } from "@/lib/orbit/keyboard";
import { Narrator } from "@/lib/orbit/narrator";
import type { CameraView } from "@/lib/orbit/scene/OrbitCameraController";
import { OrbitScene, type IntroCue } from "@/lib/orbit/scene/OrbitScene";
import type { VelocityId } from "@/lib/orbit/velocities";
import {
  describeScene,
  INITIAL_VIEW,
  PRESETS,
  stepPlaybackSpeed,
  sunAtRest,
  viewAtSpeed,
  viewOffered,
  type PresetId,
  type ViewState,
} from "@/lib/orbit/view";
import { BodyLabels } from "./BodyLabels";
import { ControlBar, type ToggleKey } from "./ControlBar";
import { Credit } from "./Credit";
import { HelpDialog } from "./HelpDialog";
import { InfoPanel } from "./InfoPanel";
import { IntroCorner, IntroGate, IntroOverlay } from "./IntroOverlay";
import type { VelocitiesDrawn } from "./SettingsDialog";

let webgl2Support: boolean | undefined;

/** Three.js needs WebGL 2. Probed once, then the probe context is released. */
function supportsWebGL2(): boolean {
  if (webgl2Support === undefined) {
    const gl = document.createElement("canvas").getContext("webgl2");
    webgl2Support = gl !== null;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return webgl2Support;
}

interface FitRequest {
  /** The view to look from, or null to keep the camera's angle. */
  view: CameraView | null;
  /** The view before bodies were shown: refit only if showing them puts something drawn out of view. */
  shownFrom?: ViewState;
}

/** The toggles that show bodies, whose paths can reach past the view. */
const BODY_TOGGLES: ReadonlySet<ToggleKey> = new Set(["showInnerPlanets", "showOuterPlanets"]);

const SHORTCUT_VIEWS: Record<Exclude<AppShortcut, "togglePlay" | "slower" | "faster" | "help">, CameraView> = {
  angledView: "angled",
  pathView: "alongPath",
  sideView: "side",
  faceOnView: "faceOn",
  resetView: "angled",
};

const subscribeNever = () => () => {};

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const prefersReducedMotion = () => window.matchMedia(REDUCED_MOTION).matches;

/**
 * While the intro plays, `INTRO_ATTRIBUTE` on <html> hides the control bar, the
 * Help button, the info panel's hints and the credit, and shows the intro's keys
 * in their place. On a first visit the script in `layout.tsx` sets it before the page
 * paints, so the controls never flash up.
 */
const setIntroAttribute = (on: boolean) => document.documentElement.toggleAttribute(INTRO_ATTRIBUTE, on);

let firstVisit: boolean | undefined;
/** Whether this page load is a first visit, read once from the attribute the script set, before anything clears it. */
function isFirstVisit(): boolean {
  firstVisit ??= document.documentElement.hasAttribute(INTRO_ATTRIBUTE);
  return firstVisit;
}

function rememberIntroSeen() {
  try {
    localStorage.setItem(INTRO_SEEN_KEY, "1");
  } catch {
    // Without storage the intro plays again on the next visit.
  }
}

let mutedNow: boolean | undefined;
const mutedListeners = new Set<() => void>();
/** Whether the narration is muted: as it was left, kept in localStorage, or as set since where storage is blocked. */
function isMuted(): boolean {
  if (mutedNow === undefined) {
    try {
      mutedNow = localStorage.getItem(INTRO_MUTED_KEY) === "1";
    } catch {
      mutedNow = false;
    }
  }
  return mutedNow;
}
function setMuted(muted: boolean) {
  mutedNow = muted;
  try {
    if (muted) localStorage.setItem(INTRO_MUTED_KEY, "1");
    else localStorage.removeItem(INTRO_MUTED_KEY);
  } catch {
    // Without storage it's kept for this visit only.
  }
  mutedListeners.forEach((onChange) => onChange());
}
function subscribeMuted(onChange: () => void) {
  mutedListeners.add(onChange);
  return () => mutedListeners.delete(onChange);
}

/**
 * The intro, while it plays: started from Help (a replay, which gives back the user's own view at the end) or on a first
 * visit; `waiting` on its first frame until it's started with sound, as a first visit's does; `ending` once the outro has started.
 */
interface IntroState {
  replay: boolean;
  ending: boolean;
  waiting: boolean;
}

const FIRST_VISIT: IntroState = { replay: false, ending: false, waiting: true };

/** How long the scene takes to fade to the background colour before the intro starts again. */
const COVER_MS = 250;
const INTRO_LABEL = "An animated introduction: the planets going round the Sun, then the helices they trace as the Sun moves";

export function HelixVisualization() {
  // t = 0 is the moment the page loads, read in the browser as it hydrates: the prerender keeps INITIAL_VIEW's fixed
  // date, and since nothing rendered reads the epoch, the two can't mismatch.
  const [chosenView, setView] = useState<ViewState>(() =>
    typeof window === "undefined" ? INITIAL_VIEW : { ...INITIAL_VIEW, epoch: Date.now() },
  );
  const firstView = useRef(chosenView);
  // Playback follows the system's reduced-motion setting until Play or Pause is pressed.
  const [playChoice, setPlayChoice] = useState<boolean | null>(null);
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);
  const isPlaying = playChoice ?? !reducedMotion;
  const view = useMemo(() => ({ ...chosenView, isPlaying }), [chosenView, isPlaying]);
  // Replaced whenever the camera should refit after the view is applied.
  const [fitRequest, setFitRequest] = useState<FitRequest | null>(null);
  // The view the camera is at, until the user turns it away.
  const [cameraView, setCameraView] = useState<CameraView | null>("angled");
  // How Help was opened, or null while it's closed.
  const [helpOpenedBy, setHelpOpenedBy] = useState<"keyboard" | "pointer" | null>(null);
  // The prerendered page assumes support; the browser corrects it after hydration.
  const webglAvailable = useSyncExternalStore(subscribeNever, supportsWebGL2, () => true);
  // The prerendered page has no intro; on a first visit the browser starts it after hydration.
  const firstLoad = useSyncExternalStore(subscribeNever, isFirstVisit, () => false);
  // Unset until the first visit's intro ends or the user starts one from Help.
  const [introChoice, setIntro] = useState<IntroState | null | undefined>(undefined);
  const intro = introChoice === undefined ? (firstLoad && webglAvailable ? FIRST_VISIT : null) : introChoice;
  const [cue, setCue] = useState<IntroCue>({ subtitle: null, voice: null, choice: false, skyFrame: "lsr", showControls: false });
  const muted = useSyncExternalStore(subscribeMuted, isMuted, () => false);
  // Paused with Space; Help open pauses it too.
  const [introPaused, setIntroPaused] = useState(false);
  // The scene fading out to start the intro again, or in once it has.
  const [covered, setCovered] = useState(false);
  const [velocitiesDrawn, setVelocitiesDrawn] = useState<VelocitiesDrawn>({ drawn: 0, shown: 0 });
  // The body playback is slowed for, which the scene tells: it depends on how wide the camera shows the orbits.
  const [slowedFor, setSlowedFor] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<Partial<Record<BodyId, HTMLElement | null>>>({});
  const sceneRef = useRef<OrbitScene | null>(null);
  const narratorRef = useRef<Narrator | null>(null);
  const barRef = useRef<HTMLElement>(null);
  const drawnDateRef = useRef<HTMLSpanElement>(null);
  const apexRef = useRef<HTMLDivElement>(null);
  const velocityLabelsRef = useRef<Partial<Record<VelocityId, HTMLElement | null>>>({});
  const infoRef = useRef<HTMLElement>(null);
  const helpButtonRef = useRef<HTMLButtonElement>(null);
  const appliedFit = useRef<FitRequest | null>(null);
  // The intro's corner: mute where the Help button sits and Skip intro to its left, measured as an obstacle like the Help
  // button; the paused note hangs off its left, unmeasured.
  const introCornerRef = useRef<HTMLDivElement>(null);
  // The fade before the intro starts again, so ending it meanwhile can call the start off.
  const startTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Whether Tab has been pressed since the intro started: until then Space pauses it, even on the button focus was
  // moved to (Skip intro), which Tab before it started would otherwise make that button's own.
  const tabbedInIntro = useRef(false);
  // Where focus goes once the intro has ended and its buttons are gone.
  const focusAfterIntro = useRef<"play" | "help" | null>(null);

  useEffect(() => {
    if (!supportsWebGL2()) {
      setIntroAttribute(false);
      return;
    }
    const scene = new OrbitScene(containerRef.current!, labelsRef.current, firstView.current, {
      bottomBar: barRef.current,
      drawnDate: drawnDateRef.current,
      apexLabel: apexRef.current,
      velocityLabels: velocityLabelsRef.current,
      obstacles: [infoRef.current, helpButtonRef.current, introCornerRef.current],
      onVelocitiesDrawn: (drawn, shown) => setVelocitiesDrawn({ drawn, shown }),
      onPlaybackSlowedFor: setSlowedFor,
      onOrbit: () => setCameraView(null),
      onIntroCue: setCue,
      onIntroEnd: () => setIntro(null),
    });
    sceneRef.current = scene;
    const narrator = new Narrator();
    narrator.setMuted(isMuted());
    narratorRef.current = narrator;
    // The script in layout.tsx decided before the page painted: a first visit, without reduced motion. It waits on
    // its first frame to be started with a click or a key, which lets the narration be heard.
    if (isFirstVisit()) {
      scene.playIntro({ paused: true });
      narrator.preload();
    }
    return () => {
      if (startTimer.current) clearTimeout(startTimer.current);
      scene.dispose();
      sceneRef.current = null;
      narrator.dispose();
      narratorRef.current = null;
    };
  }, []);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.update(view);
    if (fitRequest && fitRequest !== appliedFit.current) {
      appliedFit.current = fitRequest;
      if (fitRequest.shownFrom) scene.fitCamera(fitRequest.view, { shownFrom: fitRequest.shownFrom });
      else scene.fitCamera(fitRequest.view);
    }
  }, [view, fitRequest]);

  // Re-sent when an intro starts, since starting one plays it; not before, since a first visit's starts paused.
  useEffect(() => {
    if (!intro) return;
    const paused = intro.waiting || introPaused || helpOpenedBy !== null;
    sceneRef.current?.setIntroPaused(paused);
    narratorRef.current?.setPaused(paused);
  }, [introPaused, helpOpenedBy, intro]);

  // Each line is said as the intro reaches it; the scene cues none in the outro.
  useEffect(() => {
    if (cue.voice) narratorRef.current?.cue(cue.voice);
  }, [cue.voice]);

  useEffect(() => {
    narratorRef.current?.setMuted(muted);
  }, [muted]);

  // Help offers to watch the intro: the clips start loading, so its first line is there in time.
  useEffect(() => {
    if (helpOpenedBy !== null) narratorRef.current?.preload();
  }, [helpOpenedBy]);

  // The controls come back in the outro's last second, as the scene reaches what they describe.
  useEffect(() => {
    if (cue.showControls) setIntroAttribute(false);
  }, [cue.showControls]);

  // Once the intro's buttons are gone, focus goes to Play on a first visit, or back to Help after a replay.
  useEffect(() => {
    if (intro || !focusAfterIntro.current) return;
    const target =
      focusAfterIntro.current === "help" ? helpButtonRef.current : barRef.current?.querySelector<HTMLButtonElement>('button[aria-label="Play"]');
    focusAfterIntro.current = null;
    target?.focus();
  }, [intro]);

  const patch = useCallback((changes: Partial<ViewState>) => setView((v) => ({ ...v, ...changes })), []);
  const goToView = useCallback((v: CameraView) => {
    setCameraView(v);
    setFitRequest({ view: v });
  }, []);
  // At the pressed view, which is the camera's angle until it's turned away (Angled and Face-on re-angled for
  // a new frame), or at the camera's angle once it has been. Along Path's fit also leaves out the axis behind it.
  const refit = () => setFitRequest({ view: cameraView });
  // Stopping or starting the Sun changes which views are offered, and the pressed one with them.
  const setPitch = (pitchAU: number) => {
    patch({ pitchAU, preset: sunAtRest(pitchAU) ? "heliocentric" : null });
    setCameraView(viewAtSpeed(cameraView, pitchAU));
  };
  const toggle = (key: ToggleKey) => {
    setView((v) => ({ ...v, [key]: !v[key] }));
    // Showing bodies makes room for them if they'd be off screen, unless the user's zoom or pan already left
    // something off; hiding them leaves the camera alone.
    if (BODY_TOGGLES.has(key) && !chosenView[key]) setFitRequest({ view: cameraView, shownFrom: chosenView });
    // The velocity arrows reach well past Earth's orbit (though not past the outer planets'), so turning them on refits
    // to take them in. Turning them off leaves that wider fit far too wide, so it refits too, but only while a view is
    // still pressed: once the user has turned the camera, the camera is theirs.
    if (key === "showVelocities" && sunAtRest(chosenView.pitchAU) && (!chosenView.showVelocities || cameraView !== null)) refit();
  };

  /** Fades the scene out, starts the intro from the top, and fades it back in. Called from a click, which lets sound play. */
  const startIntro = (replay: boolean) => {
    narratorRef.current?.stop();
    narratorRef.current?.unlock();
    setCovered(true);
    if (startTimer.current) clearTimeout(startTimer.current);
    startTimer.current = setTimeout(() => {
      startTimer.current = null;
      setIntroAttribute(true);
      tabbedInIntro.current = false;
      sceneRef.current?.playIntro();
      setIntro({ replay, ending: false, waiting: false });
      setIntroPaused(false);
      setCovered(false);
    }, COVER_MS);
  };
  /**
   * Ends the intro: a replay gives back the user's own view, camera and date; a
   * first visit's hands over where the outro ends, at nearby stars with every
   * planet over 2 years, Angled. With `outro`, the scene first brings the Sun
   * back there, and the controls come back in its last second.
   */
  const finishIntro = (outro: boolean) => {
    if (!intro) return;
    const scene = sceneRef.current;
    if (startTimer.current) {
      clearTimeout(startTimer.current);
      startTimer.current = null;
      setCovered(false);
    }
    narratorRef.current?.stop();
    rememberIntroSeen();
    setIntroPaused(false);
    focusAfterIntro.current = intro.replay ? "help" : "play";
    if (intro.replay) {
      setIntroAttribute(false);
      scene?.endIntro({ restoreCamera: true });
      setIntro(null);
      return;
    }
    setView(introEndView);
    setCameraView("angled");
    if (outro) {
      scene?.exploreIntro();
      setIntro({ replay: false, ending: true, waiting: false });
    } else {
      setIntroAttribute(false);
      scene?.endIntro();
      setFitRequest({ view: "angled" });
      setIntro(null);
    }
  };

  /** Starts a first visit's intro from its first frame, from the click (`byPointer`) or key that lets the narration be heard. */
  const startWaitingIntro = (byPointer: boolean) => {
    if (!intro?.waiting) return;
    narratorRef.current?.unlock();
    tabbedInIntro.current = false;
    setIntro({ ...intro, waiting: false });
    // The button goes, and focus with it: Skip intro takes it, as it does for a replay. After a click its ring stays
    // off until Tab is pressed: browsers carry the button's autofocus ring over.
    const skip = introCornerRef.current?.querySelector<HTMLButtonElement>("button");
    if (!skip) return;
    if (byPointer) skip.dataset.quietRing = "";
    skip.focus();
  };

  const togglePlay = () => setPlayChoice(!isPlaying);
  const stepSpeed = (by: 1 | -1, wrap = false) =>
    setView((v) => ({ ...v, playbackSpeed: stepPlaybackSpeed(v.playbackSpeed, by, wrap) }));

  /**
   * Keys while the intro plays: Escape skips it (or, at the end, explores), Space starts it while it waits and then
   * pauses it, M mutes it, ? opens Help; the rest do nothing. Returns whether it took the key.
   */
  const introKey = useEffectEvent((e: KeyboardEvent, focusedByKeyboard: boolean): boolean => {
    if (!intro || helpOpenedBy !== null) return false;
    if (appShortcut(e) === "help") return false;
    if (e.key === "Escape") {
      e.preventDefault();
      if (!intro.ending) finishIntro(cue.choice);
    } else if ((e.key === "m" || e.key === "M") && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (!e.repeat && !intro.ending) setMuted(!muted);
    } else if (intro.waiting) {
      // A button reached with Tab (Skip, mute) keeps its own Space and Enter.
      if ((e.key === " " || e.key === "Enter") && !keyBelongsToTarget(e.key, e.target, focusedByKeyboard)) {
        e.preventDefault();
        if (!e.repeat) startWaitingIntro(false);
      }
    } else if (cue.choice) {
      // Everything has stopped: Space only presses the choice's button that has focus.
      if (e.key === " " && !(e.target instanceof HTMLButtonElement)) e.preventDefault();
    } else if ((e.key === " " || e.key === "Enter") && !keyBelongsToTarget(e.key, e.target, focusedByKeyboard && tabbedInIntro.current)) {
      // Space pauses. Enter does nothing until Tab has shown where focus is: on Skip intro, which takes focus as the
      // intro starts, it would end the intro, which only Esc is said to do.
      e.preventDefault();
      if (e.key === " " && !e.repeat && !intro.ending) setIntroPaused((p) => !p);
    }
    return true;
  });

  const runShortcut = useEffectEvent((shortcut: AppShortcut) => {
    if (shortcut === "help") setHelpOpenedBy("keyboard");
    else if (!webglAvailable) return;
    else if (shortcut === "togglePlay") togglePlay();
    else if (shortcut === "slower") stepSpeed(-1);
    else if (shortcut === "faster") stepSpeed(1);
    else if (viewOffered(SHORTCUT_VIEWS[shortcut], view.pitchAU)) goToView(SHORTCUT_VIEWS[shortcut]);
  });
  useEffect(() => {
    const focus = trackFocusOrigin();
    const onKeyDown = (e: KeyboardEvent) => {
      // Tab, not the intro's own keys (Space, M), is what brings back the ring a click start quieted.
      if (e.key === "Tab") {
        tabbedInIntro.current = true;
        delete introCornerRef.current?.querySelector<HTMLButtonElement>("button[data-quiet-ring]")?.dataset.quietRing;
      }
      if (introKey(e, focus.focusedByKeyboard())) return;
      const shortcut = appShortcut(e);
      if (!shortcut || keyBelongsToTarget(e.key, e.target, focus.focusedByKeyboard())) return;
      // Also stops a clicked button from being pressed again by Space.
      e.preventDefault();
      if (!e.repeat) runShortcut(shortcut);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      focus.dispose();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const selectPreset = (id: PresetId) => {
    const preset = PRESETS.find((p) => p.id === id)!;
    setView((v) => ({ ...v, pitchAU: preset.pitchAU, preset: id, skyFrame: preset.skyFrame ?? v.skyFrame }));
    const next = viewAtSpeed(cameraView, preset.pitchAU);
    setCameraView(next);
    setFitRequest({ view: next });
  };

  return (
    <>
      <div
        ref={containerRef}
        role="img"
        aria-label={intro ? INTRO_LABEL : describeScene(view)}
        className="fixed inset-0 z-[1] touch-none [&>canvas]:block [&>canvas]:size-full"
      />
      <BodyLabels
        // The arrow's label names the frame the intro has turned to.
        view={intro ? { ...view, skyFrame: cue.skyFrame } : view}
        labelRefs={labelsRef}
        apexRef={apexRef}
        velocityRefs={velocityLabelsRef}
      />
      <InfoPanel
        ref={infoRef}
        webglAvailable={webglAvailable}
        muted={muted}
        // Before hydration a first visit's intro is waiting, and the page has no intro yet.
        introKeys={!intro || intro.waiting ? "waiting" : intro.ending ? "ending" : cue.choice ? "choice" : "playing"}
      />
      {intro && (
        <IntroOverlay cue={cue} ending={intro.ending} muted={muted} onWatchAgain={() => startIntro(intro.replay)} onExplore={() => finishIntro(true)} />
      )}
      {intro?.waiting && <IntroGate muted={muted} seconds={INTRO_TIMES.choice} onStart={startWaitingIntro} />}
      <div ref={introCornerRef} className="fixed top-3 right-3 z-20 flex items-center gap-2 sm:top-5 sm:right-5">
        {intro && (
          <IntroCorner
            showSkip={!cue.choice && !intro.ending}
            showMute={!intro.ending}
            paused={introPaused && !intro.ending}
            muted={muted}
            focusSkip={intro.replay}
            onSkip={() => finishIntro(false)}
            onMute={() => setMuted(!muted)}
          />
        )}
      </div>
      <div
        aria-hidden
        className={`pointer-events-none fixed inset-0 z-30 bg-[#050811] transition-opacity motion-reduce:transition-none ${
          covered ? "opacity-100 duration-250" : "opacity-0 duration-400"
        }`}
      />

      <button
        ref={helpButtonRef}
        type="button"
        data-intro-hide
        // A click from Enter or Space has no click count.
        onClick={(e) => setHelpOpenedBy(e.detail === 0 ? "keyboard" : "pointer")}
        className="glass-panel fixed top-3 right-3 z-20 flex size-9 items-center justify-center rounded-full text-sm font-bold text-slate-200 transition hover:border-slate-400/50 hover:text-white sm:top-5 sm:right-5"
        title={`Help (${SHORTCUT_KEYS.help})`}
        aria-label="Help"
        aria-keyshortcuts={SHORTCUT_KEYS.help}
      >
        ?
      </button>
      <HelpDialog
        open={helpOpenedBy !== null}
        openedByKeyboard={helpOpenedBy === "keyboard"}
        onClose={() => setHelpOpenedBy(null)}
        onWatchIntro={webglAvailable && !intro ? () => startIntro(true) : undefined}
      />

      <ControlBar
        ref={barRef}
        drawnDateRef={drawnDateRef}
        velocitiesDrawn={velocitiesDrawn}
        slowedFor={slowedFor}
        view={view}
        sceneAvailable={webglAvailable}
        onPreset={selectPreset}
        onPitch={setPitch}
        onSpan={(spanYears) => patch({ spanYears })}
        onSliderCommit={refit}
        onTogglePlay={togglePlay}
        onStepSpeed={(by) => stepSpeed(by, true)}
        cameraView={cameraView}
        onCameraView={goToView}
        onToggle={toggle}
        // Hidden while the intro plays; during the outro it fades in, but the scene isn't the page's yet.
        inert={intro !== null}
      />
      <Credit inert={intro !== null} />
    </>
  );
}
