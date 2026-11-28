// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ViewState } from "@/lib/orbit/view";

const scene = vi.hoisted(() => ({
  created: vi.fn(),
  update: vi.fn<(view: ViewState) => void>(),
  fitCamera: vi.fn<(keepAngle: boolean) => void>(),
  dispose: vi.fn(),
}));

vi.mock("@/lib/orbit/scene/OrbitScene", () => ({
  OrbitScene: class {
    constructor() {
      scene.created();
    }
    update = scene.update;
    fitCamera = scene.fitCamera;
    dispose = scene.dispose;
  },
}));

/** Renders the page with or without WebGL 2. Its support is probed once per module, so each render imports it afresh. */
async function renderPage({ webgl = true } = {}) {
  vi.resetModules();
  const context = webgl ? ({ getExtension: () => null } as unknown as RenderingContext) : null;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context);
  const { HelixVisualization } = await import("./HelixVisualization");
  render(<HelixVisualization />);
}

const press = (key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(document.body, { key, ...init });
const lastView = () => scene.update.mock.lastCall![0];
const playButton = () => screen.getByRole("button", { name: /^(play|pause)$/i });
const resetButton = () => screen.getByRole("button", { name: "Reset View" });
const helpDialog = () => document.querySelector("dialog")!;

/** One fit, made after the scene was given the view it fits. */
function expectFitAfterUpdate(keepAngle: boolean) {
  expect(scene.fitCamera).toHaveBeenCalledExactlyOnceWith(keepAngle);
  expect(scene.update.mock.invocationCallOrder.at(-1)!).toBeLessThan(scene.fitCamera.mock.invocationCallOrder[0]);
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("camera refits", () => {
  it.each([
    ["Sun Speed", "pitchAU"],
    ["Time Span", "spanYears"],
  ] as const)("letting go of %s refits and keeps the camera's angle", async (label, field) => {
    await renderPage();
    const slider = screen.getByLabelText(label);

    fireEvent.input(slider, { target: { value: "5" } });
    expect(scene.fitCamera).not.toHaveBeenCalled();

    fireEvent.change(slider);
    expect(lastView()[field]).toBe(5);
    expectFitAfterUpdate(true);
  });

  it("a preset refits and resets the angle", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Galactic Orbit" }));
    expect(lastView().preset).toBe("galactic");
    expectFitAfterUpdate(false);
  });

  it("Reset View refits and resets the angle", async () => {
    await renderPage();
    fireEvent.click(resetButton());
    expectFitAfterUpdate(false);
  });

  it("R refits and resets the angle", async () => {
    await renderPage();
    press("r");
    expectFitAfterUpdate(false);
  });
});

describe("shortcuts", () => {
  it("Space toggles playback, ignoring key repeat", async () => {
    await renderPage();
    expect(lastView().isPlaying).toBe(true);

    press(" ");
    expect(lastView().isPlaying).toBe(false);

    press(" ", { repeat: true });
    expect(lastView().isPlaying).toBe(false);

    press(" ");
    expect(lastView().isPlaying).toBe(true);
  });

  it("? opens the help dialog", async () => {
    await renderPage();
    expect(helpDialog().open).toBe(false);
    press("?");
    expect(helpDialog().open).toBe(true);
  });
});

describe("without WebGL 2", () => {
  it("says so, creates no scene and disables playback and camera buttons", async () => {
    await renderPage({ webgl: false });
    expect(screen.getByRole("alert").textContent).toContain("WebGL 2");
    expect(scene.created).not.toHaveBeenCalled();
    expect(playButton()).toHaveProperty("disabled", true);
    expect(resetButton()).toHaveProperty("disabled", true);
  });

  it("ignores Space but still opens help with ?", async () => {
    await renderPage({ webgl: false });
    expect(playButton().textContent).toBe("Pause");

    press(" ");
    expect(playButton().textContent).toBe("Pause");

    press("?");
    expect(helpDialog().open).toBe(true);
  });
});

describe("with WebGL 2", () => {
  it("creates the scene, shows no warning and enables playback and camera buttons", async () => {
    await renderPage();
    expect(scene.created).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(playButton()).toHaveProperty("disabled", false);
    expect(resetButton()).toHaveProperty("disabled", false);
  });
});
