export const THREEPENNY_LABS_URL = "https://threepennylabs.com/";

/** The studio's link, opening in a new tab, since the view isn't in the URL; the referrer is sent on purpose. */
export function ThreepennyLabsLink({ className }: { className: string }) {
  return (
    <a href={THREEPENNY_LABS_URL} target="_blank" rel="noopener" className={className}>
      Threepenny Labs
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

/**
 * The credit in the corner beside the control bar. It sits below the bar's top edge, which fits and labels already
 * keep clear of, so it isn't an obstacle; it's hidden in windows too narrow to keep it clear of the bar.
 */
export function Credit({ inert }: { inert: boolean }) {
  return (
    <p
      data-intro-hide
      inert={inert}
      className="pointer-events-none fixed right-5 bottom-5 z-20 hidden text-right text-xs leading-relaxed font-medium text-slate-400 [text-shadow:0_1px_2px_#000] min-[72rem]:block"
    >
      Brought to you by
      <br />
      <ThreepennyLabsLink className="pointer-events-auto rounded-sm font-semibold text-slate-300 underline decoration-slate-400/40 underline-offset-2 transition hover:text-white hover:decoration-slate-300/70" />
    </p>
  );
}
