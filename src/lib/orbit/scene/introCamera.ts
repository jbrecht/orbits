import { tracedBounds, type Bounds, type Vec3 } from "../cameraFit";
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
  /** For the band the view counts as filled: the fit the goal is nearer, or below the panels once the goal is lowered most of the way there. */
  belowPanels: boolean;
}

/** How many times `introGoal` halves the range it searches for how far to lower the view: to under a tenth of a pixel. */
const LOWERING_STEPS = 10;

/**
 * The intro's camera goal for `view`, with the sky turned to `sky` and the
 * bodies at `phase`: every planet fitted in `area` from `angles`, faded or not
 * (or, with `track`, only what's been traced so far, at least
 * `TRACK_MIN_YEARS`), or, a share `1 − zoom` of the way, Earth and the inner
 * planets alone, so the camera closes in on them and pulls back out as `zoom`
 * falls and rises.
 *
 * Each fit keeps clear of the panels at the top, but the placement between two
 * needn't. Where it would put what the inner planets' fit frames under a
 * panel, the goal moves toward a placement that keeps all of it below them:
 * between the same two fits made below the panels, with the camera going
 * straight from one to the other (`lerpStraight`). It moves only as far as
 * clears the panels, so it lowers and comes back smoothly as `zoom` changes
 * rather than leaping a band. (A tall enough label's box, anchored just below
 * the panels, can still reach up under one; the goal is then lowered all the
 * way.)
 *
 * It makes the fits with `controls`, which it leaves with the far plane
 * everything's fit needs (the inner planets' at `zoom` 0, the only one made):
 * the caller places the camera.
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
  const boundsOf = (shown: ViewState) => (track ? tracedBounds(shown, Math.max(phase, TRACK_MIN_YEARS), sky) : viewBounds(shown, "angled", sky));
  const fit = (bounds: Bounds, below = false) => {
    const { belowPanels } = controls.fitInWindow(bounds, area, angles, below);
    return { placement: controls.placement(), belowPanels };
  };
  // Each fit keeps its planets while they fade, so the goal doesn't jump as a group goes. The inner
  // planets' first: the last fit sets the far plane, and everything's reaches farther.
  const innerBounds = zoom < 1 ? boundsOf({ ...view, showInnerPlanets: true, showOuterPlanets: false }) : null;
  const allBounds = zoom > 0 || !innerBounds ? boundsOf({ ...view, showInnerPlanets: true, showOuterPlanets: true }) : null;
  const inner = innerBounds && fit(innerBounds);
  const all = allBounds ? fit(allBounds) : inner!;
  let placement = inner ? lerpPlacement(inner.placement, all.placement, zoom) : all.placement;
  let lowered = 0;
  if (inner && innerBounds && allBounds) {
    const covered = (p: Placement) => {
      controls.place(p);
      return controls.covers(innerBounds.points!, area.panels, area.width, area.height, area.labelSize);
    };
    if (covered(placement)) {
      const between = placement;
      // Everything's last again, for the far plane.
      const innerBelow = fit(innerBounds, true).placement;
      const below = lerpStraight(innerBelow, fit(allBounds, true).placement, zoom);
      // The least lowering that clears the panels, kept on the clear side.
      let clear = 1;
      for (let step = 0, coveredTo = 0; step < LOWERING_STEPS; step++) {
        const mid = (coveredTo + clear) / 2;
        if (covered(lerpPlacement(between, below, mid))) coveredTo = mid;
        else clear = mid;
      }
      lowered = clear;
      placement = lerpPlacement(between, below, lowered);
    }
  }
  return {
    placement,
    innerBelow: inner?.belowPanels ?? null,
    allBelow: all.belowPanels,
    belowPanels: lowered > 0.5 || (zoom < 0.5 && inner ? inner : all).belowPanels,
  };
}

/**
 * The placement between `a` and `b` with the camera on the straight line from one's to the other's, as far
 * along it as `lerpPlacement`'s radius is between theirs. For two fits from one angle in one band of the
 * view: whatever both keep inside that band, every placement on that line does too, which `lerpPlacement`'s
 * own, with the target moving evenly while the radius doesn't, can't promise.
 */
function lerpStraight(a: Placement, b: Placement, k: number): Placement {
  const p = lerpPlacement(a, b, k);
  const log = Math.log(b.radius / a.radius);
  const along = log === 0 ? k : Math.expm1(k * log) / Math.expm1(log);
  return { ...p, target: [0, 1, 2].map((i) => a.target[i] + (b.target[i] - a.target[i]) * along) as Vec3 };
}

/** Whether either fit moved below the panels at the top, or out from below them, since `last`: the goal jumps then, and the camera glides it out. */
export function fitFlipped(last: Pick<IntroGoal, "innerBelow" | "allBelow"> | null, next: Pick<IntroGoal, "innerBelow" | "allBelow">): boolean {
  if (!last) return false;
  return (next.innerBelow !== null && last.innerBelow !== null && next.innerBelow !== last.innerBelow) || next.allBelow !== last.allBelow;
}
