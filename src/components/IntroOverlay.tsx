import { useState } from "react";
import { CHOICE_TEXT, SUBTITLE_TEXT, type SubtitleId } from "@/lib/orbit/intro";
import type { IntroCue } from "@/lib/orbit/scene/OrbitScene";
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
  onWatchAgain,
  onExplore,
}: {
  cue: IntroCue;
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
        {subtitleShown ? SUBTITLE_TEXT[cue.subtitle!] : ""}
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

/**
 * Top right, where the Help button is: Skip intro, and, to its left, a note
 * while Space has paused the intro, which is also read out. The note is out of
 * the flow, so it doesn't widen the corner the scene measures as an obstacle:
 * a wider one could move a fit below the panels on pause, and the camera with it.
 */
export function IntroCorner({
  showSkip,
  paused,
  focusSkip,
  onSkip,
}: {
  /** Until the choice at the end takes its place. */
  showSkip: boolean;
  paused: boolean;
  /** Focus Skip as it appears, as when the intro is started from Help, whose button is hidden. */
  focusSkip: boolean;
  onSkip: () => void;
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
    </>
  );
}
