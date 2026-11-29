// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CameraView } from "@/lib/orbit/scene/OrbitCameraController";
import { INITIAL_VIEW } from "@/lib/orbit/view";
import { ControlBar } from "./ControlBar";

afterEach(cleanup);

function renderBar({
  isPlaying = INITIAL_VIEW.isPlaying,
  sceneAvailable = true,
  cameraView = "angled" as CameraView | null,
} = {}) {
  const props = {
    view: { ...INITIAL_VIEW, isPlaying },
    sceneAvailable,
    onPreset: vi.fn(),
    onPitch: vi.fn(),
    onSpan: vi.fn(),
    onSliderCommit: vi.fn(),
    onTogglePlay: vi.fn(),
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
  });

  it.each([
    ["alongPath", "Along Path"],
    [null, null],
  ] as const)("shows only the current view (%s) pressed", (cameraView, pressed) => {
    renderBar({ cameraView });
    for (const name of ["Angled", "Along Path", "Side"]) {
      expect(viewButton(name).getAttribute("aria-pressed")).toBe(String(name === pressed));
    }
  });

  it("reports the view clicked", () => {
    const props = renderBar();
    fireEvent.click(viewButton("Side"));
    expect(props.onCameraView).toHaveBeenCalledExactlyOnceWith("side");
  });
});
