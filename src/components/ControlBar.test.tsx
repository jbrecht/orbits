// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { INITIAL_VIEW } from "@/lib/orbit/view";
import { ControlBar } from "./ControlBar";

afterEach(cleanup);

function renderBar() {
  const props = {
    view: INITIAL_VIEW,
    sceneAvailable: true,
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
