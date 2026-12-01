import type { ReactNode } from "react";

export const BUTTON = "rounded-lg py-1.5 text-xs transition disabled:opacity-50";
export const IDLE = "border border-slate-700 bg-slate-800/90 hover:border-slate-600 hover:bg-slate-700";
/** The "on" look shared by the presets, the Show toggles and the View buttons. Colour is kept for the bodies. */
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
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  title?: string;
  keyShortcuts?: string;
  describedBy?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-describedby={describedBy}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-keyshortcuts={keyShortcuts}
      className={`${BUTTON} px-2.5 ${
        active
          ? `${ACTIVE} font-semibold`
          : `${IDLE} font-medium text-slate-300`
      }`}
    >
      {children}
    </button>
  );
}
