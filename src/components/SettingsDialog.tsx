import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type RefObject } from "react";
import { labelsVisible, sunAtRest, type ViewState } from "@/lib/orbit/view";
import type { ToggleKey } from "./ControlBar";
import { GROUP_LABEL, Toggle } from "./Toggle";

/** How many velocity arrows are drawn, of how many turned on. */
export interface VelocitiesDrawn {
  drawn: number;
  shown: number;
}

/**
 * Why fewer arrows are on screen than were turned on, and what brings them back; null when all are drawn.
 * With labels off (`named` false) an arrow is hidden only for being too short. While `playing`, a named
 * one is also hidden where a body's label or Earth is about to pass over it or its name, or a planet over its name, which pausing ends.
 */
function hiddenArrowsNote(v: VelocitiesDrawn | undefined, named: boolean, playing: boolean): string | null {
  if (!v || v.drawn >= v.shown) return null;
  const none = v.drawn === 0;
  const short = none ? "each is too short on screen" : "The rest are too short on screen";
  if (named && playing) {
    const passing = `${short}, or a label or planet is in the way or about to be`;
    return none
      ? `None drawn here: ${passing}. Zoom in toward the Sun, turn the view, or pause.`
      : `${v.drawn} of ${v.shown} drawn. ${passing}: zoom in toward the Sun, turn the view, or pause.`;
  }
  if (none) return `None drawn here: ${short}${named ? " or has no room for its name" : ""}. Zoom in toward the Sun, or turn the view.`;
  return `${v.drawn} of ${v.shown} drawn. ${short}${named ? " or have no room for their names" : ""}: zoom in toward the Sun, or turn the view.`;
}

/** Whether a press on the dialog landed on its backdrop: on the <dialog> element, outside its box. */
function onBackdrop(e: MouseEvent<HTMLDialogElement>): boolean {
  if (e.target !== e.currentTarget) return false;
  const box = e.currentTarget.getBoundingClientRect();
  return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
}

/**
 * The settings kept off the control bar, in a native modal <dialog> like Help's:
 * the browser traps focus, closes it on Escape and returns focus to where it was.
 * It sits just above `anchor` (the gear), with a light backdrop, so the scene
 * stays in view and shows what each toggle changes.
 */
export function SettingsDialog({
  open,
  openedByKeyboard,
  onClose,
  view,
  velocitiesDrawn,
  onToggle,
  anchor,
}: {
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  openedByKeyboard: boolean;
  onClose: () => void;
  view: ViewState;
  /** How many of the Sun's velocity arrows the scene draws now, of how many turned on: it hides the ones it can't name. */
  velocitiesDrawn?: VelocitiesDrawn;
  onToggle: (key: ToggleKey) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const pressedBackdrop = useRef(false);
  const atRest = sunAtRest(view.pitchAU);

  useEffect(() => {
    const dialog = ref.current!;
    const place = () => {
      const gear = anchor.current?.getBoundingClientRect();
      if (!gear) return;
      dialog.style.right = `${Math.max(window.innerWidth - gear.right, 8)}px`;
      dialog.style.bottom = `${window.innerHeight - gear.top + 8}px`;
    };
    if (!open) return;
    // The bar is centred, so the gear moves as the window is resized.
    window.addEventListener("resize", place);
    if (!dialog.open) {
      place();
      dialog.showModal();
      // As in Help: after a click the close button's ring stays off until a key is pressed.
      const close = closeRef.current!;
      if (openedByKeyboard) delete close.dataset.quietRing;
      else close.dataset.quietRing = "";
      close.focus();
    }
    return () => window.removeEventListener("resize", place);
  }, [open, openedByKeyboard, anchor]);

  useEffect(() => {
    if (!open && ref.current!.open) ref.current!.close();
  }, [open]);

  const ringOn = (e: KeyboardEvent<HTMLDialogElement>) => {
    if ((e.metaKey || e.ctrlKey || e.altKey) && e.key !== "Tab") return;
    delete closeRef.current!.dataset.quietRing;
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="settings-title"
      onClose={onClose}
      onKeyDown={ringOn}
      // Presses on the backdrop land on the <dialog> itself, but so do presses in its own padding,
      // so only one outside its box counts as the backdrop's.
      onMouseDown={(e) => {
        pressedBackdrop.current = onBackdrop(e);
      }}
      onClick={(e) => {
        if (pressedBackdrop.current && onBackdrop(e)) e.currentTarget.close();
        pressedBackdrop.current = false;
      }}
      className="glass-panel fixed top-auto left-auto m-0 w-[calc(100%-1rem)] max-w-sm rounded-2xl border-slate-700/80! p-4 text-slate-200 backdrop:bg-slate-950/40 focus-visible:outline-none"
    >
      <div className="flex items-center justify-between pb-2">
        <h2 id="settings-title" className="text-base font-bold text-white">
          Settings
        </h2>
        <button
          type="button"
          ref={closeRef}
          onClick={() => ref.current!.close()}
          className="flex size-7 items-center justify-center rounded-lg bg-slate-800/90 text-sm font-bold text-slate-300 transition hover:bg-slate-700 hover:text-white"
          aria-label="Close Settings"
        >
          ✕
        </button>
      </div>

      <div className="space-y-3">
        <section className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Labels">
          <span className={GROUP_LABEL}>Labels:</span>
          <Toggle active={view.showSymbols} onClick={() => onToggle("showSymbols")}>
            Symbols
          </Toggle>
          <Toggle active={view.showNames} onClick={() => onToggle("showNames")}>
            Names
          </Toggle>
        </section>

        <section className="space-y-1 border-t border-slate-700/60 pt-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Bodies">
            <span className={GROUP_LABEL}>Bodies:</span>
            <Toggle active={view.trueSize} onClick={() => onToggle("trueSize")} describedBy="true-size-note">
              True Sizes
            </Toggle>
          </div>
          <p id="true-size-note" className="text-xs text-slate-400">
            Show the Sun and planets at their real sizes next to their orbits: dots, at least 2 pixels wide so you can find them.
          </p>
        </section>

        <section className="space-y-1 border-t border-slate-700/60 pt-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Heliocentric">
            <span className={GROUP_LABEL}>Heliocentric:</span>
            <Toggle
              active={view.showVelocities}
              onClick={() => onToggle("showVelocities")}
              // The arrows are drawn only with the Sun at rest, so until then the toggle would change nothing on screen.
              unavailable={!atRest}
              describedBy="velocities-note"
            >
              Sun’s Velocity Arrows
            </Toggle>
          </div>
          {/* Three lines tall always: the count changes as planets pass during playback, and the toggles above mustn't move with it. */}
          <p id="velocities-note" className="min-h-12 text-xs text-slate-400">
            {atRest
              ? (view.showVelocities && hiddenArrowsNote(velocitiesDrawn, labelsVisible(view), view.isPlaying)) || "Show how fast the Sun really moves, and which way."
              : view.showVelocities
                ? "On: shown in Heliocentric, with the Sun held still."
                : "Shown only in Heliocentric, with the Sun held still."}
          </p>
        </section>
      </div>
    </dialog>
  );
}
