import { useState } from "react";
import { CHOICE_TEXT, SUBTITLE_TEXT, type SubtitleId } from "@/lib/orbit/intro";
import type { IntroCue } from "@/lib/orbit/scene/OrbitScene";
import { PlayPauseIcon } from "./ControlBar";
import { Kbd } from "./Kbd";
import { ACTIVE, BUTTON, IDLE } from "./Toggle";

/** Over the stars, bare text needs a shadow to read; the glass panel is kept for things to click. */
const SUBTITLE_SHADOW = "0 1px 2px #000, 0 0 12px rgb(0 0 0 / 0.9)";

/**
 * What the page shows over the intro: its subtitles, where the control bar
 * will be, and at the end the choice to watch it again or start exploring.
 */
export function IntroOverlay({
  cue,
  ending,
  muted,
  onWatchAgain,
  onExplore,
}: {
  cue: IntroCue;
  /** With the narration on, it says the subtitles, so they aren't read out too. */
  muted: boolean;
  /** The outro is playing: only the scene is left to finish. */
  ending: boolean;
  onWatchAgain: () => void;
  onExplore: () => void;
}) {
  // A subtitle keeps its words while it fades out.
  const [lastSubtitle, setLastSubtitle] = useState<SubtitleId | null>(cue.subtitle);
  if (cue.subtitle !== null && cue.subtitle !== lastSubtitle) setLastSubtitle(cue.subtitle);
  const subtitleShown = cue.subtitle !== null && !ending;
  const choice = cue.choice && !ending;

  return (
    <>
      <div aria-live="polite" className="sr-only">
        {subtitleShown && muted ? SUBTITLE_TEXT[cue.subtitle!] : ""}
      </div>
      <div aria-hidden className="pointer-events-none fixed inset-x-0 bottom-10 z-20 flex justify-center px-6 sm:bottom-12">
        <p
          style={{ textShadow: SUBTITLE_SHADOW }}
          className={`max-w-[44rem] text-center text-xl leading-[1.45] font-medium text-balance text-slate-100 transition-opacity motion-reduce:transition-none ${
            subtitleShown ? "opacity-100 duration-400 ease-out" : "opacity-0 duration-250"
          }`}
        >
          {lastSubtitle ? SUBTITLE_TEXT[lastSubtitle] : ""}
        </p>
      </div>

      {choice && (
        <div
          role="group"
          aria-label="Introduction finished"
          className="intro-fade-in glass-panel fixed bottom-5 left-1/2 z-20 w-[min(36rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-2xl p-4 text-center"
        >
          <p className="text-base font-medium text-balance text-slate-100">{CHOICE_TEXT}</p>
          <div className="mt-3 flex justify-center gap-2">
            <button type="button" onClick={onWatchAgain} className={`${BUTTON} ${IDLE} px-3.5 text-sm font-semibold text-slate-200`}>
              Watch again
            </button>
            <button
              type="button"
              // Shown once, as the intro reaches its end, when it takes Skip's place.
              autoFocus
              onClick={onExplore}
              aria-keyshortcuts="Escape"
              className={`${BUTTON} ${ACTIVE} px-3.5 text-sm font-semibold`}
            >
              Start exploring
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/** How long the intro runs, as the gate says it: to the nearest half-minute. */
export function introLength(seconds: number, muted: boolean): string {
  const halves = Math.max(2, Math.round(seconds / 30));
  const amount = `${Math.floor(halves / 2)}${halves % 2 ? "½" : ""}`;
  return `About ${amount} minute${halves === 2 ? "" : "s"}, ${muted ? "" : "narrated, "}with subtitles`;
}

/**
 * Where the closing choice will be, before a first visit's intro starts:
 * browsers play sound only once the page has been clicked, so the intro waits,
 * on its first frame, for this. Skip and mute are in the corner meanwhile.
 */
export function IntroGate({ muted, seconds, onStart }: { muted: boolean; seconds: number; onStart: (byPointer: boolean) => void }) {
  return (
    <div
      role="group"
      aria-label="Introduction"
      className="intro-fade-in glass-panel fixed bottom-5 left-1/2 z-20 w-[min(36rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-2xl p-4 text-center"
    >
      <button
        type="button"
        // Mounted only on a first visit, as the page loads: Space or Enter presses it.
        autoFocus
        // A click from Enter or Space has no click count.
        onClick={(e) => onStart(e.detail !== 0)}
        className={`${BUTTON} ${ACTIVE} inline-flex items-center gap-2 px-3.5 text-sm font-semibold`}
      >
        <PlayPauseIcon playing={false} />
        {muted ? "Play intro without sound" : "Play intro with sound"}
      </button>
      <p className="mt-2 text-xs text-slate-400">{introLength(seconds, muted)}</p>
    </div>
  );
}

/** A speaker, with waves while sound is on and a cross while muted: it shows the state, as a mute button does. */
function SpeakerIcon({ muted }: { muted: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 6h2.2L8 3.2v9.6L4.7 10H2.5Z" fill="currentColor" />
      {muted ? (
        <path d="m10.5 6 3.5 4m0-4-3.5 4" />
      ) : (
        <path d="M10.5 5.6a3.4 3.4 0 0 1 0 4.8M12.3 3.9a5.8 5.8 0 0 1 0 8.2" />
      )}
    </svg>
  );
}

/**
 * Top right, where the Help button is: Skip intro and, where Help sits, mute;
 * and, to their left, a note while Space has paused the intro, which is also
 * read out. The note is out of the flow, so it doesn't widen the corner the
 * scene measures as an obstacle: a wider one could move a fit below the panels
 * on pause, and the camera with it.
 */
export function IntroCorner({
  showSkip,
  showMute,
  paused,
  muted,
  focusSkip,
  onSkip,
  onMute,
}: {
  /** Until the choice at the end takes its place. */
  showSkip: boolean;
  /** Until the outro, as the Help button comes back in its place. */
  showMute: boolean;
  paused: boolean;
  muted: boolean;
  /** Focus Skip as it appears, as when the intro is started from Help, whose button is hidden. */
  focusSkip: boolean;
  onSkip: () => void;
  onMute: () => void;
}) {
  return (
    <>
      <div aria-live="polite" className="sr-only">
        {paused ? "Introduction paused" : ""}
      </div>
      {paused && (
        <div className="glass-panel absolute top-1/2 right-full mr-2 -translate-y-1/2 rounded-full px-3 py-1.5 text-xs font-medium whitespace-nowrap text-slate-300">
          Paused • Press{" "}
          <span aria-hidden>
            <Kbd>Space</Kbd>
          </span>
          <span className="sr-only">Space</span> to resume
        </div>
      )}
      {showSkip && (
        <button
          type="button"
          // Mounted as the intro starts, so this only takes focus then.
          autoFocus={focusSkip}
          onClick={onSkip}
          className="glass-panel flex h-9 items-center gap-2 rounded-full px-3.5 text-sm font-semibold text-slate-300 transition hover:border-slate-400/50 hover:text-white"
          aria-keyshortcuts="Escape"
        >
          Skip intro
          <span aria-hidden>
            <Kbd>Esc</Kbd>
          </span>
        </button>
      )}
      {showMute && (
        <button
          type="button"
          onClick={onMute}
          aria-pressed={muted}
          aria-label="Mute narration"
          title="Mute narration (M)"
          aria-keyshortcuts="M"
          className="glass-panel flex size-9 items-center justify-center rounded-full text-slate-200 transition hover:border-slate-400/50 hover:text-white"
        >
          <SpeakerIcon muted={muted} />
        </button>
      )}
    </>
  );
}
