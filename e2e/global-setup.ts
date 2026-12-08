import { readFileSync } from "node:fs";
import path from "node:path";
import type { FullConfig } from "@playwright/test";

/**
 * Checks the server on the suite's port serves this checkout's build. Playwright takes any server that answers
 * there as its own once it has started the build, so another checkout's run, coming up while this one builds,
 * would otherwise be tested in its place.
 */
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL!;
  const collision = (build: string) =>
    new Error(`The server at ${baseURL} isn't serving this checkout's build (${build}): another checkout's test:e2e holds the port. Wait for it to finish.`);
  let buildId: string;
  try {
    buildId = readFileSync(path.join(path.dirname(config.configFile!), ".next", "BUILD_ID"), "utf8").trim();
  } catch {
    // This checkout's build hasn't finished, yet a server answered.
    throw collision("not built yet");
  }
  const response = await fetch(`${baseURL}/_next/static/${buildId}/_buildManifest.js`);
  if (!response.ok) throw collision(buildId);
}
