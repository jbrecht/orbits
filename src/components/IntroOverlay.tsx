import { useState } from "react";
import { CHOICE_TEXT, SUBTITLE_TEXT, type SubtitleId } from "@/lib/orbit/intro";
import type { IntroCue } from "@/lib/orbit/scene/OrbitScene";
import { Kbd } from "./Kbd";
import { ACTIVE, BUTTON, IDLE } from "./Toggle";

/** Over the stars, bare text needs a shadow to read; the glass panel is kept for things to click. */
const SUBTITLE_SHADOW = "0 1px 2px #000, 0 0 12px rgb(0 0 0 / 0.9)";

/**
 * What the page shows over the intro: its subtitles, where the control bar
 * will be; Skip intro, where the Help button is; and at the end the choice to
 * watch it again or start exploring, which takes Skip's place.
 */
export function IntroOverlay({
  cue,
  ending,
  paused,
  focusSkip,
  onSkip,
  onWatchAgain,
  onExplore,
}: {
  cue: IntroCue;
  /** The outro is playing: only the scene is left to finish. */
  ending: boolean;
  paused: boolean;
  /** Focus Skip as it appears, as when the intro is started from Help, whose button is hidden. */
  focusSkip: boolean;
  onSkip: () => void;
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
          className={`max-w-[44rem] text-center text-xl leading-[1.45] font-medium text-slate-100 transition-opacity motion-reduce:transition-none ${
            subtitleShown ? "opacity-100 duration-400 ease-out" : "opacity-0 duration-250"
          }`}
        >
          {lastSubtitle ? SUBTITLE_TEXT[lastSubtitle] : ""}
        </p>
      </div>

      {paused && !ending && (
        <div className="glass-panel fixed top-3 left-1/2 z-20 -translate-x-1/2 rounded-full px-3 py-1.5 text-xs font-medium text-slate-300 sm:top-5">
          Paused • Press <Kbd>Space</Kbd> to resume
        </div>
      )}

      {!choice && !ending && (
        <button
          type="button"
          // Mounted as the intro starts, so this only takes focus then.
          autoFocus={focusSkip}
          onClick={onSkip}
          className="glass-panel fixed top-3 right-3 z-20 flex h-9 items-center gap-2 rounded-full px-3.5 text-sm font-semibold text-slate-300 transition hover:border-slate-400/50 hover:text-white sm:top-5 sm:right-5"
          aria-keyshortcuts="Escape"
        >
          Skip intro <Kbd>Esc</Kbd>
        </button>
      )}

      {choice && (
        <div
          role="group"
          aria-label="Introduction finished"
          className="intro-fade-in glass-panel fixed bottom-5 left-1/2 z-20 w-[min(36rem,calc(100%-1.5rem))] -translate-x-1/2 rounded-2xl p-4 text-center"
        >
          <p className="text-base font-medium text-slate-100">{CHOICE_TEXT}</p>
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
