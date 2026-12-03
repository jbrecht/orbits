// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { INTRO_ATTRIBUTE, INTRO_SCRIPT, INTRO_SEEN_KEY } from "./introScript";

const reducedMotion = (reduce: boolean) =>
  vi.spyOn(window, "matchMedia").mockImplementation((query) => ({ matches: reduce && query.includes("reduce") }) as MediaQueryList);
const run = () => new Function(INTRO_SCRIPT)();
const marked = () => document.documentElement.hasAttribute(INTRO_ATTRIBUTE);

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute(INTRO_ATTRIBUTE);
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("the script that decides on the intro before the page paints", () => {
  it("marks a first visit", () => {
    reducedMotion(false);
    run();
    expect(marked()).toBe(true);
  });

  it("leaves a return visit alone", () => {
    reducedMotion(false);
    localStorage.setItem(INTRO_SEEN_KEY, "1");
    run();
    expect(marked()).toBe(false);
  });

  it("leaves a visitor who prefers reduced motion alone", () => {
    reducedMotion(true);
    run();
    expect(marked()).toBe(false);
  });

  it("plays no intro, and throws nothing, where storage is blocked", () => {
    reducedMotion(false);
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    expect(run).not.toThrow();
    expect(marked()).toBe(false);
  });
});
