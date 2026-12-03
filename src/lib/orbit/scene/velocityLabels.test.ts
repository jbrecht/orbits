import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ARROWHEAD_RADIUS,
  EARTH_SPHERE_RADIUS,
  EARTH_LABEL_LIFT,
  MOON_LABEL_LIFT,
  PLANETS,
  PLANET_LABEL_GAP,
  SUN_SPHERE_RADIUS,
  SUN_LABEL_DROP,
  sunScale,
} from "../bodies";
import type { Vec3 } from "../cameraFit";
import { orbitsAt } from "../ephemeris";
import { fadeOverlappingLabels, type LabelBox, type ScreenDisc, type ScreenRect } from "../labelLayout";
import { bodyOffset, helixFrame, playbackRate, sceneOrbits, sunX } from "../physics";
import { orbitalPlane } from "../sky";
import { velocityArrows, type VelocityId } from "../velocities";
import {
  MIN_DRAWN_ARROW_PX,
  VELOCITY_CLEARANCE_PX,
  clearlyNearer,
  HOLD_SECONDS,
  grownBox,
  labelReach,
  newHold,
  placeVelocityLabels,
  velocityArrowOnScreen,
  velocityArrowShown,
  type VelocityArrowOnScreen,
  type VelocityLabelHold,
} from "../velocityLabels";
import { INITIAL_VIEW, PRESETS, isPlanetVisible, type ViewState } from "../view";
import { topPanels, viewInsets } from "../viewBand";
import { OrbitCameraController, viewAngles, viewBounds, type CameraView } from "./OrbitCameraController";

// The velocity arrows' labels (#54) as OrbitScene places them after each View button's fit with the Sun at
// rest, through a year of playback: the page as measured in Chrome (the info panel and the Help button at
// the top, the bar's top 189 px above the bottom), the body labels where OrbitScene first puts them, and
// every label at about its size in Chrome.
const MARGIN = 12;
const PAGE = { width: 1440, height: 900, barTop: 900 - 189 };
const BARE_PANELS: ScreenRect[] = [
  { left: 20, top: 20, right: 379, bottom: 147 },
  { left: PAGE.width - 56, top: 20, right: PAGE.width - 20, bottom: 56 },
];
const PANELS: ScreenRect[] = BARE_PANELS.map((r) => ({ left: r.left - MARGIN, top: r.top - MARGIN, right: r.right + MARGIN, bottom: r.bottom + MARGIN }));
/** The view above the control bar, where an arrowhead can be seen. */
const SEEN: ScreenRect = { left: 0, top: 0, right: PAGE.width, bottom: PAGE.barTop };
const AREA: ScreenRect = { left: MARGIN, top: MARGIN, right: PAGE.width - MARGIN, bottom: PAGE.barTop - MARGIN };
const VELOCITY_LABEL_WIDTH: Record<VelocityId, number> = { lsr: 150, galactic: 124, localGroup: 150, cmb: 118 };
const VELOCITY_LABEL_HEIGHT = 22;
const BODY_LABEL = { width: 90, height: 26 };
const MOON_LABEL = { width: 60, height: 22 };
/** How much room to spare a spot the placement passed over must have, for its label's hiding to count as a miss. */
const SLACK = 4;

let camera: THREE.PerspectiveCamera;
let controls: OrbitCameraController;

beforeEach(() => {
  const target = { addEventListener() {}, removeEventListener() {} };
  vi.stubGlobal("window", target);
  camera = new THREE.PerspectiveCamera(45, PAGE.width / PAGE.height, 0.1, 30000);
  controls = new OrbitCameraController(camera, target as unknown as HTMLElement);
});

afterEach(() => vi.unstubAllGlobals());

const project = (p: Vec3) => {
  const v = new THREE.Vector3(...p).project(camera);
  return { x: ((v.x + 1) / 2) * PAGE.width, y: ((1 - v.y) / 2) * PAGE.height, z: v.z };
};

const heliocentric = (sky: "galactic" | "lsr", extra: Partial<ViewState> = {}): ViewState => {
  const p = PRESETS.find((p) => p.id === "heliocentric")!;
  return { ...INITIAL_VIEW, preset: p.id, pitchAU: p.pitchAU, skyFrame: sky, epoch: Date.UTC(2026, 11, 1), showVelocities: true, ...extra };
};

function fit(view: ViewState, cameraView: CameraView) {
  const insets = viewInsets(PAGE.height, PAGE.barTop, PANELS);
  controls.fitInWindow(
    viewBounds(view, cameraView),
    { width: PAGE.width, height: PAGE.height, insets, panels: topPanels(PAGE.height, PANELS), labelSize: BODY_LABEL },
    viewAngles(cameraView, view.skyFrame),
  );
  camera.updateMatrixWorld();
}

/** A sphere of `radius` centred on `p`, on screen; its radius is 0 when it's behind the camera. */
function disc(p: Vec3, radius: number): ScreenDisc {
  const depth = -new THREE.Vector3(...p).applyMatrix4(camera.matrixWorldInverse).z;
  const { x, y } = project(p);
  return { x, y, r: depth > 0 ? (radius * camera.projectionMatrix.elements[5] * PAGE.height) / 2 / depth : 0 };
}

interface SceneAt {
  /** Each body label shown, where OrbitScene places it before the Sun's and Earth's labels step aside. */
  bodies: LabelBox[];
  /** The Sun, then Earth's. */
  discs: ScreenDisc[];
}

/** The body labels and the Sun's and Earth's spheres on screen, `years` into playback. */
function sceneAt(view: ViewState, years: number): SceneAt {
  const frame = helixFrame(view.pitchAU, view.spanYears);
  const orbits = sceneOrbits(orbitalPlane(view.skyFrame), orbitsAt(view.epoch));
  const x = sunX(frame, years);
  const boxes: LabelBox[] = [];
  const add = (p: Vec3, size: { width: number; height: number }, priority: number) => {
    const s = project(p);
    if (s.z <= 1) boxes.push({ x: s.x, y: s.y, ...size, depth: s.z, priority, shown: true, faded: false });
  };
  const [ex, ey, ez] = bodyOffset(orbits, "earth", years);
  // Scaled up where it would be too small to find, its label moving out with it, as frame() does.
  const sunGrowth = sunScale(disc([x, 0, 0], SUN_SPHERE_RADIUS).r);
  add([x, -SUN_LABEL_DROP * sunGrowth, 0], BODY_LABEL, 1);
  add([x + ex, ey + EARTH_LABEL_LIFT, ez], BODY_LABEL, 2);
  if (view.showMoon) {
    const [mx, my, mz] = bodyOffset(orbits, "moon", years);
    add([x + ex + mx, ey + my + MOON_LABEL_LIFT, ez + mz], MOON_LABEL, 0);
  }
  for (const p of PLANETS) {
    if (!isPlanetVisible(view, p)) continue;
    const [px, py, pz] = bodyOffset(orbits, p, years);
    add([x + px, py + p.sphereRadius + PLANET_LABEL_GAP, pz], BODY_LABEL, 0);
  }
  return { bodies: boxes, discs: [disc([x, 0, 0], SUN_SPHERE_RADIUS * sunGrowth), disc([x + ex, ey, ez], EARTH_SPHERE_RADIUS)] };
}

interface Placed {
  id: VelocityId;
  arrow: VelocityArrowOnScreen;
  label: LabelBox;
}

/** The velocity arrows and their labels, placed as OrbitScene places them in `at`, holding spots in `holds` when given. */
function place(view: ViewState, at: SceneAt, holds?: VelocityLabelHold[], dt = 0): Placed[] {
  const world = velocityArrows(view.skyFrame);
  const arrows = world.map((a) => velocityArrowOnScreen(a, a.headLength * ARROWHEAD_RADIUS, project, at.discs[0]));
  const labels: LabelBox[] = world.map((a) => ({
    x: 0,
    y: 0,
    width: VELOCITY_LABEL_WIDTH[a.id],
    height: VELOCITY_LABEL_HEIGHT,
    depth: 0,
    priority: -1,
    shown: false,
    faded: false,
  }));
  const longestFirst = world.map((_, i) => i).sort((a, b) => world[b].length - world[a].length);
  const obstacles = [...PANELS, ...at.bodies.map((b) => grownBox(b, VELOCITY_CLEARANCE_PX))];
  const covering = at.bodies.map((b) => grownBox(b, 0));
  placeVelocityLabels(arrows, labels, longestFirst, { area: AREA, obstacles, discs: at.discs, covering, coveringDiscs: [at.discs[1]] }, true, holds, dt);
  return longestFirst.map((i) => ({ id: world[i].id, arrow: arrows[i], label: labels[i] }));
}

/**
 * A spot for `placed[k]`'s label, found on a 2 px grid as far out from its head as the placement looks, with
 * room to spare: in the view, `SLACK` farther than the placement keeps from the panels, the body labels, the
 * Sun's and Earth's spheres, the labels placed before it, every shaft and the other heads, and clearly nearer
 * its own head than any other by `SLACK` more; or null when there's none, so its label had no room.
 */
function spotLeft(placed: Placed[], k: number, { bodies, discs }: SceneAt): { x: number; y: number } | null {
  const { arrow, label } = placed[k];
  const reach = labelReach(label.height);
  const clearance = VELOCITY_CLEARANCE_PX + SLACK;
  const avoid = [...PANELS, ...[...bodies, ...placed.slice(0, k).filter((p) => p.label.shown).map((p) => p.label)].map((b) => grownBox(b, clearance))];
  const drawn = placed.filter((p) => p.arrow.drawn);
  const box = { ...label };
  for (let x = arrow.tip.x - label.width / 2 - reach; x <= arrow.tip.x + label.width / 2 + reach; x += 2) {
    for (let y = arrow.tip.y - label.height / 2 - reach; y <= arrow.tip.y + label.height / 2 + reach; y += 2) {
      box.x = x;
      box.y = y;
      const own = fromHead(box, arrow);
      if (own > reach || own < 8) continue;
      const r = grownBox(box, 0);
      if (r.left < AREA.left || r.right > AREA.right || r.top < AREA.top || r.bottom > AREA.bottom) continue;
      if (avoid.some((o) => r.right > o.left && r.left < o.right && r.bottom > o.top && r.top < o.bottom)) continue;
      if (discs.some((d) => d.r > 0 && Math.hypot(Math.max(Math.abs(d.x - x) - label.width / 2, 0), Math.max(Math.abs(d.y - y) - label.height / 2, 0)) < d.r + clearance)) continue;
      if (drawn.some((p) => fromShaft(box, p.arrow) <= clearance + 1)) continue;
      if (drawn.some((p) => p.arrow !== arrow && !clearlyNearer(own + SLACK, fromHead(box, p.arrow)))) continue;
      return { x, y };
    }
  }
  return null;
}

/** How far the label's box is from the arrow's shaft, from the Sun to its head. */
function fromShaft(label: LabelBox, a: VelocityArrowOnScreen): number {
  let best = Infinity;
  for (let s = 0; s <= 80; s++) {
    const x = a.start.x + ((a.base.x - a.start.x) * s) / 80;
    const y = a.start.y + ((a.base.y - a.start.y) * s) / 80;
    best = Math.min(best, Math.hypot(Math.max(Math.abs(x - label.x) - label.width / 2, 0), Math.max(Math.abs(y - label.y) - label.height / 2, 0)));
  }
  return best;
}

/** How far the label's box is from the head's outline on screen: its tip and the two corners of its base. */
function fromHead(label: LabelBox, a: VelocityArrowOnScreen): number {
  const len = Math.hypot(a.tip.x - a.base.x, a.tip.y - a.base.y) || 1;
  const nx = -(a.tip.y - a.base.y) / len;
  const ny = (a.tip.x - a.base.x) / len;
  const corners = [a.tip, { x: a.base.x + nx * a.clearPx, y: a.base.y + ny * a.clearPx }, { x: a.base.x - nx * a.clearPx, y: a.base.y - ny * a.clearPx }];
  let best = Infinity;
  for (let k = 0; k < 3; k++) {
    const p = corners[k];
    const q = corners[(k + 1) % 3];
    for (let s = 0; s <= 40; s++) {
      const x = p.x + ((q.x - p.x) * s) / 40;
      const y = p.y + ((q.y - p.y) * s) / 40;
      const dx = Math.max(Math.abs(x - label.x) - label.width / 2, 0);
      const dy = Math.max(Math.abs(y - label.y) - label.height / 2, 0);
      best = Math.min(best, Math.hypot(dx, dy));
    }
  }
  return best;
}

/** How far the arrow's tip lands outside the Sun on screen. */
const outsideSun = (a: VelocityArrowOnScreen, { discs: [sun] }: SceneAt) => Math.hypot(a.tip.x - sun.x, a.tip.y - sun.y) - sun.r;

/** Whether a body label or Earth's disc covers the arrow's head, so its label is rightly hidden. */
const headCovered = (a: VelocityArrowOnScreen, { bodies, discs: [, earth] }: SceneAt) => {
  const x = (a.tip.x + a.base.x) / 2;
  const y = (a.tip.y + a.base.y) / 2;
  return bodies.some((b) => Math.abs(x - b.x) < b.width / 2 && Math.abs(y - b.y) < b.height / 2) || Math.hypot(x - earth.x, y - earth.y) < earth.r;
};

const views = ["angled", "alongPath", "side", "faceOn"] as const;
const cases = (["galactic", "lsr"] as const).flatMap((sky) =>
  (
    [
      ["Earth alone", {}],
      ["the inner planets", { showInnerPlanets: true }],
      ["the Moon", { showMoon: true }],
      ["the outer planets", { showOuterPlanets: true }],
      ["the inner and outer planets", { showInnerPlanets: true, showOuterPlanets: true }],
      ["everything", { showMoon: true, showInnerPlanets: true, showOuterPlanets: true }],
    ] as const
  ).map(([shown, extra]) => [sky, shown, heliocentric(sky, extra)] as const),
);
// A year of playback in steps, so the planets' labels sweep past the arrows.
const PHASES = Array.from({ length: 12 }, (_, k) => k / 12);

describe("velocity labels at Heliocentric", () => {
  it.each(cases)("in the %s sky with %s are never faded, sit by their own head and label every arrow drawn where there's room", (_, __, view) => {
    const problems: string[] = [];
    for (const cameraView of views) {
      fit(view, cameraView);
      for (const years of PHASES) {
        const at = sceneAt(view, years);
        const { bodies } = at;
        const placed = place(view, at);
        const where = `${cameraView}, ${years.toFixed(2)} yr`;
        const all = [...bodies, ...placed.map((p) => p.label)];
        fadeOverlappingLabels(all, 2);
        for (const [k, { id, arrow, label }] of placed.entries()) {
          if (label.shown && label.faded) problems.push(`${where}: ${id}'s label is faded`);
          if (arrow.drawn && arrow.labelled && !label.shown && !headCovered(arrow, at)) {
            const spot = spotLeft(placed, k, at);
            if (spot) problems.push(`${where}: ${id}'s arrow is drawn, ${outsideSun(arrow, at).toFixed(0)} px past the Sun, unlabelled, with room at (${spot.x.toFixed(0)}, ${spot.y.toFixed(0)})`);
          }
          if (!label.shown) continue;
          if (headCovered(arrow, at)) problems.push(`${where}: ${id}'s label is shown for a head under a body label or Earth`);
          for (const [n, d] of at.discs.entries()) {
            const gap = Math.hypot(Math.max(Math.abs(d.x - label.x) - label.width / 2, 0), Math.max(Math.abs(d.y - label.y) - label.height / 2, 0)) - d.r;
            if (d.r > 0 && gap < 0) problems.push(`${where}: ${id}'s label is over ${n === 0 ? "the Sun" : "Earth"}`);
          }
          const own = fromHead(label, arrow);
          for (const other of placed) {
            if (other.id === id || !other.arrow.drawn) continue;
            const d = fromHead(label, other.arrow);
            if (d <= own) problems.push(`${where}: ${id}'s label is ${d.toFixed(1)} px from ${other.id}'s head, ${own.toFixed(1)} px from its own`);
          }
          const box = grownBox(label, 0);
          if (box.left < AREA.left || box.right > AREA.right || box.top < AREA.top || box.bottom > AREA.bottom) {
            problems.push(`${where}: ${id}'s label leaves the view`);
          }
          for (const r of PANELS) {
            if (box.right > r.left && box.left < r.right && box.bottom > r.top && box.top < r.bottom) problems.push(`${where}: ${id}'s label is under a panel`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });

  // #85: an arrow is drawn only while it's named. Its head's place is worked out here, apart from the rule under test.
  it.each(cases)("in the %s sky with %s draw no arrow with its head in view and no label", (_, __, view) => {
    const problems: string[] = [];
    let drawn = 0;
    for (const cameraView of views) {
      fit(view, cameraView);
      for (const years of PHASES) {
        const at = sceneAt(view, years);
        const placed = place(view, at);
        fadeOverlappingLabels([...at.bodies, ...placed.map((p) => p.label)], 2);
        for (const { id, arrow, label } of placed) {
          const named = label.shown && !label.faded;
          if (!velocityArrowShown(arrow, named, true, SEEN, BARE_PANELS)) continue;
          drawn++;
          if (named || !arrow.labelled) continue;
          const x = (arrow.tip.x + arrow.base.x) / 2;
          const y = (arrow.tip.y + arrow.base.y) / 2;
          const underPanel = BARE_PANELS.some((r) => x > r.left && x < r.right && y > r.top && y < r.bottom);
          if (x >= 0 && x <= PAGE.width && y >= 0 && y <= PAGE.barTop && !underPanel) {
            problems.push(`${cameraView}, ${years.toFixed(2)} yr: ${id}'s arrow is drawn with its head at (${x.toFixed(0)}, ${y.toFixed(0)}) and no label`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
    // The rule mustn't pass by drawing nothing.
    expect(drawn).toBeGreaterThan(0);
  });

  // The rule hides only what it must: with nothing but Earth to get in the way, an arrow long enough to label stays.
  it.each(["galactic", "lsr"] as const)("in the %s sky with Earth alone keep every arrow 40 px or more past the Sun drawn all year", (sky) => {
    const view = heliocentric(sky);
    const problems: string[] = [];
    for (const cameraView of views) {
      fit(view, cameraView);
      for (const years of PHASES) {
        const at = sceneAt(view, years);
        const placed = place(view, at);
        fadeOverlappingLabels([...at.bodies, ...placed.map((p) => p.label)], 2);
        for (const { id, arrow, label } of placed) {
          if (!arrow.drawn || outsideSun(arrow, at) < 40) continue;
          if (!velocityArrowShown(arrow, label.shown && !label.faded, true, SEEN, BARE_PANELS)) {
            problems.push(`${cameraView}, ${years.toFixed(2)} yr: ${id}'s arrow, ${outsideSun(arrow, at).toFixed(0)} px past the Sun, is hidden`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });

  // The arrows #54's last design review found showing as unlabelled balls, and the Galaxy arrow the 20° rule
  // left unlabelled with the inner planets.
  it("hides the Nearby stars arrow, end-on in the galactic sky's Angled view, shaft, head and label", () => {
    const view = heliocentric("galactic", { showInnerPlanets: true });
    fit(view, "angled");
    const at = sceneAt(view, 0);
    const lsr = place(view, at).find((p) => p.id === "lsr")!;
    expect(outsideSun(lsr.arrow, at)).toBeLessThan(MIN_DRAWN_ARROW_PX);
    expect(lsr.arrow.drawn).toBe(false);
    expect(lsr.label.shown).toBe(false);
  });

  // Pointing nearly away from the camera, its shaft is behind the Sun; it's drawn only as far as its tip lands clear of the Sun.
  it("draws the Local Group arrow, nearly end-on in the galactic sky's Along Path view, only once its tip lands clear of the Sun", () => {
    const view = heliocentric("galactic");
    fit(view, "alongPath");
    const at = sceneAt(view, 0);
    const localGroup = place(view, at).find((p) => p.id === "localGroup")!;
    expect(localGroup.arrow.drawn).toBe(outsideSun(localGroup.arrow, at) >= MIN_DRAWN_ARROW_PX);
  });

  it("labels the Nearby stars arrow in the LSR sky, with the inner planets and the Moon, in every view where it's drawn", () => {
    const view = heliocentric("lsr", { showInnerPlanets: true, showMoon: true });
    for (const cameraView of views) {
      fit(view, cameraView);
      const at = sceneAt(view, 0);
      const lsr = place(view, at).find((p) => p.id === "lsr")!;
      if (lsr.arrow.drawn && !headCovered(lsr.arrow, at)) expect(lsr.label.shown, cameraView).toBe(true);
    }
  });

  // Face-on it points well out of the ecliptic, so it's drawn only once zoomed in, and then labelled.
  it.each([0.5, 0.35, 0.25])("labels the Nearby stars arrow Face-on, zoomed in to %s of the fit", (share) => {
    const view = heliocentric("lsr", { showInnerPlanets: true, showMoon: true });
    fit(view, "faceOn");
    controls.place({ ...controls.placement(), radius: controls.placement().radius * share });
    camera.updateMatrixWorld();
    const at = sceneAt(view, 0);
    const lsr = place(view, at).find((p) => p.id === "lsr")!;
    expect(lsr.arrow.drawn).toBe(true);
    expect(headCovered(lsr.arrow, at)).toBe(false);
    expect(lsr.label.shown).toBe(true);
  });

  it("labels the Galaxy arrow with the inner planets in every view where it's drawn", () => {
    const view = heliocentric("galactic", { showInnerPlanets: true });
    for (const cameraView of views) {
      fit(view, cameraView);
      const galaxy = place(view, sceneAt(view, 0)).find((p) => p.id === "galactic")!;
      if (galaxy.arrow.drawn) expect(galaxy.label.shown, cameraView).toBe(true);
    }
  });

  // At 60 frames a second, as the planets' labels sweep past: a label that gives up a spot goes back to it
  // only once it has been clear HOLD_SECONDS, so it never hops away and straight back; and one hidden, while
  // something passes or from the start, stays hidden until a spot has been clear that long, so it never blinks.
  it.each([
    ["the LSR sky's Angled view", heliocentric("lsr"), "angled"],
    ["the LSR sky's Angled view with the inner planets", heliocentric("lsr", { showInnerPlanets: true }), "angled"],
    ["the galactic sky's Side view with the inner planets", heliocentric("galactic", { showInnerPlanets: true }), "side"],
    ["the LSR sky's Side view with the inner planets", heliocentric("lsr", { showInnerPlanets: true }), "side"],
  ] as const)("hold their spots through playback in %s", (_, view, cameraView) => {
    fit(view, cameraView);
    const holds = velocityArrows(view.skyFrame).map(newHold);
    const dt = 1 / 60;
    const rate = playbackRate(view);
    const trail = new Map<VelocityId, { x: number; y: number; t: number }[]>();
    const hiddenAt = new Map<VelocityId, number>();
    const problems: string[] = [];
    for (let frame = 0; frame < 14 * 60; frame++) {
      const t = frame * dt;
      for (const { id, label } of place(view, sceneAt(view, t * rate), holds, frame === 0 ? 0 : dt)) {
        if (!label.shown) {
          if (!hiddenAt.has(id)) hiddenAt.set(id, t);
          continue;
        }
        const since = hiddenAt.get(id);
        hiddenAt.delete(id);
        if (since !== undefined && t - since < HOLD_SECONDS - dt / 2) problems.push(`${id} blinked back after ${(t - since).toFixed(2)} s at ${t.toFixed(2)} s`);
        const spots = trail.get(id) ?? [];
        trail.set(id, spots);
        const last = spots.at(-1);
        if (last && Math.hypot(label.x - last.x, label.y - last.y) < 1) continue;
        // A move: back to a spot it left less than HOLD_SECONDS ago is a hop.
        const prev = spots.at(-2);
        if (prev && last && Math.hypot(label.x - prev.x, label.y - prev.y) < 1 && t - last.t < HOLD_SECONDS - dt / 2) {
          problems.push(`${id} hopped back after ${(t - last.t).toFixed(2)} s at ${t.toFixed(2)} s`);
        }
        spots.push({ x: label.x, y: label.y, t });
      }
    }
    expect(problems).toEqual([]);
  });
});
