import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { INTRO_TIMELINE, VOICE_TAIL } from "./intro";
import { lineText, NARRATION_LINES, narrationFile, narrationKey, spokenText } from "./narration";
import { NARRATION } from "./narrationManifest";

const REBUILD = "run `npm run narration` (see the README)";

describe("the words spoken", () => {
  it("are each line's own words, with units spelled out", () => {
    for (const id of NARRATION_LINES) {
      const spoken = spokenText(lineText(id));
      expect(spoken).not.toMatch(/km\/s| /);
      expect(spoken.replace(/kilometers per second/g, "km/s").replace(/ /g, "")).toBe(lineText(id).replace(/\s/g, ""));
    }
    expect(spokenText(lineText("nearbyStars"))).toContain("19.5 kilometers per second toward Hercules");
  });

  it("change the key with the words or the voice", async () => {
    const voice = { voiceId: "v", modelId: "m", stability: 0.5, similarityBoost: 0.75, outputFormat: "mp3_44100_128" };
    const key = await narrationKey("words", voice);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(await narrationKey("words", voice)).toBe(key);
    expect(await narrationKey("other words", voice)).not.toBe(key);
    for (const change of [{ voiceId: "w" }, { modelId: "n" }, { stability: 0.6 }, { similarityBoost: 0.8 }, { outputFormat: "opus_48000_64" }]) {
      expect(await narrationKey("words", { ...voice, ...change })).not.toBe(key);
    }
  });
});

describe("the narration generated", () => {
  it(`has a clip for every line, made from its words as they are now; if not, ${REBUILD}`, async () => {
    expect(NARRATION.voice).not.toBeNull();
    expect(Object.keys(NARRATION.lines).sort()).toEqual([...NARRATION_LINES].sort());
    for (const id of NARRATION_LINES) {
      const clip = NARRATION.lines[id]!;
      expect(clip.text, `${id}'s words have changed since its clip was made`).toBe(spokenText(lineText(id)));
      expect(clip.key).toBe(await narrationKey(clip.text, NARRATION.voice!));
      expect(clip.file).toBe(narrationFile(id, clip.key));
      expect(existsSync(join("public", clip.file)), `${clip.file} is missing`).toBe(true);
      expect(clip.seconds).toBeGreaterThan(0);
    }
  });

  it("is given the time it takes by the intro's timeline", () => {
    for (const [id, , to] of INTRO_TIMELINE.subtitles) {
      const clip = NARRATION.lines[id];
      if (clip) expect(INTRO_TIMELINE.voice[id] + clip.seconds + VOICE_TAIL).toBeLessThanOrEqual(to + 1e-9);
    }
  });
});
