import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LATE_SECONDS, Narrator, VOICE_FADE_SECONDS, type NarratorDeps } from "./narrator";

/** An AudioParam that keeps only where its last ramp ends. */
class FakeParam {
  value = 1;
  cancelScheduledValues() {}
  setValueAtTime() {}
  linearRampToValueAtTime(value: number) {
    this.value = value;
  }
}

class FakeSource {
  buffer: { name: string } | null = null;
  started = false;
  stoppedAt: number | null = null;
  onended: (() => void) | null = null;
  connect() {}
  start() {
    this.started = true;
  }
  stop(at: number) {
    this.stoppedAt = at;
  }
}

class FakeContext {
  state: AudioContextState = "suspended";
  currentTime = 0;
  destination = {};
  sources: FakeSource[] = [];
  gains: { gain: FakeParam; connect(): void }[] = [];
  closed = false;
  resume = vi.fn(async () => {
    this.state = "running";
  });
  suspend = vi.fn(async () => {
    this.state = "suspended";
  });
  async close() {
    this.closed = true;
  }
  createGain() {
    const gain = { gain: new FakeParam(), connect() {} };
    this.gains.push(gain);
    return gain;
  }
  createBufferSource() {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }
  async decodeAudioData(bytes: ArrayBuffer) {
    return { name: new TextDecoder().decode(bytes) };
  }
  /** The volume every clip goes through: the first gain made. */
  get volume() {
    return this.gains[0].gain.value;
  }
}

const LINES = { picture: { file: "/narration/picture.mp3" }, sizes: { file: "/narration/sizes.mp3" } };

let context: FakeContext;
let fetched: string[];
let doc: { hidden: boolean; listeners: Set<() => void>; addEventListener: (t: string, f: () => void) => void; removeEventListener: (t: string, f: () => void) => void };
let narrator: Narrator;

/** Lets the fetches and decodes settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  context = new FakeContext();
  fetched = [];
  doc = {
    hidden: false,
    listeners: new Set(),
    addEventListener: (_, f) => doc.listeners.add(f),
    removeEventListener: (_, f) => doc.listeners.delete(f),
  };
  const deps: NarratorDeps = {
    createContext: () => context as unknown as AudioContext,
    fetch: async (url) => {
      fetched.push(url);
      return new Response(url);
    },
    document: doc as unknown as Document,
  };
  narrator = new Narrator(LINES, deps);
});

afterEach(() => vi.useRealTimers());

/** Lets the fetches and decodes settle, with the fake timers left alone. */
async function flush() {
  vi.useRealTimers();
  await settle();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
}

describe("the narrator", () => {
  it("fetches the clips on preload, but makes no sound and no context until unlocked", async () => {
    narrator.preload();
    narrator.cue("picture");
    await flush();
    expect(fetched).toEqual(["/narration/picture.mp3", "/narration/sizes.mp3"]);
    expect(context.sources).toEqual([]);
  });

  it("plays a cued clip once unlocked, and stops the last as the next is cued", async () => {
    narrator.unlock();
    expect(context.resume).toHaveBeenCalled();
    narrator.cue("picture");
    await flush();
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0]).toMatchObject({ started: true, buffer: { name: "/narration/picture.mp3" } });
    context.currentTime = 5;
    narrator.cue("sizes");
    expect(context.sources[0].stoppedAt).toBe(5 + VOICE_FADE_SECONDS);
    await flush();
    expect(context.sources[1].buffer).toEqual({ name: "/narration/sizes.mp3" });
  });

  it.each([
    ["starts a clip ready soon after its cue", 0.2, 1],
    ["skips a clip that's ready too late, rather than start it partway through its part", LATE_SECONDS + 0.1, 0],
  ])("%s", async (_, wait, started) => {
    const pending: (() => void)[] = [];
    vi.spyOn(context, "decodeAudioData").mockImplementation(() => new Promise((r) => pending.push(() => r({ name: "late" } as never))));
    narrator.unlock();
    narrator.cue("picture");
    await flush();
    expect(pending).toHaveLength(2);
    context.currentTime += wait;
    pending.forEach((release) => release());
    await flush();
    expect(context.sources).toHaveLength(started);
  });

  it("says nothing more after stop, even for a clip still loading, and suspends until unlocked again", async () => {
    narrator.unlock();
    narrator.cue("picture");
    narrator.stop();
    vi.advanceTimersByTime(VOICE_FADE_SECONDS * 1000);
    expect(context.suspend).toHaveBeenCalledOnce();
    await flush();
    expect(context.sources).toEqual([]);
    narrator.cue("sizes");
    await flush();
    expect(context.sources).toEqual([]);
    narrator.unlock();
    expect(context.state).toBe("running");
    narrator.cue("sizes");
    await flush();
    expect(context.sources).toHaveLength(1);
  });

  it("plays a line cued again while it loads only once", async () => {
    const pending: (() => void)[] = [];
    vi.spyOn(context, "decodeAudioData").mockImplementation(() => new Promise((r) => pending.push(() => r({ name: "slow" } as never))));
    narrator.unlock();
    narrator.cue("picture");
    narrator.cue("picture");
    await flush();
    pending.forEach((release) => release());
    await flush();
    expect(context.sources).toHaveLength(1);
  });

  it("plays nothing once disposed, even a clip that finishes loading after", async () => {
    const pending: (() => void)[] = [];
    vi.spyOn(context, "decodeAudioData").mockImplementation(() => new Promise((r) => pending.push(() => r({ name: "slow" } as never))));
    narrator.unlock();
    narrator.cue("picture");
    await flush();
    narrator.dispose();
    pending.forEach((release) => release());
    await flush();
    expect(context.sources).toEqual([]);
  });

  it("loads a clip again after a failed load", async () => {
    let fail = true;
    const flaky = new Narrator(LINES, {
      createContext: () => context as unknown as AudioContext,
      fetch: async (url) => {
        fetched.push(url);
        return fail ? new Response(null, { status: 503 }) : new Response(url);
      },
      document: doc as unknown as Document,
    });
    flaky.preload();
    await flush();
    fail = false;
    flaky.unlock();
    flaky.cue("picture");
    await flush();
    expect(fetched.filter((u) => u.endsWith("picture.mp3"))).toHaveLength(2);
    expect(context.sources).toHaveLength(1);
  });

  it("fades out and suspends while paused, and resumes where it was", async () => {
    narrator.unlock();
    narrator.cue("picture");
    await flush();
    narrator.setPaused(true);
    expect(context.volume).toBe(0);
    expect(context.suspend).not.toHaveBeenCalled();
    vi.advanceTimersByTime(VOICE_FADE_SECONDS * 1000);
    expect(context.suspend).toHaveBeenCalledTimes(1);
    narrator.setPaused(false);
    expect(context.state).toBe("running");
    expect(context.volume).toBe(1);
    // The clip is the same one, carrying on: nothing was stopped or started again.
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0].stoppedAt).toBeNull();
  });

  it("doesn't suspend if it's unpaused before the fade ends", async () => {
    narrator.unlock();
    narrator.setPaused(true);
    narrator.setPaused(false);
    vi.advanceTimersByTime(1000);
    expect(context.suspend).not.toHaveBeenCalled();
  });

  it("suspends while the tab is hidden, and resumes when it's shown unless paused", () => {
    narrator.unlock();
    doc.hidden = true;
    doc.listeners.forEach((f) => f());
    vi.advanceTimersByTime(1000);
    expect(context.suspend).toHaveBeenCalledTimes(1);
    narrator.setPaused(true);
    doc.hidden = false;
    doc.listeners.forEach((f) => f());
    expect(context.volume).toBe(0);
    narrator.setPaused(false);
    expect(context.volume).toBe(1);
  });

  it("mutes by turning the volume down, so the clip keeps time, and starts muted if muted before unlock", async () => {
    narrator.unlock();
    narrator.cue("picture");
    await flush();
    narrator.setMuted(true);
    expect(context.volume).toBe(0);
    expect(context.sources[0].stoppedAt).toBeNull();
    narrator.setMuted(false);
    expect(context.volume).toBe(1);

    const other = new FakeContext();
    const muted = new Narrator(LINES, { createContext: () => other as unknown as AudioContext, fetch: async (u) => new Response(u), document: doc as unknown as Document });
    muted.setMuted(true);
    muted.unlock();
    expect(other.volume).toBe(0);
  });

  it("lets go of the tab's visibility and closes the context when disposed", () => {
    narrator.unlock();
    expect(doc.listeners.size).toBe(1);
    narrator.dispose();
    expect(doc.listeners.size).toBe(0);
    expect(context.closed).toBe(true);
  });
});
