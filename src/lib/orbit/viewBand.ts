import type { ScreenRect } from "./labelLayout";

/** CSS pixels covered at the bottom of the view by the control bar, and at the top by the panels there. */
export interface ViewInsets {
  top: number;
  bottom: number;
}

/**
 * The view's insets, from the top of the control bar and the panels over the
 * view, all measured from the view's top-left corner. Only panels that start in
 * the top quarter count, and a short window keeps at least two thirds of what
 * the bar leaves.
 */
export function viewInsets(height: number, barTop: number | null, panels: readonly ScreenRect[]): ViewInsets {
  const bottom = barTop === null ? 0 : Math.min(Math.max(0, height - barTop), height / 2);
  const top = Math.max(0, ...topPanels(height, panels).map((r) => r.bottom));
  return { bottom, top: Math.min(top, (height - bottom) / 3) };
}

/** The panels that start in the view's top quarter, which set the top inset. */
export function topPanels<R extends ScreenRect>(height: number, panels: readonly R[]): R[] {
  return panels.filter((r) => r.top < height / 4);
}

/** The band of the view a fit fills, as shares of its height, and how far to shift the view to centre it. */
export interface ViewBand {
  visibleFraction: number;
  topFraction: number;
  /** CSS pixels to shift the rendered window down, which moves the scene's centre up by as much. */
  shift: number;
}

/** The band above the control bar, starting below the panels at the top when `belowPanels`. */
export function viewBand(height: number, insets: ViewInsets, belowPanels: boolean): ViewBand {
  const top = belowPanels ? insets.top : 0;
  return { visibleFraction: (height - top - insets.bottom) / height, topFraction: top / height, shift: (insets.bottom - top) / 2 };
}
