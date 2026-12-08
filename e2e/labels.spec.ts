import { expect, test, type Page } from "@playwright/test";
import {
  boxOf,
  choosePreset,
  controlBar,
  FIXED_DATE,
  openApp,
  overlap,
  pressView,
  settingsDialog,
  shownLabels,
  type Box,
  type ShownLabel,
} from "./app";

/** Sub-pixel rounding between a label's box and a panel's. */
const TOLERANCE_PX = 0.5;

const FRAMES = [
  { preset: "Nearby Stars (LSR)", views: ["Angled", "Along Path", "Side"] },
  { preset: "Galactic Orbit", views: ["Angled", "Along Path", "Side"] },
  { preset: "Heliocentric", views: ["Face-on"] },
];

const EVERY_BODY = ["sun", "earth", "mercury", "venus", "mars", "jupiter", "saturn", "uranus", "neptune"];

const PLANETS = [
  { name: "Earth alone", toggles: [], bodies: ["sun", "earth"] },
  { name: "every planet", toggles: ["Inner Planets", "Outer Planets"], bodies: EVERY_BODY },
];

/** Where the bodies are along their orbits: the fixed date, and half a year on, when Earth is across the Sun. */
const DATES = [FIXED_DATE, "2027-06-01T12:00:00Z"];

async function panels(page: Page): Promise<Record<string, Box>> {
  return {
    "info panel": await boxOf(page.locator("header")),
    "Help button": await boxOf(page.getByRole("button", { name: "Help", exact: true })),
    "control bar": await boxOf(controlBar(page)),
  };
}

function expectClear(labels: ShownLabel[], obstacles: Record<string, Box>, view: string, viewport: { width: number; height: number }) {
  for (const label of labels) {
    const { box } = label;
    const inside = box.left >= 0 && box.top >= 0 && box.right <= viewport.width && box.bottom <= viewport.height;
    expect(inside, `${view}: ${label.id}'s label inside the window`).toBe(true);
    for (const [panel, panelBox] of Object.entries(obstacles)) {
      expect(overlap(box, panelBox), `${view}: ${label.id}'s label under the ${panel}`).toBeLessThanOrEqual(TOLERANCE_PX);
    }
  }
}

async function showPlanets(page: Page, toggles: string[]) {
  for (const toggle of toggles) {
    const button = page.getByRole("group", { name: "Show" }).getByRole("button", { name: toggle });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
  }
}

/** Presses each View, and checks every body's label, and the arrow's, is shown, inside the window and clear of the panels. */
async function checkEachView(page: Page, preset: string, views: string[], bodies: string[]) {
  await choosePreset(page, preset);
  const obstacles = await panels(page);
  const viewport = page.viewportSize()!;
  for (const view of views) {
    await pressView(page, view);
    const labels = await shownLabels(page, "body");
    // Faded ones count: they're drawn, at a lower opacity.
    expect(labels.map((l) => l.id).sort(), `${view}: every body's label is shown`).toEqual([...bodies].sort());
    expectClear(labels, obstacles, view, viewport);
    const apex = await shownLabels(page, "apex");
    // The arrow's label is hidden when looking within 20° of the arrow (Along Path) and with the Sun at rest (Face-on).
    expect(apex.length, `${view}: the arrow's label is shown`).toBe(view === "Angled" || view === "Side" ? 1 : 0);
    expectClear(apex, obstacles, view, viewport);
  }
}

for (const date of DATES) {
  for (const { name, toggles, bodies } of PLANETS) {
    for (const { preset, views } of FRAMES) {
      test(`on ${date.slice(0, 10)}, after each View fit at ${preset} with ${name}, every label is clear of the panels`, async ({ page }) => {
        await openApp(page, date);
        await showPlanets(page, toggles);
        await checkEachView(page, preset, views, bodies);
      });
    }
  }
}

for (const { preset, views } of FRAMES) {
  test(`in True Sizes, after each View fit at ${preset} with every planet, every label is clear of the panels`, async ({ page }) => {
    await openApp(page);
    await showPlanets(page, PLANETS[1].toggles);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const trueSizes = settingsDialog(page).getByRole("button", { name: "True Sizes" });
    await trueSizes.click();
    await expect(trueSizes).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(settingsDialog(page)).toBeHidden();
    await checkEachView(page, preset, views, EVERY_BODY);
  });
}
