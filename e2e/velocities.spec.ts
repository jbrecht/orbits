import { expect, test, type Page } from "@playwright/test";
import { choosePreset, openApp, settingsDialog, settled, shownLabels } from "./app";

/** Where the Sun's and Earth's labels sit, as a stand-in for where the camera is. */
async function bodyLabelCentres(page: Page) {
  const labels = await shownLabels(page, "body");
  const centre = (id: string) => {
    const l = labels.find((label) => label.id === id);
    if (!l) throw new Error(`${id}'s label isn't shown`);
    return { x: (l.box.left + l.box.right) / 2, y: (l.box.top + l.box.bottom) / 2 };
  };
  return { sun: centre("sun"), earth: centre("earth") };
}

function spread(c: Awaited<ReturnType<typeof bodyLabelCentres>>) {
  return Math.hypot(c.earth.x - c.sun.x, c.earth.y - c.sun.y);
}

async function toggleArrows(page: Page, on: boolean) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const toggle = settingsDialog(page).getByRole("button", { name: "Sun’s Velocity Arrows" });
  await expect(toggle).not.toHaveAttribute("aria-disabled", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", String(on));
  await page.keyboard.press("Escape");
  await expect(settingsDialog(page)).toBeHidden();
  await settled(page);
}

test("in Heliocentric the velocity arrows are off by default, draw with their labels once on, and refit when turned off", async ({ page }) => {
  await openApp(page);
  await choosePreset(page, "Heliocentric");
  await expect(page.getByRole("group", { name: "View" }).getByRole("button", { name: "Face-on" })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(settingsDialog(page).getByRole("button", { name: "Sun’s Velocity Arrows" })).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("Escape");
  expect(await shownLabels(page, "velocity"), "no arrow is named before they're turned on").toEqual([]);
  const off = await bodyLabelCentres(page);

  await toggleArrows(page, true);
  // An arrow is drawn only while it's named, so its label shows that it's drawn.
  const named = await shownLabels(page, "velocity");
  expect(named.length, "arrows named once turned on").toBeGreaterThan(0);
  const on = await bodyLabelCentres(page);
  // The fit makes room for the arrows, which reach past Earth's orbit, so the camera pulls back.
  expect(spread(on), "the fit pulled back for the arrows").toBeLessThan(spread(off) * 0.9);

  await toggleArrows(page, false);
  expect(await shownLabels(page, "velocity"), "no arrow is named once they're turned off").toEqual([]);
  const offAgain = await bodyLabelCentres(page);
  // With Face-on still pressed, turning them off refits to the view without them.
  for (const body of ["sun", "earth"] as const) {
    expect(Math.abs(offAgain[body].x - off[body].x), `${body}'s label back across`).toBeLessThanOrEqual(1);
    expect(Math.abs(offAgain[body].y - off[body].y), `${body}'s label back down`).toBeLessThanOrEqual(1);
  }
});
