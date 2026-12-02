import type { ReactNode } from "react";

export const BUTTON = "rounded-lg py-1.5 text-xs transition disabled:opacity-50";
export const IDLE = "border border-slate-700 bg-slate-800/90 hover:border-slate-600 hover:bg-slate-700";
/** The "on" look shared by the presets, the toggles and the View buttons. Colour is kept for the bodies. */
export const ACTIVE = "border border-transparent bg-slate-200 text-slate-950 hover:bg-white";
export const GROUP_LABEL = "mr-1 text-xs font-semibold text-slate-400";

export function Toggle({
  active,
  onClick,
  children,
  disabled,
  title,
  keyShortcuts,
  describedBy,
  unavailable = false,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  title?: string;
  keyShortcuts?: string;
  describedBy?: string;
  /** Dimmed and inert like `disabled`, but still reached with Tab, so its description, which says why, is read. */
  unavailable?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-describedby={describedBy}
      aria-disabled={unavailable || undefined}
      onClick={unavailable ? undefined : onClick}
      disabled={disabled}
      title={title}
      aria-keyshortcuts={keyShortcuts}
      className={`${BUTTON} px-2.5 aria-disabled:cursor-default aria-disabled:opacity-50 ${
        active
          ? `${ACTIVE} font-semibold aria-disabled:hover:bg-slate-200`
          : `${IDLE} font-medium text-slate-300 aria-disabled:hover:border-slate-700 aria-disabled:hover:bg-slate-800/90`
      }`}
    >
      {children}
    </button>
  );
}
