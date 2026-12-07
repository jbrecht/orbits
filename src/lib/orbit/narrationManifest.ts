import type { SubtitleId } from "./intro";
import manifest from "./narration.json";

/** The lines the intro speaks: each subtitle's, and the closing choice's. */
export type NarrationLineId = SubtitleId | "choice";

/** The voice every clip was generated with, as ElevenLabs takes it. */
export interface NarrationVoice {
  voiceId: string;
  modelId: string;
  stability: number;
  similarityBoost: number;
  outputFormat: string;
}

/** One line's clip: the words sent, a hash of them and the voice (`narrationKey`), where it's served and how long it runs. */
export interface NarrationClip {
  text: string;
  key: string;
  file: string;
  seconds: number;
}

/** What `scripts/build-narration.mts` last generated. */
export interface NarrationManifest {
  voice: NarrationVoice | null;
  lines: Partial<Record<NarrationLineId, NarrationClip>>;
}

export const NARRATION: NarrationManifest = manifest as NarrationManifest;

/** How long each line generated runs, for the timeline to hold its part. */
export function narrationClipSeconds(from: NarrationManifest = NARRATION): Partial<Record<NarrationLineId, number>> {
  return Object.fromEntries(Object.entries(from.lines).map(([id, clip]) => [id, clip.seconds]));
}
