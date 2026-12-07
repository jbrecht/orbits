/**
 * Whether to play the intro, decided before the page paints. Kept apart from
 * `intro.ts`, which the root layout would otherwise pull into the server's
 * module graph along with three.js.
 */

/** Whether the intro has been seen, kept in localStorage under this key. */
export const INTRO_SEEN_KEY = "orbits.introSeen";

/** Whether the intro's narration was muted, kept in localStorage under this key ("1" when muted), so a replay starts as it was left. */
export const INTRO_MUTED_KEY = "orbits.introMuted";

/** Set on <html> while the intro plays, which hides everything marked `data-intro-hide` and shows what's marked `data-intro-show`. */
export const INTRO_ATTRIBUTE = "data-intro";

/**
 * Run inline in <head>: on a first visit (no record that the intro was seen),
 * without reduced motion (the intro is all motion), sets `INTRO_ATTRIBUTE`,
 * so the controls never flash up before it starts. Where storage is blocked,
 * it plays no intro rather than one on every visit.
 */
export const INTRO_SCRIPT = `try{if(!localStorage.getItem(${JSON.stringify(INTRO_SEEN_KEY)})&&!matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.setAttribute(${JSON.stringify(INTRO_ATTRIBUTE)},"")}catch(e){}`;
