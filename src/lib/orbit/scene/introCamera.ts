import { tracedBounds } from "../cameraFit";
import { TRACK_MIN_YEARS } from "../intro";
import type { Sky } from "../sky";
import type { ViewState } from "../view";
import { lerpPlacement, viewBounds, type CameraAngles, type FitWindow, type OrbitCameraController, type Placement } from "./OrbitCameraController";

/** Where the intro's camera should be for one frame, and which of its fits kept below the panels at the top. */
export interface IntroGoal {
  placement: Placement;
  /** Whether the inner planets' fit kept below the panels; null when it wasn't made (`zoom` 1). */
  innerBelow: boolean | null;
  /** And everything's; the inner planets' again when that was the only fit made (`zoom` 0). */
  allBelow: boolean;
  /** For the band the view counts as filled: the fit the goal is nearer. */
  belowPanels: boolean;
}

/**
 * The intro's camera goal for `view`, with the sky turned to `sky` and the
 * bodies at `phase`: every planet fitted in `area` from `angles`, faded or not
 * (or, with `track`, only what's been traced so far, at least
 * `TRACK_MIN_YEARS`), or, a share `1 − zoom` of the way, Earth and the inner
 * planets alone, so the camera closes in on them and pulls back out as `zoom`
 * falls and rises. It makes the fits with `controls`, which it leaves at the
 * last of them, with the far plane that one needs: the caller places the camera.
 */
export function introGoal(
  controls: OrbitCameraController,
  view: ViewState,
  sky: Sky,
  angles: CameraAngles,
  zoom: number,
  track: boolean,
  phase: number,
  area: FitWindow,
): IntroGoal {
  const fit = (shown: ViewState) => {
    const bounds = track ? tracedBounds(shown, Math.max(phase, TRACK_MIN_YEARS), sky) : viewBounds(shown, "angled", sky);
    const { belowPanels } = controls.fitInWindow(bounds, area, angles);
    return { placement: controls.placement(), belowPanels };
  };
  // Each fit keeps its planets while they fade, so the goal doesn't jump as a group goes. The inner
  // planets' first: the last fit sets the far plane, and everything's reaches farther.
  const inner = zoom < 1 ? fit({ ...view, showInnerPlanets: true, showOuterPlanets: false }) : null;
  const all = zoom > 0 || !inner ? fit({ ...view, showInnerPlanets: true, showOuterPlanets: true }) : inner;
  return {
    placement: inner ? lerpPlacement(inner.placement, all.placement, zoom) : all.placement,
    innerBelow: inner?.belowPanels ?? null,
    allBelow: all.belowPanels,
    belowPanels: (zoom < 0.5 && inner ? inner : all).belowPanels,
  };
}

/** Whether either fit moved below the panels at the top, or out from below them, since `last`: the goal jumps then, and the camera glides it out. */
export function fitFlipped(last: Pick<IntroGoal, "innerBelow" | "allBelow"> | null, next: Pick<IntroGoal, "innerBelow" | "allBelow">): boolean {
  if (!last) return false;
  return (next.innerBelow !== null && last.innerBelow !== null && next.innerBelow !== last.innerBelow) || next.allBelow !== last.allBelow;
}
