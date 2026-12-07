// Generates the intro's narration with ElevenLabs: one MP3 per line in public/narration/, and
// src/lib/orbit/narration.json, which records each clip's words, key and measured length for the
// intro's timeline (src/lib/orbit/intro.ts holds a part whose clip runs longer than it).
//
//   npm run narration -- --dry-run   # what would be generated, and how many characters billed
//   npm run narration
//
// Reads ELEVENLABS_API_KEY, and ELEVENLABS_VOICE_ID if set (Helen's otherwise), from the environment or
// .env. A line whose words and voice haven't changed since it was generated is never sent again. Needs
// ffprobe (Homebrew's ffmpeg) to measure each clip.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { lineText, NARRATION_LINES, narrationFile, narrationKey, spokenText } from "../src/lib/orbit/narration";
import type { NarrationClip, NarrationManifest, NarrationVoice } from "../src/lib/orbit/narrationManifest";

const MANIFEST = "src/lib/orbit/narration.json";
const PUBLIC = "public";
const CLIPS = join(PUBLIC, "narration");
/** The ElevenLabs voice "Helen". */
const HELEN = "ImnfuV8oxhB7ya99oJfc";

const dryRun = process.argv.includes("--dry-run");
if (existsSync(".env")) process.loadEnvFile(".env");

const voice: NarrationVoice = {
  voiceId: process.env.ELEVENLABS_VOICE_ID || HELEN,
  modelId: "eleven_turbo_v2_5",
  stability: 0.5,
  similarityBoost: 0.75,
  outputFormat: "mp3_44100_128",
};

const old = JSON.parse(readFileSync(MANIFEST, "utf8")) as NarrationManifest;
const lines: NarrationManifest["lines"] = {};
const toMake: { id: (typeof NARRATION_LINES)[number]; text: string; key: string; file: string }[] = [];
for (const id of NARRATION_LINES) {
  const text = spokenText(lineText(id));
  const key = await narrationKey(text, voice);
  const kept = old.lines[id];
  if (kept && kept.key === key && existsSync(join(PUBLIC, kept.file))) lines[id] = kept;
  else toMake.push({ id, text, key, file: narrationFile(id, key) });
}

const characters = toMake.reduce((n, line) => n + line.text.length, 0);
for (const line of toMake) console.log(`${line.id}: ${line.text}`);
console.log(`${toMake.length} of ${NARRATION_LINES.length} lines to generate, ${characters} characters, voice ${voice.voiceId}.`);
if (dryRun || toMake.length === 0) process.exit(0);

const apiKey = process.env.ELEVENLABS_API_KEY;
if (!apiKey) {
  console.error("ELEVENLABS_API_KEY isn't set, in the environment or .env.");
  process.exit(1);
}

/** Written after each clip, so a run that fails partway keeps the clips already paid for. */
function writeManifest(): NarrationManifest {
  const manifest: NarrationManifest = { voice, lines: Object.fromEntries(NARRATION_LINES.filter((id) => lines[id]).map((id) => [id, lines[id]])) };
  writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

mkdirSync(CLIPS, { recursive: true });
for (const line of toMake) {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice.voiceId)}?output_format=${voice.outputFormat}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "xi-api-key": apiKey, "content-type": "application/json", accept: "audio/mpeg" },
    body: JSON.stringify({
      text: line.text,
      model_id: voice.modelId,
      voice_settings: { stability: voice.stability, similarity_boost: voice.similarityBoost },
    }),
  });
  if (!response.ok) {
    // Only the status and ElevenLabs' error code: its error's text isn't printed, in case it ever quotes the request.
    const code = await response
      .json()
      .then((body: { detail?: { status?: unknown } }) => body?.detail?.status)
      .catch(() => undefined);
    console.error(`${line.id}: ElevenLabs answered ${response.status}${typeof code === "string" ? ` (${code})` : ""}.`);
    process.exit(1);
  }
  const path = join(PUBLIC, line.file);
  writeFileSync(path, Buffer.from(await response.arrayBuffer()));
  const seconds = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path], { encoding: "utf8" }).trim());
  if (!(seconds > 0)) throw new Error(`${line.id}: ffprobe couldn't measure ${path}`);
  const clip: NarrationClip = { text: line.text, key: line.key, file: line.file, seconds: Math.round(seconds * 1000) / 1000 };
  lines[line.id] = clip;
  writeManifest();
  console.log(`${line.id}: ${clip.seconds} s`);
}

const manifest = writeManifest();
const kept = new Set(Object.values(manifest.lines).map((clip) => clip.file.split("/").pop()));
for (const name of readdirSync(CLIPS)) if (name.endsWith(".mp3") && !kept.has(name)) unlinkSync(join(CLIPS, name));
console.log(`Wrote ${MANIFEST}.`);
