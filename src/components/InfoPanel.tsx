import type { Ref } from "react";
import { SHORTCUT_KEYS } from "@/lib/orbit/keyboard";
import { Kbd } from "./Kbd";

export function InfoPanel({
  webglAvailable,
  introKeys = "waiting",
  muted = false,
  ref,
}: {
  webglAvailable: boolean;
  /**
   * Where the intro is, for the keys that work there: Space to play and Esc while it waits to be started, Space and Esc
   * while it plays, Esc at its closing choice, and M throughout; none once its outro runs. A first visit's page
   * shows these before it's hydrated, so it starts waiting.
   */
  introKeys?: "waiting" | "playing" | "choice" | "ending";
  /** Whether the narration is muted, which M toggles. */
  muted?: boolean;
  ref?: Ref<HTMLElement>;
}) {
  return (
    <header ref={ref} className="glass-panel fixed top-3 left-3 z-20 max-w-[min(20rem,calc(100%-4.5rem))] rounded-2xl p-3.5 sm:top-5 sm:left-5 sm:max-w-sm sm:p-4">
      <div className="mb-1 text-xs font-semibold tracking-wider text-slate-400 uppercase">Planetary orbits as the Sun moves</div>
      <h1 className="text-lg leading-tight font-bold text-white sm:text-2xl">Helical Trajectories</h1>
      {webglAvailable ? (
        // During the intro the camera can't be moved, so the intro's keys stand in for the hints, in the same
        // place: stacked in one cell, the panel keeps its size and fits don't shift when the intro ends.
        <div className="mt-1 grid text-xs leading-relaxed text-slate-400">
          <p data-intro-hide className="[grid-area:1/1]">
            Drag to orbit • Scroll or pinch to zoom • Shift‑drag to pan
            <br />
            Press <Kbd>{SHORTCUT_KEYS.help}</Kbd> for help and keyboard shortcuts
          </p>
          <p data-intro-show className="[grid-area:1/1]">
            {introKeys === "waiting" && (
              <>
                Press <Kbd>Space</Kbd> to play • <Kbd>Esc</Kbd> to skip
                <br />
              </>
            )}
            {introKeys === "playing" && (
              <>
                Press <Kbd>Space</Kbd> to pause • <Kbd>Esc</Kbd> to skip
                <br />
              </>
            )}
            {introKeys === "choice" && (
              <>
                Press <Kbd>Esc</Kbd> to start exploring
                <br />
              </>
            )}
            {introKeys === "ending" ? (
              <>
                Press <Kbd>{SHORTCUT_KEYS.help}</Kbd> for help
              </>
            ) : (
              <>
                Press <Kbd>M</Kbd> to {muted ? "unmute" : "mute"} • <Kbd>{SHORTCUT_KEYS.help}</Kbd> for help
              </>
            )}
          </p>
        </div>
      ) : (
        <p role="alert" className="mt-1 text-xs leading-relaxed text-amber-300">
          This view needs WebGL 2, which this browser doesn’t support or has turned off.
        </p>
      )}
    </header>
  );
}
