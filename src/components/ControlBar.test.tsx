// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { INITIAL_VIEW } from "@/lib/orbit/view";
import { ControlBar } from "./ControlBar";

afterEach(cleanup);

function renderBar({ isPlaying = INITIAL_VIEW.isPlaying, sceneAvailable = true } = {}) {
  const props = {
    view: { ...INITIAL_VIEW, isPlaying },
    sceneAvailable,
    onPreset: vi.fn(),
    onPitch: vi.fn(),
    onSpan: vi.fn(),
    onSliderCommit: vi.fn(),
    onTogglePlay: vi.fn(),
    onResetCamera: vi.fn(),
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
