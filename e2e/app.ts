import { expect, type Locator, type Page } from "@playwright/test";

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ShownLabel {
  id: string;
  text: string;
  box: Box;
}

/**
 * The moment the page loads at, which sets where each body is drawn (t = 0 is when the page loads), so a test
 * checks the same layout every day. Timers and animation frames still run.
 */
export const FIXED_DATE = "2026-12-01T12:00:00Z";

/** Opens the page with the intro already seen at `date`, and waits for the scene to place Earth's label. */
export async function openApp(page: Page, date: string = FIXED_DATE) {
  await page.clock.setFixedTime(new Date(date));
  await page.addInitScript(() => localStorage.setItem("orbits.introSeen", "1"));
  await page.goto("/");
  const earth = page.locator('[data-label="body"][data-id="earth"]');
  const noWebGL = page.getByText("This view needs WebGL 2");
  // The warning appears only once the page has hydrated and tried WebGL, so wait for either outcome.
  await expect(earth.and(page.locator('[style*="opacity: 1"]')).or(noWebGL)).toBeVisible();
  await expect(noWebGL).toHaveCount(0);
  await expect(earth).toHaveCSS("opacity", "1");
  // The control bar draws the date t = 0 stands for: proof the clock was fixed.
  const at = new Date(date);
  const month = at.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
  await expect(page.getByRole("timer", { name: "Date drawn" })).toHaveText(`${String(at.getUTCDate()).padStart(2, "0")} ${month} ${at.getUTCFullYear()}`);
  await settled(page);
}

/**
 * Waits until every label holds still, in place and opacity, for `frames` animation frames in a row:
 * a fit glides the camera, and a velocity label eases in and out.
 */
export async function settled(page: Page, frames = 20) {
  await page.evaluate(
    (frames) =>
      new Promise<void>((resolve, reject) => {
        const snapshot = () =>
          [...document.querySelectorAll<HTMLElement>("[data-label]")]
            .map((el) => `${el.style.opacity}@${el.style.left},${el.style.top}`)
            .join("|");
        let last = snapshot();
        let still = 0;
        const deadline = performance.now() + 30_000;
        const step = () => {
          const now = snapshot();
          still = now === last ? still + 1 : 0;
          last = now;
          if (still >= frames) resolve();
          else if (performance.now() > deadline) reject(new Error("labels never held still"));
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    frames,
  );
}

/** The labels of one kind the scene shows now (any opacity above 0, faded ones included), with their boxes on screen. */
export async function shownLabels(page: Page, kind: "body" | "apex" | "velocity"): Promise<ShownLabel[]> {
  return page.evaluate((kind) => {
    // A hidden container (labels off in Settings) gives every label an empty box.
    return [...document.querySelectorAll<HTMLElement>(`[data-label="${kind}"]`)]
      .filter((el) => Number(el.style.opacity || "0") > 0 && el.offsetParent !== null)
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { id: el.dataset.id ?? kind, text: el.textContent ?? "", box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom } };
      });
  }, kind);
}

export async function boxOf(locator: Locator): Promise<Box> {
  const r = await locator.boundingBox();
  if (!r) throw new Error(`${locator} has no box`);
  return { left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height };
}

/** How far two boxes overlap, as the smaller of the overlap's width and height; 0 or less when they don't. */
export function overlap(a: Box, b: Box): number {
  return Math.min(Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
}

export function controlBar(page: Page) {
  return page.locator("footer");
}

export function settingsDialog(page: Page) {
  return page.getByRole("dialog", { name: "Settings" });
}

/** Clicks a View button and waits for its fit to settle. */
export async function pressView(page: Page, name: string) {
  const button = page.getByRole("group", { name: "View" }).getByRole("button", { name, exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await settled(page);
}

export async function choosePreset(page: Page, name: string) {
  const button = page.getByRole("group", { name: "Reference frame" }).getByRole("button", { name });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await settled(page);
}
