import { expect, test, type Page } from "@playwright/test";
import { boxOf, openApp, settingsDialog } from "./app";

/** SettingsDialog places itself this far above the gear. */
const GAP = 8;

function gear(page: Page) {
  return page.getByRole("button", { name: "Settings", exact: true });
}

async function expectAnchored(page: Page) {
  const g = await boxOf(gear(page));
  const d = await boxOf(settingsDialog(page));
  expect(Math.abs(d.bottom - (g.top - GAP)), "dialog's bottom sits just above the gear").toBeLessThanOrEqual(1);
  expect(Math.abs(d.right - g.right), "dialog's right edge lines up with the gear's").toBeLessThanOrEqual(1);
}

test.beforeEach(async ({ page }) => {
  await openApp(page);
});

test("opens just above the gear, and stays there as the window is resized", async ({ page }) => {
  await gear(page).click();
  await expect(settingsDialog(page)).toBeVisible();
  await expectAnchored(page);

  // The bar is centred, so the gear moves with the window's width.
  const before = await boxOf(gear(page));
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width - 240, height: size.height - 100 });
  const after = await boxOf(gear(page));
  expect(Math.abs(after.right - before.right), "the gear moved").toBeGreaterThan(50);
  // The dialog follows on the window's resize event, which may land a frame later.
  await expect(() => expectAnchored(page)).toPass({ timeout: 2000 });

  await page.setViewportSize(size);
  await expect(() => expectAnchored(page)).toPass({ timeout: 2000 });
});

test("Escape closes it and gives focus back to the gear", async ({ page }) => {
  await gear(page).click();
  await expect(settingsDialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settingsDialog(page)).toBeHidden();
  await expect(gear(page)).toBeFocused();
});

test("the ✕ button closes it", async ({ page }) => {
  await gear(page).click();
  await page.getByRole("button", { name: "Close Settings" }).click();
  await expect(settingsDialog(page)).toBeHidden();
});

test("a click on the backdrop closes it", async ({ page }) => {
  await gear(page).click();
  await expect(settingsDialog(page)).toBeVisible();
  const size = page.viewportSize()!;
  await page.mouse.click(size.width / 2, size.height / 3);
  await expect(settingsDialog(page)).toBeHidden();
});

test("KNOWN BUG: a click in the dialog's own padding closes it", async ({ page }) => {
  // The click handler takes any click on the <dialog> element for the backdrop's, its padding's too. This pins
  // what happens today, so it goes red once that's fixed: then assert the dialog stays open, and rename the test.
  await gear(page).click();
  await expect(settingsDialog(page)).toBeVisible();
  const d = await boxOf(settingsDialog(page));
  // The left padding, halfway down (its corners are rounded off, and a click there would land on the backdrop).
  await page.mouse.click(d.left + 6, (d.top + d.bottom) / 2);
  await expect(settingsDialog(page)).toBeHidden();
});

test("Tab reaches the unavailable velocity-arrows toggle, which says why and does nothing", async ({ page }) => {
  // Nearby Stars, the page's frame on load: the Sun moves, so the arrows can't be drawn.
  await gear(page).press("Enter");
  await expect(page.getByRole("button", { name: "Close Settings" })).toBeFocused();

  const order = ["Symbols", "Names", "True Sizes", "Sun’s Velocity Arrows"];
  for (const name of order) {
    await page.keyboard.press("Tab");
    await expect(settingsDialog(page).getByRole("button", { name, exact: true })).toBeFocused();
  }

  const arrows = settingsDialog(page).getByRole("button", { name: "Sun’s Velocity Arrows" });
  await expect(arrows).toHaveAttribute("aria-disabled", "true");
  await expect(arrows).toHaveAccessibleDescription("Shown only in Heliocentric, with the Sun held still.");
  await expect(arrows).toHaveAttribute("aria-pressed", "false");
  // Checked after each key: on a working toggle, Space and Enter would each turn it, and back.
  await page.keyboard.press("Space");
  await expect(arrows).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Enter");
  await expect(arrows).toHaveAttribute("aria-pressed", "false");
  await expect(settingsDialog(page)).toBeVisible();
});
