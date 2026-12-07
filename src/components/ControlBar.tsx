import { useEffect, useEffectEvent, useRef, useState, type Ref } from "react";
import { PITCH_RANGE, SPAN_RANGE } from "@/lib/orbit/constants";
import { SHORTCUT_KEYS } from "@/lib/orbit/keyboard";
import { axialScale, sunSpeedKms } from "@/lib/orbit/physics";
import type { CameraView } from "@/lib/orbit/scene/OrbitCameraController";
import { SettingsDialog, type VelocitiesDrawn } from "./SettingsDialog";
import { ACTIVE, BUTTON, GROUP_LABEL, IDLE, Toggle } from "./Toggle";
import {
  CUSTOM_FRAME_NAME,
  formatKms,
  formatPlaybackSpeed,
  PRESETS,
  sunAtRest,
  viewOffered,
  type PresetId,
  type ViewState,
} from "@/lib/orbit/view";

export type ToggleKey = "showInnerPlanets" | "showOuterPlanets" | "showSymbols" | "showNames" | "showVelocities" | "trueSize";

/** The View buttons, in order; each is shown only while `viewOffered`. Angled's first key is its own, its second R. */
const VIEW_BUTTONS: { id: CameraView; label: string; does: string; keys: string[] }[] = [
  { id: "angled", label: "Angled", does: "the starting view", keys: [SHORTCUT_KEYS.angledView, SHORTCUT_KEYS.resetView] },
  { id: "alongPath", label: "Along Path", does: "look down the Sun’s path", keys: [SHORTCUT_KEYS.pathView] },
  { id: "side", label: "Side", does: "look across the Sun’s path", keys: [SHORTCUT_KEYS.sideView] },
  { id: "faceOn", label: "Face-on", does: "look straight down onto the ecliptic", keys: [SHORTCUT_KEYS.faceOnView] },
];

interface ControlBarProps {
  ref?: Ref<HTMLElement>;
  /** Filled in by the scene with the date drawn, rewritten as it changes. */
  drawnDateRef?: Ref<HTMLSpanElement>;
  /** How many of the Sun's velocity arrows are drawn, for Settings to say when some are hidden. */
  velocitiesDrawn?: VelocitiesDrawn;
  /** The body playback is slowed for, as the scene tells it, or null when it runs at the speed chosen. */
  slowedFor?: string | null;
  view: ViewState;
  /** False when there is no 3D scene for playback and camera controls to act on. */
  sceneAvailable: boolean;
  onPreset: (id: PresetId) => void;
  onPitch: (pitchAU: number) => void;
  onSpan: (spanYears: number) => void;
  /** Called once a slider's new value is let go of: on pointer release, or after each keyboard step. */
  onSliderCommit: () => void;
  onTogglePlay: () => void;
  /** Steps the playback speed up (1) or down (−1), going round at the ends. */
  onStepSpeed: (by: 1 | -1) => void;
  /** The view the camera is at, or null once it's been turned away. */
  cameraView: CameraView | null;
  onCameraView: (view: CameraView) => void;
  onToggle: (key: ToggleKey) => void;
  /** Can't be used: while the intro plays, and during its outro as the bar fades in. */
  inert?: boolean;
}

const REST_SPAN_NOTE = "Off in Heliocentric";

export function ControlBar({
  ref,
  drawnDateRef,
  velocitiesDrawn,
  slowedFor: slowedForInScene = null,
  view,
  sceneAvailable,
  onPreset,
  onPitch,
  onSpan,
  onSliderCommit,
  onTogglePlay,
  onStepSpeed,
  cameraView,
  onCameraView,
  onToggle,
  inert = false,
}: ControlBarProps) {
  const kms = sunSpeedKms(view.pitchAU);
  // Without a scene nothing moves, so the disabled button mustn't claim it's playing.
  const playing = sceneAvailable && view.isPlaying;
  const slowedFor = sceneAvailable ? slowedForInScene : null;
  const atRest = sunAtRest(view.pitchAU);
  const gearRef = useRef<HTMLButtonElement>(null);
  // How Settings was opened, or null while it's closed.
  const [settingsOpenedBy, setSettingsOpenedBy] = useState<"keyboard" | "pointer" | null>(null);

  return (
    <footer
      ref={ref}
      data-intro-hide
      inert={inert}
      className="glass-panel fixed right-3 bottom-3 left-3 z-20 rounded-2xl p-3 sm:right-auto sm:bottom-5 sm:left-1/2 sm:w-[94%] sm:max-w-[54rem] sm:-translate-x-1/2 sm:p-4"
    >
      <div className="flex flex-col gap-2.5">
        <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
          <div className="flex flex-col gap-3">
            <Slider
              id="slider-pitch"
              label="Sun Speed"
              valueText={`${formatKms(kms)} · ${axialScale(view.pitchAU).toFixed(2)}×`}
              valueColor="text-slate-200"
              note={view.preset === null ? CUSTOM_FRAME_NAME : undefined}
              range={PITCH_RANGE}
              value={view.pitchAU}
              onChange={onPitch}
              onCommit={onSliderCommit}
            />
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Reference frame">
              <span className={GROUP_LABEL}>Frame:</span>
              {PRESETS.map((p) => {
                const active = view.preset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onPreset(p.id)}
                    className={`${BUTTON} px-2.5 font-semibold ${
                      active ? ACTIVE : `${IDLE} text-slate-300`
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <Slider
              id="slider-span"
              label="Time Span"
              valueText={`${view.spanYears.toFixed(1)} yrs`}
              valueColor="text-slate-200"
              range={SPAN_RANGE}
              // With the Sun at rest every path is one full orbit and playback runs at a fixed rate, so the span changes nothing.
              disabled={atRest}
              note={atRest ? REST_SPAN_NOTE : undefined}
              value={view.spanYears}
              onChange={onSpan}
              onCommit={onSliderCommit}
            />
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onTogglePlay}
                disabled={!sceneAvailable}
                className={`${BUTTON} ${IDLE} inline-flex w-10 shrink-0 justify-center text-slate-200`}
                aria-label="Play"
                aria-pressed={playing}
                title={`Play/Pause (${SHORTCUT_KEYS.togglePlay})`}
                aria-keyshortcuts={SHORTCUT_KEYS.togglePlay}
                aria-describedby={slowedFor ? "playback-note" : undefined}
              >
                <PlayPauseIcon playing={playing} />
              </button>
              <span
                ref={drawnDateRef}
                role="timer"
                aria-label="Date drawn"
                title="Date drawn, starting today"
                className="inline-block min-w-[11ch] font-mono text-xs text-slate-300 tabular-nums"
              />
              <button
                type="button"
                onClick={(e) => onStepSpeed(e.shiftKey ? -1 : 1)}
                disabled={!sceneAvailable}
                className={`${BUTTON} ${IDLE} inline-flex items-center px-2 whitespace-nowrap`}
                title={`Playback speed: click for faster, Shift-click for slower (${SHORTCUT_KEYS.slower} and ${SHORTCUT_KEYS.faster})`}
                aria-keyshortcuts={`${SHORTCUT_KEYS.slower} ${SHORTCUT_KEYS.faster}`}
                aria-describedby={slowedFor ? "playback-note" : undefined}
              >
                {/* Fixed width, since ¼ and ½ are wider than the digits and would move the note as it steps. */}
                <span className="inline-block w-[1.75em] text-right font-semibold text-slate-200">
                  {formatPlaybackSpeed(view.playbackSpeed)}
                </span>
                &nbsp;<span className="font-medium text-slate-400">speed</span>
                {/* After the visible text, so the name contains it (label in name). */}
                <span className="sr-only"> of playback</span>
              </button>
              {slowedFor && (
                <span id="playback-note" className="text-xs font-medium whitespace-nowrap text-slate-400 italic">
                  Slowed for {slowedFor}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-700/60 pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Show">
            <span className={GROUP_LABEL}>Show:</span>
            <Toggle active={view.showInnerPlanets} onClick={() => onToggle("showInnerPlanets")}>
              Inner Planets
            </Toggle>
            <Toggle active={view.showOuterPlanets} onClick={() => onToggle("showOuterPlanets")}>
              Outer Planets
            </Toggle>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-1.5" role="group" aria-label="View">
            <span className={GROUP_LABEL}>View:</span>
            {VIEW_BUTTONS.filter((v) => viewOffered(v.id, view.pitchAU)).map((v) => (
              <Toggle
                key={v.id}
                active={sceneAvailable && cameraView === v.id}
                onClick={() => onCameraView(v.id)}
                disabled={!sceneAvailable}
                title={`${v.label}: ${v.does} (${v.keys.join(" or ")})`}
                keyShortcuts={v.keys.join(" ")}
              >
                {v.label}
              </Toggle>
            ))}
          </div>
          <button
            ref={gearRef}
            type="button"
            // A click from Enter or Space has no click count.
            onClick={(e) => setSettingsOpenedBy(e.detail === 0 ? "keyboard" : "pointer")}
            className={`${BUTTON} ${IDLE} ml-1.5 inline-flex w-8 justify-center text-slate-300`}
            aria-label="Settings"
            title="Settings"
            aria-haspopup="dialog"
          >
            <GearIcon />
          </button>
        </div>
      </div>
      <SettingsDialog
        open={settingsOpenedBy !== null}
        openedByKeyboard={settingsOpenedBy === "keyboard"}
        onClose={() => setSettingsOpenedBy(null)}
        view={view}
        velocitiesDrawn={velocitiesDrawn}
        onToggle={onToggle}
        anchor={gearRef}
      />
    </footer>
  );
}

function Slider({
  id,
  label,
  valueText,
  valueColor,
  note,
  range,
  disabled = false,
  value,
  onChange,
  onCommit,
}: {
  id: string;
  label: string;
  valueText: string;
  valueColor: string;
  /** Shown beside the label. */
  note?: string;
  disabled?: boolean;
  range: { min: number; max: number; step: number };
  value: number;
  onChange: (value: number) => void;
  onCommit: () => void;
}) {
  // React's onChange fires on every input event; the native change event fires only once the value is let go of.
  const inputRef = useRef<HTMLInputElement>(null);
  const commit = useEffectEvent(onCommit);
  // The note, which says why, stays at full strength.
  const dimmed = disabled ? "opacity-50" : "";
  useEffect(() => {
    const input = inputRef.current!;
    const onNativeChange = () => commit();
    input.addEventListener("change", onNativeChange);
    return () => input.removeEventListener("change", onNativeChange);
  }, []);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-between gap-2 text-xs">
        <span className="flex items-baseline gap-2">
          <label htmlFor={id} className={`font-medium text-slate-300 ${dimmed}`}>
            {label}
          </label>
          {note && (
            <span id={`${id}-note`} className="pr-0.5 font-medium text-slate-400 italic">
              {note}
            </span>
          )}
        </span>
        <span className={`shrink-0 font-mono font-semibold tabular-nums ${valueColor} ${dimmed}`}>{valueText}</span>
      </div>
      <input
        ref={inputRef}
        id={id}
        type="range"
        min={range.min}
        max={range.max}
        step={range.step}
        value={value}
        aria-valuetext={valueText}
        aria-describedby={note ? `${id}-note` : undefined}
        disabled={disabled}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className={`my-1.5 w-full ${dimmed}`}
      />
    </div>
  );
}

/** Shows what pressing does: bars while playing, a triangle while paused. */
export function PlayPauseIcon({ playing }: { playing: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden="true">
      {playing ? (
        <>
          <rect x="3.5" y="2.5" width="3" height="11" rx="0.75" />
          <rect x="9.5" y="2.5" width="3" height="11" rx="0.75" />
        </>
      ) : (
        <path d="M4.5 2.9v10.2a.9.9 0 0 0 1.37.77l8.1-5.1a.9.9 0 0 0 0-1.54l-8.1-5.1A.9.9 0 0 0 4.5 2.9Z" />
      )}
    </svg>
  );
}

function GearIcon() {
  return (
    <svg viewBox="0 0 20 20" className="size-4" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M7.84 1.804A1 1 0 0 1 8.82 1h2.36a1 1 0 0 1 .98.804l.331 1.652a6.993 6.993 0 0 1 1.929 1.115l1.598-.54a1 1 0 0 1 1.186.447l1.18 2.044a1 1 0 0 1-.205 1.251l-1.267 1.113a7.047 7.047 0 0 1 0 2.228l1.267 1.113a1 1 0 0 1 .206 1.25l-1.18 2.045a1 1 0 0 1-1.187.447l-1.598-.54a6.993 6.993 0 0 1-1.929 1.115l-.33 1.652a1 1 0 0 1-.98.804H8.82a1 1 0 0 1-.98-.804l-.331-1.652a6.993 6.993 0 0 1-1.929-1.115l-1.598.54a1 1 0 0 1-1.186-.447l-1.18-2.044a1 1 0 0 1 .205-1.251l1.267-1.114a7.05 7.05 0 0 1 0-2.227L1.821 7.773a1 1 0 0 1-.206-1.25l1.18-2.045a1 1 0 0 1 1.187-.447l1.598.54A6.992 6.992 0 0 1 7.51 3.456l.33-1.652ZM10 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"
      />
    </svg>
  );
}
