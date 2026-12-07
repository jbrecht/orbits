import { NARRATION, type NarrationClip, type NarrationLineId } from "./narrationManifest";

/** How long the voice takes to fade out as it's stopped, paused or muted, and back in, so it never clicks. */
export const VOICE_FADE_SECONDS = 0.1;
/** A clip not ready this long after its cue is skipped rather than started mid-part. */
export const LATE_SECONDS = 0.5;

type Context = Pick<AudioContext, "state" | "currentTime" | "destination" | "resume" | "suspend" | "close" | "createGain" | "createBufferSource" | "decodeAudioData">;

export interface NarratorDeps {
  createContext: () => Context;
  fetch: (url: string) => Promise<Response>;
  document: Pick<Document, "hidden" | "addEventListener" | "removeEventListener">;
}

/**
 * Plays the intro's spoken lines, one at a time as the intro cues them, through
 * one Web Audio context. Browsers start sound only from a click or a key, so
 * the context is made, or resumed, by `unlock`, which must be called from
 * within one. The context is suspended while the intro is paused or the tab is
 * hidden, so a clip resumes where it left off, in step with the scene's clock.
 * Muting turns the volume down rather than stopping the clip, so unmuting
 * picks up mid-line.
 */
export class Narrator {
  private context: Context | null = null;
  private volume: GainNode | null = null;
  private readonly bytes = new Map<NarrationLineId, Promise<ArrayBuffer | null>>();
  private readonly buffers = new Map<NarrationLineId, Promise<AudioBuffer | null>>();
  private playing: { source: AudioBufferSourceNode; fade: GainNode } | null = null;
  /** Counts cues, so a clip still loading is played only if it's still the latest cue. */
  private cues = 0;
  /** Between `stop` and the next `unlock`: nothing to say, so the context is suspended. */
  private stopped = false;
  private paused = false;
  private muted = false;
  private suspendTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onVisibility = () => this.apply();

  constructor(
    private readonly lines: Partial<Record<NarrationLineId, Pick<NarrationClip, "file">>> = NARRATION.lines,
    private readonly deps: NarratorDeps = { createContext: () => new AudioContext(), fetch: (url) => fetch(url), document },
  ) {}

  /** Starts fetching every clip, so the first is ready when it's cued. Needs no click; decoding waits for `unlock`. */
  preload() {
    for (const [id, clip] of Object.entries(this.lines) as [NarrationLineId, Pick<NarrationClip, "file">][]) {
      if (this.bytes.has(id)) continue;
      const bytes = this.deps
        .fetch(clip.file)
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .catch(() => null);
      this.bytes.set(id, bytes);
      // A failed load is tried again on the next preload, rather than leaving the line silent for the rest of the visit.
      void bytes.then((b) => {
        if (b === null && this.bytes.get(id) === bytes) {
          this.bytes.delete(id);
          this.buffers.delete(id);
        }
      });
    }
  }

  /** Lets sound play: call it from within a click or key handler, before anything is cued. */
  unlock() {
    if (!this.context) {
      let context: Context;
      try {
        context = this.deps.createContext();
      } catch {
        // No Web Audio: the intro plays with its subtitles alone.
        return;
      }
      const volume = context.createGain();
      volume.gain.value = this.muted ? 0 : 1;
      volume.connect(context.destination);
      this.context = context;
      this.volume = volume;
      this.deps.document.addEventListener("visibilitychange", this.onVisibility);
    }
    // Resumed here, within the click, even if paused: a context resumed once may be suspended and resumed again later without one.
    this.stopped = false;
    void this.context.resume();
    this.preload();
    for (const id of this.bytes.keys()) void this.buffer(id);
    this.apply();
  }

  /** Stops whatever is being said and says line `id` from its start, if its clip is ready in time. */
  cue(id: NarrationLineId) {
    this.fadeOut();
    const cue = ++this.cues;
    const context = this.context;
    if (!context || this.stopped) return;
    const at = context.currentTime;
    void this.buffer(id).then((buffer) => {
      if (!buffer || this.cues !== cue || this.context !== context || context.currentTime - at > LATE_SECONDS) return;
      const fade = context.createGain();
      fade.connect(this.volume!);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(fade);
      source.start();
      this.playing = { source, fade };
      source.onended = () => {
        if (this.playing?.source === source) this.playing = null;
      };
    });
  }

  /** Holds the voice where it is, or lets it go on. */
  setPaused(paused: boolean) {
    this.paused = paused;
    this.apply();
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.apply();
  }

  /** Stops whatever is being said, and says nothing more until `unlock` is called again; the context is suspended meanwhile, so it doesn't keep the audio device awake. */
  stop() {
    this.cues++;
    this.stopped = true;
    this.fadeOut();
    this.apply();
  }

  dispose() {
    this.stop();
    if (this.suspendTimer) clearTimeout(this.suspendTimer);
    this.deps.document.removeEventListener("visibilitychange", this.onVisibility);
    void this.context?.close();
    this.context = null;
  }

  private buffer(id: NarrationLineId): Promise<AudioBuffer | null> {
    const context = this.context;
    const bytes = this.bytes.get(id);
    if (!context || !bytes) return Promise.resolve(null);
    let buffer = this.buffers.get(id);
    if (!buffer) {
      // decodeAudioData takes the bytes over, so it's given a copy, leaving them for a context made later.
      buffer = bytes.then((b) => (b ? context.decodeAudioData(b.slice(0)) : null)).catch(() => null);
      this.buffers.set(id, buffer);
    }
    return buffer;
  }

  private fadeOut() {
    const playing = this.playing;
    if (!playing || !this.context) return;
    this.playing = null;
    const now = this.context.currentTime;
    ramp(playing.fade.gain, 0, now);
    playing.source.stop(now + VOICE_FADE_SECONDS);
  }

  /** Runs the context while the intro plays in a tab that's shown, and suspends it, once the voice has faded, otherwise or once stopped. */
  private apply() {
    const context = this.context;
    if (!context || !this.volume) return;
    if (this.suspendTimer) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    const target = this.muted ? 0 : 1;
    if (!this.stopped && !this.paused && !this.deps.document.hidden) {
      void context.resume();
      ramp(this.volume.gain, target, context.currentTime);
      return;
    }
    ramp(this.volume.gain, 0, context.currentTime);
    this.suspendTimer = setTimeout(() => {
      this.suspendTimer = null;
      void context.suspend();
    }, VOICE_FADE_SECONDS * 1000);
  }
}

/** Moves `param` to `value` over `VOICE_FADE_SECONDS` from `now`. */
function ramp(param: AudioParam, value: number, now: number) {
  param.cancelScheduledValues(now);
  param.setValueAtTime(param.value, now);
  param.linearRampToValueAtTime(value, now + VOICE_FADE_SECONDS);
}
