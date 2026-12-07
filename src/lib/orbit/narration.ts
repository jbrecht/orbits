import { CHOICE_TEXT, SUBTITLE_TEXT } from "./intro";
import type { NarrationLineId, NarrationVoice } from "./narrationManifest";

/** Every line the intro speaks, in order. */
export const NARRATION_LINES: readonly NarrationLineId[] = ["picture", "sizes", "notStill", "nearbyStars", "outerPlanets", "galaxy", "choice"];

/** The words a line shows. */
export function lineText(id: NarrationLineId): string {
  return id === "choice" ? CHOICE_TEXT : SUBTITLE_TEXT[id];
}

/** What's written for the eye and would be read out wrong. */
const SPOKEN: readonly (readonly [RegExp, string])[] = [
  [/ /g, " "],
  [/\bkm\/s\b/g, "kilometers per second"],
];

/** The words sent to be spoken for a line's text: the same words, with units spelled out. */
export function spokenText(text: string): string {
  return SPOKEN.reduce((s, [written, spoken]) => s.replace(written, spoken), text);
}

/** A hash of the words and everything about the voice that changes how they sound, so a clip is made again only when one of them changes. */
export async function narrationKey(text: string, voice: NarrationVoice): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([text, voice.voiceId, voice.modelId, voice.stability, voice.similarityBoost, voice.outputFormat]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Where a line's clip is served, named by its key so a browser never keeps an old clip for new words. */
export function narrationFile(id: NarrationLineId, key: string): string {
  return `/narration/${id}.${key.slice(0, 12)}.mp3`;
}
