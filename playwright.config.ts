import { defineConfig, devices } from "@playwright/test";

/** In orbits's block (3300–3399) in rig's ports.md, off `npm run dev`'s 3300, so the suite runs beside a dev server. */
const PORT = 3302;

// The browser suite: what lands where on screen, which happy-dom can't lay out.
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: true,
  // A test presses up to three View buttons, each waiting for its fit to settle: about 10 s on an idle machine,
  // three times that while another session's browser tests load it.
  timeout: 90_000,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Paused, with no intro: what's drawn holds still once a fit has settled.
    reducedMotion: "reduce",
    // With the clock fixed at noon UTC (`FIXED_DATE`), the date drawn is the same day everywhere.
    timezoneId: "UTC",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "1440x900", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "1280x800", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    // Built afresh each run, so the suite never tests a stale build.
    command: `npx next build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    // Never test some other server that happens to hold the port.
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
