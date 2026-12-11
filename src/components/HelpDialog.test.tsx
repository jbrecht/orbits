// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { orbitTiltDeg } from "@/lib/orbit/sky";
import { PRESETS } from "@/lib/orbit/view";
import { THREEPENNY_LABS_URL } from "./Credit";
import { HelpDialog } from "./HelpDialog";

/** Help as the page wires it: open until the dialog reports that it closed. */
function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <HelpDialog open={open} openedByKeyboard onClose={() => setOpen(false)} />
    </>
  );
}

const dialog = () => document.querySelector("dialog")!;
const tab = (name: string) => screen.getByRole("tab", { name });
const seeing = () => tab("What You’re Seeing");
const controls = () => tab("Controls");
const panelOf = (t: HTMLElement) => document.getElementById(t.getAttribute("aria-controls")!)!;
const selectedTab = () => screen.getAllByRole("tab").find((t) => t.getAttribute("aria-selected") === "true")!;
const openHelp = () => fireEvent.click(screen.getByRole("button", { name: "Open" }));
const pressOn = (el: HTMLElement, key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(el, { key, ...init });

function renderOpen() {
  render(<Harness />);
  openHelp();
}

afterEach(cleanup);

describe("Help's tabs", () => {
  it("opens on What You’re Seeing, with focus on Close", () => {
    renderOpen();
    expect(dialog().open).toBe(true);
    expect(selectedTab()).toBe(seeing());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close Help" }));
  });

  it("is a labelled tablist whose tabs each control a panel labelled by that tab", () => {
    renderOpen();
    expect(screen.getByRole("tablist").getAttribute("aria-label")).toBe("Help topics");
    for (const t of [seeing(), controls()]) {
      const panel = panelOf(t);
      expect(panel.getAttribute("role")).toBe("tabpanel");
      expect(panel.getAttribute("aria-labelledby")).toBe(t.id);
    }
  });

  it("shows only the selected tab's panel and keeps only that tab in the Tab order", () => {
    renderOpen();
    expect(panelOf(seeing()).inert).toBe(false);
    expect(panelOf(controls()).inert).toBe(true);
    expect([seeing().tabIndex, controls().tabIndex]).toEqual([0, -1]);

    fireEvent.click(controls());
    expect(selectedTab()).toBe(controls());
    expect(panelOf(seeing()).inert).toBe(true);
    expect(panelOf(controls()).inert).toBe(false);
    expect([seeing().tabIndex, controls().tabIndex]).toEqual([-1, 0]);
  });

  it("puts each topic in its own tab", () => {
    renderOpen();
    const headings = (t: HTMLElement) => [...panelOf(t).querySelectorAll("h3")].map((h) => h.textContent);
    expect(headings(seeing())).toEqual(["The Helices", "The Sky", "The Sun’s Motions", "The Tilt", "The Orbits’ Inclinations", "Reference Frames"]);
    expect(headings(controls())).toEqual(["Camera & Keyboard", "Bodies & Labels", "Sliders, Playback & View"]);
  });

  it("says the sizes aren't to scale, and what True Sizes shows, where the picture is explained and where Settings are", () => {
    renderOpen();
    expect(panelOf(seeing()).textContent).toMatch(/sizes aren’t to scale.*turn on True Sizes in Settings.*Each shrinks to a dot, kept at least 2 pixels wide, with a dark ring.*at almost any zoom/);
    const item = [...panelOf(controls()).querySelectorAll("li")].find((li) => li.textContent!.startsWith("True Sizes:"))!;
    expect(item.textContent).toMatch(/real sizes next to their orbits, as dots.*The camera stays where it is/);
  });

  it("doesn't mention a Moon to turn on", () => {
    renderOpen();
    expect(panelOf(controls()).textContent).not.toMatch(/Moon|☽/);
    // The Sky still says where the real Moon is seen; nothing else in the picture's tab is about one drawn here.
    expect(panelOf(seeing()).textContent!.match(/[^.]*Moon[^.]*\./g)).toEqual([" From Earth, the Sun travels along that line and the Moon and planets stay close to it."]);
  });

  it.each([
    ["ArrowRight", "Controls"],
    ["ArrowLeft", "Controls"],
    ["End", "Controls"],
  ])("%s from the first tab selects and focuses %s", (key, name) => {
    renderOpen();
    seeing().focus();
    pressOn(seeing(), key);
    expect(selectedTab()).toBe(tab(name));
    expect(document.activeElement).toBe(tab(name));
  });

  it.each([["ArrowRight"], ["ArrowLeft"], ["Home"]])("%s from the last tab selects and focuses the first", (key) => {
    renderOpen();
    fireEvent.click(controls());
    controls().focus();
    pressOn(controls(), key);
    expect(selectedTab()).toBe(seeing());
    expect(document.activeElement).toBe(seeing());
  });

  it.each([["shiftKey"], ["metaKey"], ["ctrlKey"], ["altKey"]])("leaves arrows held with %s alone", (modifier) => {
    renderOpen();
    seeing().focus();
    pressOn(seeing(), "ArrowRight", { [modifier]: true });
    expect(selectedTab()).toBe(seeing());
  });

  it("opens on the first tab again after it was closed on Controls", () => {
    renderOpen();
    fireEvent.click(controls());
    act(() => dialog().close());
    expect(dialog().open).toBe(false);

    openHelp();
    expect(dialog().open).toBe(true);
    expect(selectedTab()).toBe(seeing());
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Close Help" }));
  });
});

describe("Help's scroll area", () => {
  it("is focusable by a click but not by Tab", () => {
    renderOpen();
    const area = dialog().firstElementChild as HTMLElement;
    expect(area.contains(screen.getByRole("tablist"))).toBe(true);
    // Without the attribute a div's tabIndex is -1 too, but a click can't focus it.
    expect(area.getAttribute("tabindex")).toBe("-1");
  });
});

describe("Help's credit", () => {
  it("ends What You’re Seeing, linking Threepenny Labs in a new tab that's sent the referrer", () => {
    renderOpen();
    const paragraphs = panelOf(seeing()).querySelectorAll("p");
    const last = paragraphs[paragraphs.length - 1];
    expect(last.textContent).toBe("Helical Trajectories is brought to you by Threepenny Labs (opens in a new tab).");
    const link = last.querySelector("a")!;
    expect(link.href).toBe(THREEPENNY_LABS_URL);
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener");
  });
});

describe("Help's account of the Sun's motions", () => {
  it("lists the four motions, each with its speed, direction and a source that opens in a new tab", () => {
    renderOpen();
    const panel = panelOf(seeing());
    const items = [...panel.querySelectorAll("li")].filter((li) => li.querySelector("a"));
    expect(items.map((li) => li.textContent!.split(":")[0])).toEqual([
      "Nearby stars",
      "The galaxy",
      "The Local Group",
      "The cosmic microwave background (CMB)",
    ]);
    const text = items.map((li) => li.textContent);
    expect(text[0]).toContain("19.5 km/s toward Hercules");
    expect(text[1]).toContain("251 km/s toward Cygnus");
    expect(text[2]).toContain("306 km/s toward Lacerta");
    expect(text[3]).toContain("370 km/s toward Crater");
    for (const link of items.map((li) => li.querySelector("a")!)) {
      expect(link.getAttribute("href")).toMatch(/^https:\/\/arxiv\.org\/abs\//);
      expect(link.target).toBe("_blank");
      expect(link.rel).toBe("noopener noreferrer");
      expect(link.textContent).toContain("(opens in a new tab)");
    }
  });
});

describe("Help's reference frames", () => {
  it("says what Galactic Orbit measures, not that it's drawn to scale", () => {
    renderOpen();
    const item = [...panelOf(seeing()).querySelectorAll("li")].find((li) => li.textContent!.startsWith("Galactic Orbit:"))!;
    expect(item.textContent).toBe("Galactic Orbit: The Sun’s orbit round the center of the Milky Way (~251 km/s, 52.95 AU/yr).");
  });

  it("says why the Sun's path round the galaxy is drawn straight", () => {
    renderOpen();
    expect(panelOf(seeing()).textContent).toContain(
      "the Sun’s straight path. Around the galaxy the Sun really follows a curve, but one orbit of the galaxy takes about 200 million years, so over the longest span drawn here, 100 years, the curve is far too gentle to see.",
    );
  });
});

describe("Help's claim that Earth never turns back at Nearby Stars", () => {
  const lsr = PRESETS.find((p) => p.id === "lsr")!;
  const sinTilt = Math.sin((orbitTiltDeg("lsr") * Math.PI) / 180);
  const earthAUPerYear = 2 * Math.PI;

  it("holds: Earth's fastest motion against the Sun's path is slower than the Sun", () => {
    expect(earthAUPerYear * sinTilt).toBeLessThan(lsr.pitchAU);
  });
});
