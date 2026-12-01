import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react";
import { sunAtRest, type ViewState } from "@/lib/orbit/view";
import type { ToggleKey } from "./ControlBar";
import { GROUP_LABEL, Toggle } from "./Toggle";

/**
 * The settings kept off the control bar, in a native modal <dialog> like Help's:
 * the browser traps focus, closes it on Escape and returns focus to the gear.
 * It opens just above `anchor` (the gear), with a light backdrop, so the scene
 * stays in view and shows what each toggle changes.
 */
export function SettingsDialog({
  open,
  openedByKeyboard,
  onClose,
  view,
  onToggle,
  anchor,
}: {
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  openedByKeyboard: boolean;
  onClose: () => void;
  view: ViewState;
  onToggle: (key: ToggleKey) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const pressedBackdrop = useRef(false);
  const atRest = sunAtRest(view.pitchAU);

  useEffect(() => {
    const dialog = ref.current!;
    if (open && !dialog.open) {
      const gear = anchor.current?.getBoundingClientRect();
      if (gear) {
        dialog.style.right = `${Math.max(window.innerWidth - gear.right, 8)}px`;
        dialog.style.bottom = `${window.innerHeight - gear.top + 8}px`;
      }
      dialog.showModal();
      // As in Help: after a click the close button's ring stays off until a key is pressed.
      const close = closeRef.current!;
      if (openedByKeyboard) delete close.dataset.quietRing;
      else close.dataset.quietRing = "";
      close.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open, openedByKeyboard, anchor]);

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
      // Only presses on the backdrop land on the <dialog> itself.
      onMouseDown={(e) => {
        pressedBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pressedBackdrop.current && e.target === e.currentTarget) e.currentTarget.close();
        pressedBackdrop.current = false;
      }}
      className="glass-panel fixed top-auto left-auto m-0 w-[calc(100%-1rem)] max-w-sm rounded-2xl border-slate-700/80! p-5 text-slate-200 backdrop:bg-slate-950/40 focus-visible:outline-none"
    >
      <div className="flex items-center justify-between pb-3">
        <h2 id="settings-title" className="text-base font-bold text-white">
          Settings
        </h2>
        <button
          type="button"
          ref={closeRef}
          onClick={() => ref.current!.close()}
          className="flex size-8 items-center justify-center rounded-lg bg-slate-800/90 text-sm font-bold text-slate-300 transition hover:bg-slate-700 hover:text-white"
          aria-label="Close Settings"
        >
          ✕
        </button>
      </div>

      <div className="space-y-4">
        <section className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Labels">
          <span className={GROUP_LABEL}>Labels:</span>
          <Toggle active={view.showSymbols} onClick={() => onToggle("showSymbols")}>
            Symbols
          </Toggle>
          <Toggle active={view.showNames} onClick={() => onToggle("showNames")}>
            Names
          </Toggle>
        </section>

        <section className="space-y-1.5 border-t border-slate-700/60 pt-4">
          <Toggle
            active={view.showVelocities}
            onClick={() => onToggle("showVelocities")}
            // The arrows are drawn only with the Sun at rest, so until then the toggle would change nothing on screen.
            disabled={!atRest}
            describedBy="velocities-note"
          >
            Sun’s Velocity Arrows
          </Toggle>
          <p id="velocities-note" className="text-xs text-slate-400">
            {atRest
              ? "Arrows from the Sun showing how fast it really moves, and which way, relative to nearby stars, the galaxy, the Local Group and the cosmic microwave background."
              : "Shown only in Heliocentric, with the Sun held still."}
          </p>
        </section>
      </div>
    </dialog>
  );
}
