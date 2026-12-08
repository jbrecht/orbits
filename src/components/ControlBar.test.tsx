// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PITCH_RANGE } from "@/lib/orbit/constants";
import type { CameraView } from "@/lib/orbit/scene/OrbitCameraController";
import { INITIAL_VIEW, type ViewState } from "@/lib/orbit/view";
import { ControlBar } from "./ControlBar";

afterEach(cleanup);

function renderBar({
  isPlaying = INITIAL_VIEW.isPlaying,
  sceneAvailable = true,
  cameraView = "angled" as CameraView | null,
  view = {} as Partial<ViewState>,
  velocitiesDrawn = undefined as { drawn: number; shown: number } | undefined,
  slowedFor = null as string | null,
} = {}) {
  const props = {
    view: { ...INITIAL_VIEW, isPlaying, ...view },
    velocitiesDrawn,
    slowedFor,
    sceneAvailable,
    onPreset: vi.fn(),
    onPitch: vi.fn(),
    onSpan: vi.fn(),
    onSliderCommit: vi.fn(),
    onTogglePlay: vi.fn(),
    onStepSpeed: vi.fn(),
    cameraView,
    onCameraView: vi.fn(),
    onToggle: vi.fn(),
  };
  render(<ControlBar {...props} />);
  return props;
}

describe("ControlBar sliders", () => {
  it.each([
    ["Sun Speed", "onPitch"],
    ["Time Span", "onSpan"],
  ] as const)("%s reports each input but commits only on change", (label, onValue) => {
    const props = renderBar();
    const slider = screen.getByLabelText(label);

    fireEvent.input(slider, { target: { value: "5" } });
    expect(props[onValue]).toHaveBeenCalledWith(5);
    expect(props.onSliderCommit).not.toHaveBeenCalled();

    fireEvent.change(slider);
    expect(props.onSliderCommit).toHaveBeenCalledTimes(1);
  });
});

describe("ControlBar Show", () => {
  it("offers the inner and outer planets, and nothing else", () => {
    renderBar();
    expect([...screen.getByRole("group", { name: "Show" }).querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Inner Planets", "Outer Planets"]);
  });
});

describe("ControlBar Settings", () => {
  const settings = () => screen.getByRole("button", { name: "Settings" });
  const dialog = () => document.querySelector<HTMLDialogElement>('dialog[aria-labelledby="settings-title"]')!;

  it("keeps Symbols, Names, True Sizes and the velocity arrows in a dialog the gear opens, off the bar", () => {
    renderBar();
    expect(settings().getAttribute("aria-haspopup")).toBe("dialog");
    expect(dialog().open).toBe(false);
    for (const name of ["Symbols", "Names", "True Sizes", "Sun’s Velocity Arrows"]) expect(screen.queryByRole("button", { name })).toBeNull();
    fireEvent.click(settings());
    expect(dialog().open).toBe(true);
    expect(within(dialog()).getAllByRole("button").map((b) => b.textContent)).toEqual(["✕", "Symbols", "Names", "True Sizes", "Sun’s Velocity Arrows"]);
    expect(within(dialog()).getByRole("group", { name: "Bodies" }).firstElementChild!.textContent).toBe("Bodies:");
    expect(within(dialog()).getByRole("group", { name: "Heliocentric" }).firstElementChild!.textContent).toBe("Heliocentric:");
    fireEvent.click(within(dialog()).getByRole("button", { name: "Close Settings" }));
    expect(dialog().open).toBe(false);
  });

  it.each([
    [false, INITIAL_VIEW.pitchAU, "false"],
    [true, INITIAL_VIEW.pitchAU, "true"],
    [false, 0, "false"],
    [true, 0, "true"],
  ])("offers True Sizes, pressed when on (%s), whether the Sun moves or not (%s AU/yr), described by what it shows", (trueSize, pitchAU, pressed) => {
    const props = renderBar({ view: { trueSize, pitchAU } });
    fireEvent.click(settings());
    const button = within(dialog()).getByRole("button", { name: "True Sizes" }) as HTMLButtonElement;
    expect(button.getAttribute("aria-pressed")).toBe(pressed);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute("aria-disabled")).not.toBe("true");
    expect(document.getElementById(button.getAttribute("aria-describedby")!)!.textContent).toMatch(/real sizes next to their orbits.*at least 2 pixels wide/);
    fireEvent.click(button);
    expect(props.onToggle).toHaveBeenCalledExactlyOnceWith("trueSize");
  });

  const arrowsButton = () => within(dialog()).getByRole("button", { name: "Sun’s Velocity Arrows" }) as HTMLButtonElement;
  const note = (b: HTMLElement) => document.getElementById(b.getAttribute("aria-describedby")!)!.textContent;

  it("reports each toggle, and offers the velocity arrows only with the Sun at rest, saying why otherwise", () => {
    const moving = renderBar();
    fireEvent.click(settings());
    // Unavailable, but still reached with Tab so its note is read.
    expect(arrowsButton().disabled).toBe(false);
    expect(arrowsButton().getAttribute("aria-disabled")).toBe("true");
    expect(note(arrowsButton())).toBe("Shown only in Heliocentric, with the Sun held still.");
    fireEvent.click(arrowsButton());
    fireEvent.click(within(dialog()).getByRole("button", { name: "Symbols" }));
    expect(moving.onToggle).toHaveBeenCalledExactlyOnceWith("showSymbols");
    cleanup();
    const atRest = renderBar({ view: { pitchAU: 0, preset: "heliocentric", showVelocities: true } });
    fireEvent.click(settings());
    expect(arrowsButton().hasAttribute("aria-disabled")).toBe(false);
    expect(arrowsButton().getAttribute("aria-pressed")).toBe("true");
    expect(note(arrowsButton())).toBe("Show how fast the Sun really moves, and which way.");
    fireEvent.click(arrowsButton());
    expect(atRest.onToggle).toHaveBeenCalledExactlyOnceWith("showVelocities");
  });

  it("says the velocity arrows are on while the Sun moves, though they aren't drawn", () => {
    renderBar({ view: { showVelocities: true } });
    fireEvent.click(settings());
    expect(arrowsButton().getAttribute("aria-pressed")).toBe("true");
    expect(note(arrowsButton())).toBe("On: shown in Heliocentric, with the Sun held still.");
  });
});

describe("ControlBar's note on the velocity arrows", () => {
  const atRest = { pitchAU: 0, preset: "heliocentric", showVelocities: true } as const;
  const noteFor = (props: Parameters<typeof renderBar>[0]) => {
    renderBar(props);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    const button = within(document.querySelector("dialog")!).getByRole("button", { name: "Sun’s Velocity Arrows" });
    return document.getElementById(button.getAttribute("aria-describedby")!)!.textContent;
  };

  it("says how many are drawn when the scene hides some, and what brings the rest back", () => {
    expect(noteFor({ view: atRest, isPlaying: false, velocitiesDrawn: { drawn: 2, shown: 4 } })).toBe(
      "2 of 4 drawn. The rest are too short on screen or have no room for their names: zoom in toward the Sun, or turn the view.",
    );
  });

  it("says none are drawn when the scene hides them all, so the toggle doesn't look broken", () => {
    expect(noteFor({ view: atRest, isPlaying: false, velocitiesDrawn: { drawn: 0, shown: 4 } })).toBe(
      "None drawn here: each is too short on screen or has no room for its name. Zoom in toward the Sun, or turn the view.",
    );
  });

  it("while playing, says a label or planet about to pass hides an arrow too, and offers pausing", () => {
    const view = { ...atRest, isPlaying: true };
    expect(noteFor({ view, velocitiesDrawn: { drawn: 2, shown: 4 } })).toBe(
      "2 of 4 drawn. The rest are too short on screen, or a label or planet is in the way or about to be: zoom in toward the Sun, turn the view, or pause.",
    );
    cleanup();
    expect(noteFor({ view, velocitiesDrawn: { drawn: 0, shown: 4 } })).toBe(
      "None drawn here: each is too short on screen, or a label or planet is in the way or about to be. Zoom in toward the Sun, turn the view, or pause.",
    );
    cleanup();
    // With no names to pass, playing changes nothing.
    expect(noteFor({ view: { ...view, showSymbols: false, showNames: false }, velocitiesDrawn: { drawn: 3, shown: 4 } })).toBe(
      "3 of 4 drawn. The rest are too short on screen: zoom in toward the Sun, or turn the view.",
    );
  });

  it("doesn't blame names with Symbols and Names both off, when only length hides an arrow", () => {
    const view = { ...atRest, showSymbols: false, showNames: false };
    expect(noteFor({ view, velocitiesDrawn: { drawn: 3, shown: 4 } })).toBe(
      "3 of 4 drawn. The rest are too short on screen: zoom in toward the Sun, or turn the view.",
    );
    cleanup();
    expect(noteFor({ view, velocitiesDrawn: { drawn: 0, shown: 4 } })).toBe(
      "None drawn here: each is too short on screen. Zoom in toward the Sun, or turn the view.",
    );
  });

  it("keeps its height whatever it says, so the toggles above don't move as the count changes", () => {
    renderBar({ view: atRest });
    expect(document.getElementById("velocities-note")!.className).toContain("min-h-12");
  });

  it.each([
    ["all are drawn", { view: atRest, velocitiesDrawn: { drawn: 4, shown: 4 } }],
    ["they're turned off, whatever the scene last reported", { view: { ...atRest, showVelocities: false }, velocitiesDrawn: { drawn: 0, shown: 4 } }],
    ["the scene has reported none turned on yet", { view: atRest, velocitiesDrawn: { drawn: 0, shown: 0 } }],
  ])("keeps its plain note when %s", (_, props) => {
    expect(noteFor(props)).toBe("Show how fast the Sun really moves, and which way.");
  });

  it("keeps the moving Sun's note whatever the scene last reported", () => {
    expect(noteFor({ view: { showVelocities: true }, velocitiesDrawn: { drawn: 0, shown: 4 } })).toBe(
      "On: shown in Heliocentric, with the Sun held still.",
    );
  });
});

describe("ControlBar reference frames", () => {
  const frameButtons = () => screen.getByRole("group", { name: "Reference frame" }).querySelectorAll("button");
  const pressed = () => [...frameButtons()].filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.textContent);

  it("offers Heliocentric after the other frames, pressed with the Sun at rest", () => {
    renderBar({ view: { pitchAU: 0, preset: "heliocentric" } });
    expect([...frameButtons()].map((b) => b.textContent)).toEqual(["Galactic Orbit", "Nearby Stars (LSR)", "Heliocentric"]);
    expect(screen.getByRole("group", { name: "Reference frame" }).firstElementChild!.textContent).toBe("Frame:");
    expect(pressed()).toEqual(["Heliocentric"]);
    expect(screen.getByLabelText("Sun Speed").getAttribute("aria-valuetext")).toBe("0.0 km/s · 0.00×");
    expect(screen.queryByText("Custom Speed")).toBeNull();
    expect(screen.getByLabelText("Sun Speed").hasAttribute("aria-describedby")).toBe(false);
  });

  it.each([
    [0, true],
    [0.05, false],
    [4.11, false],
  ])("disables Time Span only with the Sun at rest (pitch %s)", (pitchAU, disabled) => {
    renderBar({ view: { pitchAU } });
    const span = screen.getByLabelText("Time Span");
    expect(span).toHaveProperty("disabled", disabled);
    // Says why it's off, to sight and to screen readers.
    const note = screen.queryByText("Off in Heliocentric");
    expect(note !== null).toBe(disabled);
    expect(span.getAttribute("aria-describedby")).toBe(disabled ? note!.id : null);
    expect(screen.getByLabelText("Sun Speed")).toHaveProperty("disabled", false);
  });

  it("names a custom speed beside the slider's label, out of the frame buttons' row, and describes the slider with it", () => {
    renderBar({ view: { pitchAU: 1, preset: null } });
    expect(pressed()).toEqual([]);
    const custom = screen.getByText("Custom Speed");
    expect(screen.getByRole("group", { name: "Reference frame" }).contains(custom)).toBe(false);
    expect(custom.parentElement!.contains(screen.getByText("Sun Speed"))).toBe(true);
    expect(screen.getByLabelText("Sun Speed").getAttribute("aria-describedby")).toBe(custom.id);
  });
});

describe("ControlBar play button", () => {
  const playButton = () => screen.getByRole("button", { name: "Play" });

  it.each([true, false])("keeps its name and tooltip and is pressed only while playing (isPlaying %s)", (isPlaying) => {
    renderBar({ isPlaying });
    expect(playButton().getAttribute("aria-pressed")).toBe(String(isPlaying));
    expect(playButton().title).toBe("Play/Pause (Space)");
    expect(playButton().getAttribute("aria-keyshortcuts")).toBe("Space");
  });

  it("is disabled and unpressed without a scene, even when playback is on", () => {
    renderBar({ isPlaying: true, sceneAvailable: false });
    expect(playButton()).toHaveProperty("disabled", true);
    expect(playButton().getAttribute("aria-pressed")).toBe("false");
  });

  it("says which body playback is slowed for, and describes the button with it", () => {
    renderBar({ slowedFor: "Mercury" });
    expect(screen.getByText("Slowed for Mercury").id).toBe(playButton().getAttribute("aria-describedby"));
  });

  it.each([
    ["while the scene says playback isn't slowed", null, true],
    ["without a scene", "Mercury", false],
  ])("shows no note %s", (_, slowedFor, sceneAvailable) => {
    renderBar({ slowedFor, sceneAvailable });
    expect(screen.queryByText(/^Slowed for/)).toBeNull();
    expect(playButton().hasAttribute("aria-describedby")).toBe(false);
  });
});

describe("ControlBar playback speed button", () => {
  const speedButton = () => screen.getByRole("button", { name: /speed of playback$/ });

  it.each([
    [0.25, "¼×\u00a0speed"],
    [1, "1×\u00a0speed"],
    [4, "4×\u00a0speed"],
  ])("shows %s× as its visible value, and its name starts with what it shows", (playbackSpeed, visible) => {
    renderBar({ view: { playbackSpeed } });
    expect(speedButton().textContent).toBe(`${visible} of playback`);
    expect(screen.getByRole("button", { name: `${visible.replace("\u00a0", " ")} of playback` })).toBe(speedButton());
  });

  it("isn't a toggle, names its keys and says it's playback speed, not the Sun's", () => {
    renderBar();
    expect(speedButton().hasAttribute("aria-pressed")).toBe(false);
    expect(speedButton().getAttribute("aria-keyshortcuts")).toBe("[ ]");
    expect(speedButton().title).toBe("Playback speed: click for faster, Shift-click for slower ([ and ])");
  });

  it("steps faster on click and slower on Shift-click", () => {
    const props = renderBar();
    fireEvent.click(speedButton());
    expect(props.onStepSpeed).toHaveBeenLastCalledWith(1);
    fireEvent.click(speedButton(), { shiftKey: true });
    expect(props.onStepSpeed).toHaveBeenLastCalledWith(-1);
  });

  it("is described by the note when a faster speed is held at the cap", () => {
    renderBar({ slowedFor: "Mercury" });
    expect(screen.getByText("Slowed for Mercury").id).toBe(speedButton().getAttribute("aria-describedby"));
  });

  it("is disabled without a scene", () => {
    renderBar({ sceneAvailable: false });
    expect(speedButton()).toHaveProperty("disabled", true);
  });
});

describe("ControlBar View buttons", () => {
  const viewButton = (name: string) => screen.getByRole("button", { name });

  it("names each view's keys in its tooltip and aria-keyshortcuts, R as Angled's second", () => {
    renderBar();
    expect(viewButton("Angled").title).toBe("Angled: the starting view (1 or R)");
    expect(viewButton("Angled").getAttribute("aria-keyshortcuts")).toBe("1 R");
    expect(viewButton("Along Path").title).toBe("Along Path: look down the Sun’s path (2)");
    expect(viewButton("Along Path").getAttribute("aria-keyshortcuts")).toBe("2");
    expect(viewButton("Side").title).toBe("Side: look across the Sun’s path (3)");
    expect(viewButton("Side").getAttribute("aria-keyshortcuts")).toBe("3");
    cleanup();
    renderBar({ view: { pitchAU: 0, preset: "heliocentric" } });
    expect(viewButton("Face-on").title).toBe("Face-on: look straight down onto the ecliptic (4)");
    expect(viewButton("Face-on").getAttribute("aria-keyshortcuts")).toBe("4");
  });

  const viewNames = () =>
    within(screen.getByRole("group", { name: "View" }))
      .getAllByRole("button")
      .map((b) => b.textContent);

  it("offers Angled, Along Path and Side while the Sun moves, at a preset's speed or the slider's slowest", () => {
    renderBar();
    expect(viewNames()).toEqual(["Angled", "Along Path", "Side"]);
    cleanup();
    renderBar({ view: { pitchAU: PITCH_RANGE.step, preset: null } });
    expect(viewNames()).toEqual(["Angled", "Along Path", "Side"]);
  });

  it("offers only Face-on with the Sun at rest", () => {
    renderBar({ view: { pitchAU: 0, preset: "heliocentric" } });
    expect(viewNames()).toEqual(["Face-on"]);
  });

  it.each([
    ["alongPath", "Along Path"],
    [null, null],
  ] as const)("shows only the current view (%s) pressed", (cameraView, pressed) => {
    renderBar({ cameraView });
    for (const name of viewNames()) {
      expect(viewButton(name!).getAttribute("aria-pressed")).toBe(String(name === pressed));
    }
  });

  it.each([
    ["faceOn", "true"],
    [null, "false"],
  ] as const)("shows Face-on pressed at rest only while it's the view (%s)", (cameraView, pressed) => {
    renderBar({ cameraView, view: { pitchAU: 0, preset: "heliocentric" } });
    expect(viewButton("Face-on").getAttribute("aria-pressed")).toBe(pressed);
  });

  it("reports the view clicked", () => {
    const props = renderBar();
    fireEvent.click(viewButton("Side"));
    expect(props.onCameraView).toHaveBeenCalledExactlyOnceWith("side");
  });
});
