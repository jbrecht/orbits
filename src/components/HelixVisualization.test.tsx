// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CameraView } from "@/lib/orbit/scene/OrbitCameraController";
import { SUBTITLE_TEXT } from "@/lib/orbit/intro";
import { INTRO_MUTED_KEY, INTRO_SEEN_KEY } from "@/lib/orbit/introScript";
import type { IntroCue, SceneOverlays } from "@/lib/orbit/scene/OrbitScene";
import type { ViewState } from "@/lib/orbit/view";
import { THREEPENNY_LABS_URL } from "./Credit";

const scene = vi.hoisted(() => ({
  created: vi.fn<(overlays: SceneOverlays) => void>(),
  /** The last scene's overlays, kept past `vi.clearAllMocks`. */
  overlays: {} as SceneOverlays,
  /** The view the last scene was created with. */
  firstView: null as ViewState | null,
  update: vi.fn<(view: ViewState) => void>(),
  fitCamera: vi.fn<(view: CameraView | null, options?: { shownFrom?: ViewState }) => void>(),
  dispose: vi.fn(),
  playIntro: vi.fn(),
  setIntroPaused: vi.fn<(paused: boolean) => void>(),
  exploreIntro: vi.fn(),
  endIntro: vi.fn<(options?: { restoreCamera?: boolean }) => void>(),
}));

const narrator = vi.hoisted(() => ({
  preload: vi.fn(),
  unlock: vi.fn(),
  cue: vi.fn<(id: string) => void>(),
  setPaused: vi.fn<(paused: boolean) => void>(),
  setMuted: vi.fn<(muted: boolean) => void>(),
  stop: vi.fn(),
  dispose: vi.fn(),
}));

vi.mock("@/lib/orbit/narrator", () => ({
  Narrator: class {
    preload = narrator.preload;
    unlock = narrator.unlock;
    cue = narrator.cue;
    setPaused = narrator.setPaused;
    setMuted = narrator.setMuted;
    stop = narrator.stop;
    dispose = narrator.dispose;
  },
}));

vi.mock("@/lib/orbit/scene/OrbitScene", () => ({
  OrbitScene: class {
    constructor(_container: unknown, _labels: unknown, view: ViewState, overlays: SceneOverlays) {
      scene.created(overlays);
      scene.overlays = overlays;
      scene.firstView = view;
    }
    update = scene.update;
    fitCamera = scene.fitCamera;
    dispose = scene.dispose;
    playIntro = scene.playIntro;
    setIntroPaused = scene.setIntroPaused;
    exploreIntro = scene.exploreIntro;
    endIntro = scene.endIntro;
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
const playButton = () => screen.getByRole("button", { name: "Play" });
const viewButton = (name: string) => screen.getByRole("button", { name });
const viewNames = () =>
  screen
    .getAllByRole("button")
    .filter((b) => b.closest('[aria-label="View"]'))
    .map((b) => b.textContent);
const pressedViews = () =>
  screen
    .getAllByRole("button")
    .filter((b) => b.closest('[aria-label="View"]') && b.getAttribute("aria-pressed") === "true")
    .map((b) => b.textContent);
/** What the scene does when the user drags the camera round. */
const orbitCamera = () => act(() => scene.overlays.onOrbit!());
const helpDialog = () => document.querySelector<HTMLDialogElement>('dialog[aria-labelledby="help-title"]')!;

/** One fit, made after the scene was given the view it fits. */
function expectFitAfterUpdate(view: CameraView | null) {
  expect(scene.fitCamera).toHaveBeenCalledExactlyOnceWith(view);
  expect(scene.update.mock.invocationCallOrder.at(-1)!).toBeLessThan(scene.fitCamera.mock.invocationCallOrder[0]);
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the date drawn", () => {
  afterEach(() => vi.useRealTimers());

  it("starts at the moment the page loads", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const loaded = Date.UTC(2026, 10, 29, 18, 30);
    vi.setSystemTime(loaded);
    await renderPage();
    expect(scene.firstView!.epoch).toBe(loaded);
    expect(lastView().epoch).toBe(loaded);
  });

  it("is named for screen readers", async () => {
    await renderPage();
    expect(screen.getByRole("timer", { name: "Date drawn" })).toBe(scene.overlays.drawnDate);
  });
});

describe("apex label", () => {
  it("is kept clear of the info panel, the Help button and what the intro puts in its place", async () => {
    await renderPage();
    const [info, help, corner] = scene.overlays.obstacles!;
    expect([info, help]).toEqual([screen.getByRole("banner"), screen.getByRole("button", { name: "Help" })]);
    // Empty until an intro puts Skip intro there.
    expect(corner!.childElementCount).toBe(0);
  });
});

describe("camera refits", () => {
  it.each([
    ["Sun Speed", "pitchAU"],
    ["Time Span", "spanYears"],
  ] as const)("letting go of %s refits at the pressed view, or keeps the camera's angle once it's turned", async (label, field) => {
    await renderPage();
    fireEvent.click(viewButton("Along Path"));
    vi.clearAllMocks();
    const slider = screen.getByLabelText(label);

    fireEvent.input(slider, { target: { value: "5" } });
    expect(scene.fitCamera).not.toHaveBeenCalled();

    fireEvent.change(slider);
    expect(lastView()[field]).toBe(5);
    expectFitAfterUpdate("alongPath");
    expect(pressedViews()).toEqual(["Along Path"]);

    orbitCamera();
    vi.clearAllMocks();
    fireEvent.input(slider, { target: { value: "6" } });
    fireEvent.change(slider);
    expectFitAfterUpdate(null);
  });

  it("starts at Angled, and a preset refits at Angled for the new frame", async () => {
    await renderPage();
    expect(pressedViews()).toEqual(["Angled"]);
    fireEvent.click(screen.getByRole("button", { name: "Galactic Orbit" }));
    expect(lastView().preset).toBe("galactic");
    expectFitAfterUpdate("angled");
  });

  it.each([
    ["at Angled, at first", [], "lsr"],
    ["at Side, after Galactic Orbit", ["Galactic Orbit", "Side"], "galactic"],
    ["at Along Path", ["Along Path"], "lsr"],
  ] as const)("Heliocentric stops the Sun, keeps the sky frame and goes to Face-on (%s)", async (_, before, skyFrame) => {
    await renderPage();
    for (const name of before) fireEvent.click(screen.getByRole("button", { name }));
    vi.clearAllMocks();
    fireEvent.click(screen.getByRole("button", { name: "Heliocentric" }));
    expect(lastView()).toMatchObject({ pitchAU: 0, preset: "heliocentric", skyFrame });
    expectFitAfterUpdate("faceOn");
    expect(viewNames()).toEqual(["Face-on"]);
    expect(pressedViews()).toEqual(["Face-on"]);
  });

  it("a preset that starts the Sun again goes from Face-on to Angled", async () => {
    await renderPage();
    fireEvent.click(viewButton("Side"));
    fireEvent.click(screen.getByRole("button", { name: "Heliocentric" }));
    vi.clearAllMocks();
    fireEvent.click(screen.getByRole("button", { name: "Galactic Orbit" }));
    expectFitAfterUpdate("angled");
    expect(viewNames()).toEqual(["Angled", "Along Path", "Side"]);
    expect(pressedViews()).toEqual(["Angled"]);
  });

  it("Heliocentric keeps the camera's angle once it's turned, and so does starting the Sun again", async () => {
    await renderPage();
    orbitCamera();
    vi.clearAllMocks();
    fireEvent.click(screen.getByRole("button", { name: "Heliocentric" }));
    expectFitAfterUpdate(null);
    expect(pressedViews()).toEqual([]);

    fireEvent.click(viewButton("Face-on"));
    orbitCamera();
    vi.clearAllMocks();
    fireEvent.click(screen.getByRole("button", { name: "Galactic Orbit" }));
    expectFitAfterUpdate(null);
    expect(pressedViews()).toEqual([]);
  });

  it("the Sun Speed slider reaching 0 goes to Face-on on release, and leaving 0 to Angled", async () => {
    await renderPage();
    fireEvent.click(viewButton("Side"));
    vi.clearAllMocks();
    const slider = screen.getByLabelText("Sun Speed");

    fireEvent.input(slider, { target: { value: "0" } });
    expect(viewNames()).toEqual(["Face-on"]);
    expect(pressedViews()).toEqual(["Face-on"]);
    expect(scene.fitCamera).not.toHaveBeenCalled();
    fireEvent.change(slider);
    expectFitAfterUpdate("faceOn");

    vi.clearAllMocks();
    fireEvent.input(slider, { target: { value: "5" } });
    expect(pressedViews()).toEqual(["Angled"]);
    fireEvent.change(slider);
    expectFitAfterUpdate("angled");
  });

  it.each([
    ["Angled", "angled"],
    ["Along Path", "alongPath"],
    ["Side", "side"],
  ] as const)("the %s button refits at that view and shows it pressed", async (name, view) => {
    await renderPage();
    fireEvent.click(viewButton(name));
    expectFitAfterUpdate(view);
    expect(pressedViews()).toEqual([name]);
  });

  it("the Face-on button, in Heliocentric, refits at that view and shows it pressed", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Heliocentric" }));
    orbitCamera();
    vi.clearAllMocks();
    fireEvent.click(viewButton("Face-on"));
    expectFitAfterUpdate("faceOn");
    expect(pressedViews()).toEqual(["Face-on"]);
  });

  it.each([
    ["1", "angled", "Angled"],
    ["2", "alongPath", "Along Path"],
    ["3", "side", "Side"],
    ["r", "angled", "Angled"],
  ] as const)("%s goes to the %s view while the Sun moves, and does nothing in Heliocentric", async (key, view, name) => {
    await renderPage();
    if (view === "angled") fireEvent.click(viewButton("Side"));
    vi.clearAllMocks();
    press(key);
    expectFitAfterUpdate(view);
    expect(pressedViews()).toEqual([name]);

    fireEvent.click(screen.getByRole("button", { name: "Heliocentric" }));
    vi.clearAllMocks();
    press(key);
    expect(scene.fitCamera).not.toHaveBeenCalled();
    expect(pressedViews()).toEqual(["Face-on"]);
  });

  it("4 goes to Face-on in Heliocentric, and does nothing while the Sun moves", async () => {
    await renderPage();
    vi.clearAllMocks();
    press("4");
    expect(scene.fitCamera).not.toHaveBeenCalled();
    expect(pressedViews()).toEqual(["Angled"]);

    fireEvent.click(screen.getByRole("button", { name: "Heliocentric" }));
    orbitCamera();
    vi.clearAllMocks();
    press("4");
    expectFitAfterUpdate("faceOn");
    expect(pressedViews()).toEqual(["Face-on"]);
  });

  it("a preset keeps the chosen view", async () => {
    await renderPage();
    fireEvent.click(viewButton("Side"));
    vi.clearAllMocks();
    fireEvent.click(screen.getByRole("button", { name: "Galactic Orbit" }));
    expectFitAfterUpdate("side");
    expect(pressedViews()).toEqual(["Side"]);
  });

  it("turning the camera clears the view, and a preset then keeps the camera's angle", async () => {
    await renderPage();
    fireEvent.click(viewButton("Along Path"));
    orbitCamera();
    expect(pressedViews()).toEqual([]);
    vi.clearAllMocks();
    fireEvent.click(screen.getByRole("button", { name: "Galactic Orbit" }));
    expectFitAfterUpdate(null);
  });
});

describe("showing bodies", () => {
  const toggle = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const fitShownFrom = () => scene.fitCamera.mock.lastCall![1]!.shownFrom!;

  it.each([
    ["Inner Planets", "showInnerPlanets"],
    ["Outer Planets", "showOuterPlanets"],
  ] as const)("turning on %s asks for a refit at the pressed view from the view before, and turning it off doesn't", async (name, key) => {
    await renderPage();
    fireEvent.click(viewButton("Side"));
    vi.clearAllMocks();
    toggle(name);
    expect(scene.fitCamera).toHaveBeenCalledExactlyOnceWith("side", { shownFrom: expect.objectContaining({ [key]: false }) });
    expect(lastView()[key]).toBe(true);
    expect(scene.update.mock.invocationCallOrder.at(-1)!).toBeLessThan(scene.fitCamera.mock.invocationCallOrder[0]);
    expect(pressedViews()).toEqual(["Side"]);

    vi.clearAllMocks();
    toggle(name);
    expect(lastView()[key]).toBe(false);
    expect(scene.fitCamera).not.toHaveBeenCalled();
  });

  it("keeps the camera's angle once it's been turned, and compares with the view just before", async () => {
    await renderPage();
    toggle("Inner Planets");
    orbitCamera();
    vi.clearAllMocks();
    toggle("Outer Planets");
    expect(scene.fitCamera).toHaveBeenCalledExactlyOnceWith(null, expect.anything());
    expect(fitShownFrom()).toMatchObject({ showInnerPlanets: true, showOuterPlanets: false });
  });

  it("turning True Sizes on or off changes the view the scene draws and leaves the camera alone", async () => {
    await renderPage();
    toggle("Settings");
    vi.clearAllMocks();
    toggle("True Sizes");
    expect(lastView().trueSize).toBe(true);
    toggle("True Sizes");
    expect(lastView().trueSize).toBe(false);
    expect(scene.fitCamera).not.toHaveBeenCalled();
  });

  it.each(["Symbols", "Names"])("turning %s on or off leaves the camera alone", async (name) => {
    await renderPage();
    toggle("Settings");
    vi.clearAllMocks();
    toggle(name);
    toggle(name);
    expect(scene.fitCamera).not.toHaveBeenCalled();
  });
});

describe("the Sun's velocity arrows", () => {
  const toggle = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  const arrowsButton = () => screen.getByRole("button", { name: "Sun’s Velocity Arrows" });

  it("are off at first, and can't be turned on while the Sun moves", async () => {
    await renderPage();
    expect(scene.firstView!.showVelocities).toBe(false);
    toggle("Settings");
    expect(arrowsButton().getAttribute("aria-pressed")).toBe("false");
    expect(arrowsButton().getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(arrowsButton());
    expect(lastView().showVelocities).toBe(false);
  });

  it("refit at the pressed view when turned on or off in Heliocentric", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Heliocentric" }));
    toggle("Settings");
    vi.clearAllMocks();
    toggle("Sun’s Velocity Arrows");
    expect(lastView().showVelocities).toBe(true);
    expectFitAfterUpdate("faceOn");
    vi.clearAllMocks();
    toggle("Sun’s Velocity Arrows");
    expect(lastView().showVelocities).toBe(false);
    expectFitAfterUpdate("faceOn");
  });

  it("say in Settings how many the scene draws, as it reports them", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Heliocentric" }));
    toggle("Settings");
    toggle("Sun’s Velocity Arrows");
    const note = () => document.getElementById(arrowsButton().getAttribute("aria-describedby")!)!.textContent;
    expect(note()).toBe("Show how fast the Sun really moves, and which way.");
    act(() => scene.overlays.onVelocitiesDrawn!(1, 4));
    expect(note()).toMatch(/^1 of 4 drawn\./);
    act(() => scene.overlays.onVelocitiesDrawn!(4, 4));
    expect(note()).toBe("Show how fast the Sun really moves, and which way.");
  });

  it("once the camera is turned, refit at its angle when turned on, and leave it alone when turned off", async () => {
    await renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Heliocentric" }));
    orbitCamera();
    toggle("Settings");
    vi.clearAllMocks();
    toggle("Sun’s Velocity Arrows");
    expectFitAfterUpdate(null);
    vi.clearAllMocks();
    toggle("Sun’s Velocity Arrows");
    expect(lastView().showVelocities).toBe(false);
    expect(scene.fitCamera).not.toHaveBeenCalled();
  });
});

describe("the playback note", () => {
  it("shows the body playback is slowed for as the scene reports it, and takes it away again", async () => {
    await renderPage();
    expect(screen.queryByText(/^Slowed for/)).toBeNull();
    act(() => scene.overlays.onPlaybackSlowedFor!("Mercury"));
    expect(screen.getByText("Slowed for Mercury")).toBeTruthy();
    act(() => scene.overlays.onPlaybackSlowedFor!(null));
    expect(screen.queryByText(/^Slowed for/)).toBeNull();
  });
});

describe("Sun Speed slider", () => {
  it("selects Heliocentric at 0 and goes back to a custom speed off it, never turning the sky", async () => {
    await renderPage();
    const slider = screen.getByLabelText("Sun Speed");
    fireEvent.input(slider, { target: { value: "0" } });
    expect(lastView()).toMatchObject({ pitchAU: 0, preset: "heliocentric", skyFrame: "lsr" });
    expect(screen.getByRole("button", { name: "Heliocentric" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.input(slider, { target: { value: "0.05" } });
    expect(lastView()).toMatchObject({ pitchAU: 0.05, preset: null, skyFrame: "lsr" });
    expect(screen.getByRole("button", { name: "Heliocentric" }).getAttribute("aria-pressed")).toBe("false");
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

  it("[ and ] step the playback speed, stopping at ¼× and 4× and ignoring key repeat", async () => {
    await renderPage();
    expect(lastView().playbackSpeed).toBe(1);

    press("]");
    expect(lastView().playbackSpeed).toBe(2);
    press("]", { repeat: true });
    expect(lastView().playbackSpeed).toBe(2);
    press("]");
    press("]");
    expect(lastView().playbackSpeed).toBe(4);

    for (let i = 0; i < 5; i++) press("[");
    expect(lastView().playbackSpeed).toBe(0.25);
    expect(scene.fitCamera).not.toHaveBeenCalled();
  });

  it("the speed button goes round from 4× to ¼× on click, and back on Shift-click", async () => {
    await renderPage();
    const speed = screen.getByRole("button", { name: /speed of playback$/ });
    fireEvent.click(speed);
    fireEvent.click(speed);
    expect(lastView().playbackSpeed).toBe(4);
    fireEvent.click(speed);
    expect(lastView().playbackSpeed).toBe(0.25);
    fireEvent.click(speed, { shiftKey: true });
    expect(lastView().playbackSpeed).toBe(4);
    expect(lastView().isPlaying).toBe(true);
  });

  it("? opens the help dialog", async () => {
    await renderPage();
    expect(helpDialog().open).toBe(false);
    press("?");
    expect(helpDialog().open).toBe(true);
  });
});

describe("Help's Close button", () => {
  const helpButton = () => screen.getByRole("button", { name: "Help" });
  const closeButton = () => screen.getByRole("button", { name: "Close Help" });
  const ringQuiet = () => closeButton().hasAttribute("data-quiet-ring");
  const closeHelp = () => act(() => helpDialog().close());

  it("is focused with its ring quiet after a click, until a key is pressed", async () => {
    await renderPage();
    fireEvent.click(helpButton(), { detail: 1 });
    expect(helpDialog().open).toBe(true);
    expect(document.activeElement).toBe(closeButton());
    expect(ringQuiet()).toBe(true);

    // As when the window loses focus: Safari would ring Close again when it comes back.
    fireEvent.blur(closeButton());
    expect(ringQuiet()).toBe(true);

    fireEvent.keyDown(closeButton(), { key: "Shift" });
    expect(ringQuiet()).toBe(false);
  });

  it("stays quiet through keys held with Cmd, Ctrl or Option, except Option-Tab", async () => {
    await renderPage();
    fireEvent.click(helpButton(), { detail: 1 });
    fireEvent.keyDown(closeButton(), { key: "Meta", metaKey: true });
    fireEvent.keyDown(closeButton(), { key: "c", metaKey: true });
    fireEvent.keyDown(closeButton(), { key: "Control", ctrlKey: true });
    fireEvent.keyDown(closeButton(), { key: "Alt", altKey: true });
    expect(ringQuiet()).toBe(true);

    fireEvent.keyDown(closeButton(), { key: "Tab", altKey: true });
    expect(ringQuiet()).toBe(false);
  });

  it.each([
    ["the ? key", () => press("?")],
    ["Enter or Space on the Help button", () => fireEvent.click(helpButton(), { detail: 0 })],
  ])("is focused with its ring on when Help opens with %s, even after a click opened it before", async (_, open) => {
    await renderPage();
    fireEvent.click(helpButton(), { detail: 1 });
    closeHelp();

    open();
    expect(helpDialog().open).toBe(true);
    expect(document.activeElement).toBe(closeButton());
    expect(ringQuiet()).toBe(false);
  });
});

describe("without WebGL 2", () => {
  it("says so, creates no scene and disables playback and camera buttons", async () => {
    await renderPage({ webgl: false });
    expect(screen.getByRole("alert").textContent).toContain("WebGL 2");
    expect(scene.created).not.toHaveBeenCalled();
    expect(playButton()).toHaveProperty("disabled", true);
    for (const name of ["Angled", "Along Path", "Side"]) expect(viewButton(name)).toHaveProperty("disabled", true);
    expect(pressedViews()).toEqual([]);
  });

  it("still opens help with ?", async () => {
    await renderPage({ webgl: false });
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
    for (const name of ["Angled", "Along Path", "Side"]) expect(viewButton(name)).toHaveProperty("disabled", false);
  });
});

/** The credit's link: the one to Threepenny Labs outside Help. */
const creditLink = () => {
  const links = [...document.querySelectorAll("a")].filter((a) => a.href === THREEPENNY_LABS_URL && !a.closest("dialog"));
  expect(links).toHaveLength(1);
  return links[0];
};

describe("the Threepenny Labs credit", () => {
  it("links the studio's name, in a new tab that's sent the referrer, after the control bar", async () => {
    await renderPage();
    const link = creditLink();
    expect(link.parentElement!.textContent).toBe("Brought to you byThreepenny Labs (opens in a new tab)");
    expect(link.textContent).toBe("Threepenny Labs (opens in a new tab)");
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener");
    expect(link.parentElement!.hasAttribute("data-intro-hide")).toBe(true);
    expect(link.parentElement!.inert).toBe(false);
    const footer = document.querySelector("footer")!;
    expect(footer.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(footer.contains(link)).toBe(false);
  });
});

describe("the intro", () => {
  /** A first visit: the script in layout.tsx sets data-intro before the page renders. */
  async function firstVisit(options?: { webgl?: boolean }) {
    document.documentElement.setAttribute("data-intro", "");
    await renderPage(options);
  }
  const cueScene = (cue: Partial<IntroCue>) =>
    act(() => scene.overlays.onIntroCue!({ subtitle: null, voice: null, choice: false, skyFrame: "lsr", showControls: false, ...cue }));
  const skipButton = () => screen.queryByRole("button", { name: /Skip intro/ });
  const gateButton = () => screen.queryByRole("button", { name: /^Play intro/ });
  const muteButton = () => screen.queryByRole("button", { name: "Mute narration" });
  /** A first visit, started from the button it waits on. */
  async function firstVisitStarted() {
    await firstVisit();
    fireEvent.click(gateButton()!);
  }

  afterEach(() => {
    document.documentElement.removeAttribute("data-intro");
    localStorage.clear();
    vi.useRealTimers();
  });

  it("plays on a first visit, with the controls out of reach, and says what it is", async () => {
    await firstVisit();
    expect(scene.playIntro).toHaveBeenCalledExactlyOnceWith({ paused: true });
    expect(skipButton()).not.toBeNull();
    expect(document.querySelector("footer")!.inert).toBe(true);
    expect(creditLink().parentElement!.inert).toBe(true);
    expect(screen.getByRole("img").getAttribute("aria-label")).toMatch(/introduction/);
  });

  it("doesn't play on a return visit", async () => {
    await renderPage();
    expect(scene.playIntro).not.toHaveBeenCalled();
    expect(skipButton()).toBeNull();
    expect(document.querySelector("footer")!.inert).toBe(false);
  });

  it("doesn't play without WebGL 2, and brings the controls back", async () => {
    await firstVisit({ webgl: false });
    expect(scene.playIntro).not.toHaveBeenCalled();
    expect(skipButton()).toBeNull();
    expect(document.documentElement.hasAttribute("data-intro")).toBe(false);
  });

  it("shows the scene's subtitles, read out as they change only while the narration, which says them, is muted", async () => {
    await firstVisit();
    const liveRegion = () => document.querySelector("[aria-live=polite]")!.textContent;
    cueScene({ subtitle: "notStill" });
    expect(screen.getByText(SUBTITLE_TEXT.notStill)).toBeTruthy();
    expect(liveRegion()).toBe("");
    fireEvent.click(muteButton()!);
    expect(liveRegion()).toBe(SUBTITLE_TEXT.notStill);
    cueScene({ subtitle: null });
    expect(liveRegion()).toBe("");
  });

  it("skips with Escape to Earth and the inner planets over 2 years at nearby stars, Angled, and remembers it was seen", async () => {
    await firstVisit();
    press("Escape");
    expect(scene.endIntro).toHaveBeenCalledExactlyOnceWith();
    expect(lastView()).toMatchObject({ preset: "lsr", spanYears: 2, showInnerPlanets: true, showOuterPlanets: false });
    expectFitAfterUpdate("angled");
    expect(localStorage.getItem(INTRO_SEEN_KEY)).toBe("1");
    expect(document.documentElement.hasAttribute("data-intro")).toBe(false);
    expect(skipButton()).toBeNull();
    expect(pressedViews()).toEqual(["Angled"]);
  });

  it("explores from the choice through the scene's outro, the controls coming back once it ends", async () => {
    await firstVisit();
    cueScene({ choice: true });
    expect(skipButton()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Start exploring" }));
    expect(scene.exploreIntro).toHaveBeenCalledOnce();
    expect(scene.endIntro).not.toHaveBeenCalled();
    expect(lastView()).toMatchObject({ preset: "lsr", spanYears: 2, showOuterPlanets: false });
    expect(localStorage.getItem(INTRO_SEEN_KEY)).toBe("1");
    expect(document.querySelector("footer")!.inert).toBe(true);
    // Space and Esc do nothing in the outro, so the panel offers only Help.
    expect(screen.queryByText(/to skip|to start exploring/)).toBeNull();
    expect(screen.getByText(/for help$/)).toBeTruthy();
    // The controls stay hidden until the outro's last second.
    expect(document.documentElement.hasAttribute("data-intro")).toBe(true);
    cueScene({ showControls: true });
    expect(document.documentElement.hasAttribute("data-intro")).toBe(false);
    act(() => scene.overlays.onIntroEnd!());
    expect(document.querySelector("footer")!.inert).toBe(false);
    expect(screen.getByRole("img").getAttribute("aria-label")).not.toMatch(/introduction/);
    expect(document.activeElement).toBe(playButton());
  });

  it("explores with Escape at the choice, and Escape does nothing more during the outro", async () => {
    await firstVisit();
    cueScene({ choice: true });
    press("Escape");
    expect(scene.exploreIntro).toHaveBeenCalledOnce();
    expect(scene.endIntro).not.toHaveBeenCalled();
    press("Escape");
    expect(scene.exploreIntro).toHaveBeenCalledOnce();
    expect(scene.endIntro).not.toHaveBeenCalled();
  });

  it("at the choice, ignores Space and says Esc starts exploring", async () => {
    await firstVisitStarted();
    expect(screen.getByText(/to skip/)).toBeTruthy();
    cueScene({ choice: true });
    scene.setIntroPaused.mockClear();
    (document.activeElement as HTMLElement | null)?.blur();
    press(" ");
    expect(scene.setIntroPaused).not.toHaveBeenCalledWith(true);
    expect(screen.queryByText(/to resume/)).toBeNull();
    expect(screen.queryByText(/to skip/)).toBeNull();
    expect(screen.getByText(/to start exploring/)).toBeTruthy();
    // Space still presses the button that has focus.
    const explore = screen.getByRole("button", { name: "Start exploring" });
    explore.focus();
    expect(fireEvent.keyDown(explore, { key: " " })).toBe(true);
  });

  it("names, at the arrow's tip, the frame the intro has turned to", async () => {
    await firstVisit();
    cueScene({ skyFrame: "galactic" });
    expect(screen.getByText(/Toward Cygnus/)).toBeTruthy();
  });

  it("offers Watch the intro only when it can play", async () => {
    await firstVisit();
    press("?");
    expect(screen.queryByRole("button", { name: "Watch the intro" })).toBeNull();
    cleanup();
    document.documentElement.removeAttribute("data-intro");
    await renderPage({ webgl: false });
    press("?");
    expect(screen.queryByRole("button", { name: "Watch the intro" })).toBeNull();
  });

  it("calls a replay off when it's skipped during the fade before it starts", async () => {
    vi.useFakeTimers();
    await firstVisit();
    cueScene({ choice: true });
    fireEvent.click(screen.getByRole("button", { name: "Watch again" }));
    fireEvent.click(screen.getByRole("button", { name: "Start exploring" }));
    act(() => vi.advanceTimersByTime(300));
    expect(scene.playIntro).toHaveBeenCalledOnce();
    expect(scene.exploreIntro).toHaveBeenCalledOnce();
    // And the fade that was covering the scene is lifted.
    expect(document.querySelector(".bg-\\[\\#050811\\]")!.className).toContain("opacity-0");
  });

  it("marks what the intro hides and what stands in for it", async () => {
    await renderPage();
    const hidden = [...document.querySelectorAll("[data-intro-hide]")];
    expect(hidden).toEqual([
      screen.getByText(/Drag to orbit/),
      screen.getByRole("button", { name: "Help" }),
      document.querySelector("footer"),
      creditLink().parentElement,
    ]);
    // Before it's hydrated, a first visit's page shows the keys for the intro waiting to be started.
    expect([...document.querySelectorAll("[data-intro-show]")]).toEqual([screen.getByText(/to play/)]);
  });

  it("still offers Watch the intro with reduced motion, which only stops it starting by itself", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) => ({ matches: query.includes("reduce"), addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList,
    );
    await renderPage();
    press("?");
    expect(screen.getByRole("button", { name: "Watch the intro" })).toBeTruthy();
  });

  it("pauses with Space and while Help is open, and ignores the other shortcuts", async () => {
    await firstVisitStarted();
    (document.activeElement as HTMLElement | null)?.blur();
    press(" ");
    expect(scene.setIntroPaused).toHaveBeenLastCalledWith(true);
    expect(screen.getByText(/to resume/)).toBeTruthy();
    press(" ");
    expect(scene.setIntroPaused).toHaveBeenLastCalledWith(false);
    press("2");
    press("ArrowLeft");
    expect(scene.fitCamera).not.toHaveBeenCalled();
    press("?");
    expect(helpDialog().open).toBe(true);
    expect(scene.setIntroPaused).toHaveBeenLastCalledWith(true);
    expect(narrator.setPaused).toHaveBeenLastCalledWith(true);
  });

  /** Plays the intro again from Help, past the fade before it starts, with the user at Galactic and Side pressed. */
  async function replayFromHelp() {
    vi.useFakeTimers();
    await renderPage();
    fireEvent.click(viewButton("Galactic Orbit"));
    fireEvent.click(viewButton("Side"));
    const own = lastView();
    press("?");
    fireEvent.click(screen.getByRole("button", { name: "Watch the intro" }));
    expect(helpDialog().open).toBe(false);
    // It fades the scene out first.
    expect(scene.playIntro).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(300));
    expect(scene.playIntro).toHaveBeenCalledOnce();
    expect(document.documentElement.hasAttribute("data-intro")).toBe(true);
    expect(document.activeElement).toBe(skipButton());
    return own;
  }

  it("plays again from Help, and Skip gives back the user's own view, camera and pressed view", async () => {
    const own = await replayFromHelp();
    fireEvent.click(skipButton()!);
    expect(scene.endIntro).toHaveBeenCalledExactlyOnceWith({ restoreCamera: true });
    expect(lastView()).toBe(own);
    expect(pressedViews()).toEqual(["Side"]);
    expect(document.documentElement.hasAttribute("data-intro")).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Help" }));
  });

  it("gives back the user's own view after a replay's Start exploring too, without the outro", async () => {
    const own = await replayFromHelp();
    cueScene({ choice: true });
    fireEvent.click(screen.getByRole("button", { name: "Start exploring" }));
    expect(scene.exploreIntro).not.toHaveBeenCalled();
    expect(scene.endIntro).toHaveBeenCalledExactlyOnceWith({ restoreCamera: true });
    expect(lastView()).toBe(own);
    expect(pressedViews()).toEqual(["Side"]);
  });

  it("starts again from Watch again", async () => {
    vi.useFakeTimers();
    await firstVisit();
    cueScene({ choice: true });
    fireEvent.click(screen.getByRole("button", { name: "Watch again" }));
    act(() => vi.advanceTimersByTime(300));
    expect(scene.playIntro).toHaveBeenCalledTimes(2);
    expect(scene.exploreIntro).not.toHaveBeenCalled();
  });

  describe("its narration", () => {
    it("waits on a first visit for a click, which lets it be heard, with Skip and mute in the corner meanwhile", async () => {
      await firstVisit();
      expect(document.activeElement).toBe(gateButton());
      expect(gateButton()!.textContent).toBe("Play intro with sound");
      expect(screen.getByText(/^About \d.* minutes?, narrated, with subtitles$/)).toBeTruthy();
      expect(skipButton()).not.toBeNull();
      expect(muteButton()).not.toBeNull();
      expect(screen.getByText(/to play/)).toBeTruthy();
      expect(scene.setIntroPaused).toHaveBeenLastCalledWith(true);
      expect(narrator.preload).toHaveBeenCalled();
      expect(narrator.unlock).not.toHaveBeenCalled();
      fireEvent.click(gateButton()!, { detail: 1 });
      expect(narrator.unlock).toHaveBeenCalledOnce();
      expect(scene.setIntroPaused).toHaveBeenLastCalledWith(false);
      expect(narrator.setPaused).toHaveBeenLastCalledWith(false);
      expect(gateButton()).toBeNull();
      expect(screen.getByText(/to pause/)).toBeTruthy();
      // Skip takes focus, its ring quiet after a click until Tab is pressed: not the intro's own keys.
      expect(document.activeElement).toBe(skipButton());
      expect(skipButton()!.hasAttribute("data-quiet-ring")).toBe(true);
      press(" ");
      press("m");
      expect(skipButton()!.hasAttribute("data-quiet-ring")).toBe(true);
      press("Tab");
      expect(skipButton()!.hasAttribute("data-quiet-ring")).toBe(false);
    });

    it("rings Skip as it takes focus when the intro is started from the keyboard", async () => {
      await firstVisit();
      press("Enter");
      expect(document.activeElement).toBe(skipButton());
      expect(skipButton()!.hasAttribute("data-quiet-ring")).toBe(false);
    });

    it("never runs the scene before it's started, through hydration", async () => {
      document.documentElement.setAttribute("data-intro", "");
      vi.resetModules();
      vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ getExtension: () => null } as unknown as RenderingContext);
      const { HelixVisualization } = await import("./HelixVisualization");
      const { renderToString } = await import("react-dom/server");
      const { hydrateRoot } = await import("react-dom/client");
      const container = document.createElement("div");
      container.innerHTML = renderToString(<HelixVisualization />);
      document.body.append(container);
      const root = await act(async () => hydrateRoot(container, <HelixVisualization />));
      expect(scene.playIntro).toHaveBeenCalledExactlyOnceWith({ paused: true });
      expect(scene.setIntroPaused).toHaveBeenCalled();
      expect(scene.setIntroPaused).not.toHaveBeenCalledWith(false);
      expect(gateButton()).not.toBeNull();
      act(() => root.unmount());
      container.remove();
    });

    it.each(["Enter", " "])("starts from the button it waits on with %j", async (key) => {
      await firstVisit();
      press(key);
      expect(narrator.unlock).toHaveBeenCalledOnce();
      expect(scene.setIntroPaused).toHaveBeenLastCalledWith(false);
      expect(gateButton()).toBeNull();
    });

    it("pauses with Space on Skip intro once focus moves there as it starts, even after Tab before it started", async () => {
      await firstVisit();
      press("Tab");
      press("Enter");
      const skip = skipButton()!;
      expect(document.activeElement).toBe(skip);
      expect(fireEvent.keyDown(skip, { key: " " })).toBe(false);
      expect(scene.setIntroPaused).toHaveBeenLastCalledWith(true);
      expect(scene.endIntro).not.toHaveBeenCalled();
      // Enter, which isn't one of the intro's keys, doesn't press it either.
      expect(fireEvent.keyDown(skip, { key: "Enter" })).toBe(false);
      expect(scene.setIntroPaused).toHaveBeenLastCalledWith(true);
      // Reached with Tab once it's playing, Space and Enter are the button's own.
      press(" ");
      press("Tab");
      skip.focus();
      expect(fireEvent.keyDown(skip, { key: " " })).toBe(true);
      expect(fireEvent.keyDown(skip, { key: "Enter" })).toBe(true);
    });

    it("leaves Enter to a button reached with Tab while it waits", async () => {
      await firstVisit();
      press("Tab");
      skipButton()!.focus();
      fireEvent.keyDown(skipButton()!, { key: "Enter" });
      expect(narrator.unlock).not.toHaveBeenCalled();
      expect(gateButton()).not.toBeNull();
    });

    it("skips with Escape while it waits, saying nothing", async () => {
      await firstVisit();
      press("Escape");
      expect(scene.endIntro).toHaveBeenCalledOnce();
      expect(narrator.stop).toHaveBeenCalled();
      expect(narrator.unlock).not.toHaveBeenCalled();
    });

    it("says each line the scene cues", async () => {
      await firstVisitStarted();
      cueScene({ subtitle: "outerPlanets", voice: null });
      expect(narrator.cue).not.toHaveBeenCalled();
      cueScene({ subtitle: "outerPlanets", voice: "outerPlanets" });
      expect(narrator.cue).toHaveBeenCalledExactlyOnceWith("outerPlanets");
      cueScene({ choice: true, voice: "choice" });
      expect(narrator.cue).toHaveBeenLastCalledWith("choice");
    });

    it("mutes with its button or M, remembering it, and says so on the button it waits on", async () => {
      await firstVisit();
      expect(muteButton()!.getAttribute("aria-pressed")).toBe("false");
      fireEvent.click(muteButton()!);
      expect(muteButton()!.getAttribute("aria-pressed")).toBe("true");
      expect(narrator.setMuted).toHaveBeenLastCalledWith(true);
      expect(localStorage.getItem(INTRO_MUTED_KEY)).toBe("1");
      expect(gateButton()!.textContent).toBe("Play intro without sound");
      expect(screen.getByText(/^About \d.* minutes?, with subtitles$/)).toBeTruthy();
      expect(screen.getByText(/to unmute/)).toBeTruthy();
      press("m");
      expect(muteButton()!.getAttribute("aria-pressed")).toBe("false");
      expect(narrator.setMuted).toHaveBeenLastCalledWith(false);
      expect(localStorage.getItem(INTRO_MUTED_KEY)).toBeNull();
    });

    it("keeps mute at the choice, and takes it away in the outro", async () => {
      await firstVisitStarted();
      cueScene({ choice: true });
      expect(muteButton()).not.toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Start exploring" }));
      expect(muteButton()).toBeNull();
      expect(narrator.stop).toHaveBeenCalled();
      press("m");
      expect(narrator.setMuted).not.toHaveBeenCalledWith(true);
    });

    it("loads the clips once Help is open, and plays a replay at once, as muted as it was left", async () => {
      localStorage.setItem(INTRO_MUTED_KEY, "1");
      vi.useFakeTimers();
      await renderPage();
      expect(narrator.preload).not.toHaveBeenCalled();
      press("?");
      expect(narrator.preload).toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Watch the intro" }));
      expect(narrator.unlock).toHaveBeenCalledOnce();
      act(() => vi.advanceTimersByTime(300));
      expect(scene.playIntro).toHaveBeenCalledExactlyOnceWith();
      expect(gateButton()).toBeNull();
      expect(scene.setIntroPaused).toHaveBeenLastCalledWith(false);
      expect(muteButton()!.getAttribute("aria-pressed")).toBe("true");
      expect(narrator.setMuted).toHaveBeenLastCalledWith(true);
    });

    it("stops what's being said on Skip and on Watch again, which starts it over with sound", async () => {
      vi.useFakeTimers();
      await firstVisitStarted();
      cueScene({ choice: true, voice: "choice" });
      narrator.stop.mockClear();
      narrator.unlock.mockClear();
      fireEvent.click(screen.getByRole("button", { name: "Watch again" }));
      expect(narrator.stop).toHaveBeenCalledOnce();
      expect(narrator.unlock).toHaveBeenCalledOnce();
      act(() => vi.advanceTimersByTime(300));
      // The scene starts over, its first frame cueing no line yet.
      cueScene({});
      narrator.stop.mockClear();
      fireEvent.click(skipButton()!);
      expect(narrator.stop).toHaveBeenCalledOnce();
    });
  });
});
