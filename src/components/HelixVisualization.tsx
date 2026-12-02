"use client";

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { BodyId } from "@/lib/orbit/bodies";
import { appShortcut, keyBelongsToTarget, SHORTCUT_KEYS, trackFocusOrigin, type AppShortcut } from "@/lib/orbit/keyboard";
import type { CameraView } from "@/lib/orbit/scene/OrbitCameraController";
import { OrbitScene } from "@/lib/orbit/scene/OrbitScene";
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
import { HelpDialog } from "./HelpDialog";
import { InfoPanel } from "./InfoPanel";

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
const BODY_TOGGLES: ReadonlySet<ToggleKey> = new Set(["showMoon", "showInnerPlanets", "showOuterPlanets"]);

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

  const containerRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<Partial<Record<BodyId, HTMLElement | null>>>({});
  const sceneRef = useRef<OrbitScene | null>(null);
  const barRef = useRef<HTMLElement>(null);
  const drawnDateRef = useRef<HTMLSpanElement>(null);
  const apexRef = useRef<HTMLDivElement>(null);
  const velocityLabelsRef = useRef<Partial<Record<VelocityId, HTMLElement | null>>>({});
  const infoRef = useRef<HTMLElement>(null);
  const helpButtonRef = useRef<HTMLButtonElement>(null);
  const appliedFit = useRef<FitRequest | null>(null);

  useEffect(() => {
    if (!supportsWebGL2()) return;
    const scene = new OrbitScene(containerRef.current!, labelsRef.current, firstView.current, {
      bottomBar: barRef.current,
      drawnDate: drawnDateRef.current,
      apexLabel: apexRef.current,
      velocityLabels: velocityLabelsRef.current,
      obstacles: [infoRef.current, helpButtonRef.current],
      onOrbit: () => setCameraView(null),
    });
    sceneRef.current = scene;
    return () => {
      scene.dispose();
      sceneRef.current = null;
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

  const togglePlay = () => setPlayChoice(!isPlaying);
  const stepSpeed = (by: 1 | -1, wrap = false) =>
    setView((v) => ({ ...v, playbackSpeed: stepPlaybackSpeed(v.playbackSpeed, by, wrap) }));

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
        aria-label={describeScene(view)}
        className="fixed inset-0 z-[1] touch-none [&>canvas]:block [&>canvas]:size-full"
      />
      <BodyLabels view={view} labelRefs={labelsRef} apexRef={apexRef} velocityRefs={velocityLabelsRef} />
      <InfoPanel ref={infoRef} webglAvailable={webglAvailable} />

      <button
        ref={helpButtonRef}
        type="button"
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
      />

      <ControlBar
        ref={barRef}
        drawnDateRef={drawnDateRef}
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
      />
    </>
  );
}
