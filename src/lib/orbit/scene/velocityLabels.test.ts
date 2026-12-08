import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ARROWHEAD_RADIUS,
  EARTH_SPHERE_RADIUS,
  EARTH_LABEL_LIFT,
  EARTH_TRUE_RADIUS,
  labelCentreY,
  PLANETS,
  PLANET_LABEL_GAP,
  planetReach,
  SUN_SPHERE_RADIUS,
  SUN_LABEL_DROP,
  SUN_TRUE_RADIUS,
  sunScale,
  TRUE_SIZE_FADE_RADIUS_PX,
  trueRadius,
  trueReach,
  type BodyId,
} from "../bodies";
import type { Vec3 } from "../cameraFit";
import { orbitsAt } from "../ephemeris";
import { fadeOverlappingLabels, type LabelBox, type ScreenDisc, type ScreenRect } from "../labelLayout";
import { LabelsAhead, type Projector } from "../labelsAhead";
import { bodyOffset, helixFrame, playbackRate, sceneOrbits, sunX } from "../physics";
import { orbitalPlane } from "../sky";
import { velocityArrows, type VelocityId } from "../velocities";
import {
  MIN_DRAWN_ARROW_PX,
  VELOCITY_CLEARANCE_PX,
  clearlyNearer,
  grownBox,
  labelReach,
  newHold,
  placeVelocityLabels,
  recheckHolds,
  velocityArrowOnScreen,
  velocityArrowShown,
  type VelocityArrowOnScreen,
  type VelocityLabelHold,
} from "../velocityLabels";
import { INITIAL_VIEW, PLAYBACK_SPEEDS, PRESETS, isPlanetVisible, type ViewState } from "../view";
import { topPanels, viewInsets } from "../viewBand";
import { OrbitCameraController, viewAngles, viewBounds, type CameraView } from "./OrbitCameraController";

// The velocity arrows' labels (#54) as OrbitScene places them after each View button's fit with the Sun at
// rest, at moments through a year and, frame by frame, through 30 s of playback (#86): the page as measured in Chrome (the info panel and the Help button at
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
  /** Each body label shown, where OrbitScene places it. */
  bodies: LabelBox[];
  byId: Partial<Record<BodyId, LabelBox>>;
  /** The labels among them that aren't faded, under another or over the Sun or Earth, so hide an arrowhead under them. */
  covering: ScreenRect[];
  /** The Sun, then Earth's. */
  discs: ScreenDisc[];
  /** Each planet shown, with its band or rings, by name. */
  planetDiscs: { name: string; disc: ScreenDisc }[];
  /** The Sun's place on the axis. */
  sunX: number;
}

/** The body labels and the bodies' spheres on screen, `years` into playback. */
function sceneAt(view: ViewState, years: number): SceneAt {
  const frame = helixFrame(view.pitchAU, view.spanYears);
  const orbits = sceneOrbits(orbitalPlane(view.skyFrame), orbitsAt(view.epoch));
  const x = sunX(frame, years);
  const boxes: LabelBox[] = [];
  const byId: Partial<Record<BodyId, LabelBox>> = {};
  const addAt = (id: BodyId, s: { x: number; z: number }, y: number, priority: number) => {
    const box = { x: s.x, y, ...BODY_LABEL, depth: s.z, priority, shown: s.z <= 1, faded: false };
    byId[id] = box;
    if (box.shown) boxes.push(box);
  };
  const add = (id: BodyId, p: Vec3, priority: number) => {
    const s = project(p);
    addAt(id, s, s.y, priority);
  };
  // In True Sizes, as frame() does: a fixed gap from its body on screen, on the other side where a panel is in the way.
  const beside = (id: BodyId, p: Vec3, radius: number, up: 1 | -1, priority: number) => {
    const s = project(p);
    addAt(id, s, labelCentreY(s.y, disc(p, radius).r, { x: s.x, ...BODY_LABEL }, up, AREA, PANELS), priority);
  };
  const [ex, ey, ez] = bodyOffset(orbits, "earth", years);
  let discs: ScreenDisc[];
  const planetDiscs: SceneAt["planetDiscs"] = [];
  if (view.trueSize) {
    beside("sun", [x, 0, 0], SUN_TRUE_RADIUS, -1, 1);
    beside("earth", [x + ex, ey, ez], EARTH_TRUE_RADIUS, 1, 2);
    for (const p of PLANETS) {
      if (!isPlanetVisible(view, p)) continue;
      const [px, py, pz] = bodyOffset(orbits, p, years);
      beside(p.id, [x + px, py, pz], trueRadius(p), 1, 0);
    }
    // The discs that fade the labels over them are no smaller than the floor.
    const floored = (d: ScreenDisc): ScreenDisc => ({ ...d, r: d.r > 0 ? Math.max(d.r, TRUE_SIZE_FADE_RADIUS_PX) : 0 });
    for (const p of PLANETS) {
      if (!isPlanetVisible(view, p)) continue;
      const [px, py, pz] = bodyOffset(orbits, p, years);
      planetDiscs.push({ name: p.name, disc: floored(disc([x + px, py, pz], trueReach(p))) });
    }
    discs = [floored(disc([x, 0, 0], SUN_TRUE_RADIUS)), floored(disc([x + ex, ey, ez], EARTH_TRUE_RADIUS))];
  } else {
    // Scaled up where it would be too small to find, its label moving out with it, as frame() does.
    const sunGrowth = sunScale(disc([x, 0, 0], SUN_SPHERE_RADIUS).r);
    add("sun", [x, -SUN_LABEL_DROP * sunGrowth, 0], 1);
    add("earth", [x + ex, ey + EARTH_LABEL_LIFT, ez], 2);
    for (const p of PLANETS) {
      if (!isPlanetVisible(view, p)) continue;
      const [px, py, pz] = bodyOffset(orbits, p, years);
      add(p.id, [x + px, py + p.sphereRadius + PLANET_LABEL_GAP, pz], 0);
      planetDiscs.push({ name: p.name, disc: disc([x + px, py, pz], planetReach(p)) });
    }
    discs = [disc([x, 0, 0], SUN_SPHERE_RADIUS * sunGrowth), disc([x + ex, ey, ez], EARTH_SPHERE_RADIUS)];
  }
  // As OrbitScene fades them: under a label that outranks them, or over the Sun's or Earth's sphere.
  fadeOverlappingLabels([...boxes], undefined, [
    { ...discs[0], priority: 1 },
    { ...discs[1], priority: 2 },
  ]);
  return { bodies: boxes, byId, covering: boxes.filter((b) => !b.faded).map((b) => grownBox(b, 0)), discs, planetDiscs, sunX: x };
}

const projector: Projector = {
  point(x, y, z, out) {
    Object.assign(out, project([x, y, z]));
  },
  disc(x, y, z, radius, out) {
    Object.assign(out, disc([x, y, z], radius));
  },
};

/** What a run of playback carries from frame to frame, as OrbitScene does: each label's hold and its box. */
interface Playback {
  holds: VelocityLabelHold[];
  labels: LabelBox[];
  ahead: LabelsAhead;
}

const newPlayback = (view: ViewState): Playback => ({
  holds: velocityArrows(view.skyFrame).map(newHold),
  labels: velocityArrows(view.skyFrame).map((a) => velocityLabel(a.id)),
  ahead: new LabelsAhead(),
});

const velocityLabel = (id: VelocityId): LabelBox => ({
  x: 0,
  y: 0,
  width: VELOCITY_LABEL_WIDTH[id],
  height: VELOCITY_LABEL_HEIGHT,
  depth: 0,
  priority: -1,
  shown: false,
  faded: false,
});

interface Placed {
  id: VelocityId;
  arrow: VelocityArrowOnScreen;
  label: LabelBox;
}

/**
 * The velocity arrows and their labels, placed as OrbitScene places them in `at`. With `playback`, `years` into
 * it and `dt` seconds after the frame before, as it places them while `playing`: holding spots, and looking ahead.
 */
function place(view: ViewState, at: SceneAt, playback?: Playback, years = 0, dt = 0, playing = true): Placed[] {
  const world = velocityArrows(view.skyFrame, view.trueSize ? SUN_TRUE_RADIUS : SUN_SPHERE_RADIUS);
  const arrows = world.map((a) => velocityArrowOnScreen(a, a.headLength * ARROWHEAD_RADIUS, project, at.discs[0]));
  const labels = playback?.labels ?? world.map((a) => velocityLabel(a.id));
  const longestFirst = world.map((_, i) => i).sort((a, b) => world[b].length - world[a].length);
  const obstacles = [...PANELS, ...at.bodies.map((b) => grownBox(b, VELOCITY_CLEARANCE_PX))];
  const planetDiscs = at.planetDiscs.map((p) => p.disc);
  const ahead = playback?.ahead.fill({
    view,
    orbits: sceneOrbits(orbitalPlane(view.skyFrame), orbitsAt(view.epoch)),
    phase: years,
    sunX: at.sunX,
    labelOf: (id) => at.byId[id],
    area: AREA,
    panels: PANELS,
    sunDisc: { ...at.discs[0], priority: 1 },
    earthPriority: 2,
    projector,
  }, playbackRate(view));
  placeVelocityLabels(
    arrows,
    labels,
    longestFirst,
    { area: AREA, obstacles, discs: [...at.discs, ...planetDiscs], covering: at.covering, coveringDiscs: [at.discs[1]], ahead },
    true,
    playback?.holds,
    dt,
    playing,
  );
  return longestFirst.map((i) => ({ id: world[i].id, arrow: arrows[i], label: labels[i] }));
}

/**
 * A spot for `placed[k]`'s label, found on a 2 px grid as far out from its head as the placement looks, with
 * room to spare: in the view, `SLACK` farther than the placement keeps from the panels, the body labels, the
 * bodies' spheres, the labels placed before it, every shaft and the other heads, and clearly nearer
 * its own head than any other by `SLACK` more; or null when there's none, so its label had no room.
 */
function spotLeft(placed: Placed[], k: number, at: SceneAt): { x: number; y: number } | null {
  const { bodies } = at;
  const discs = [...at.discs, ...at.planetDiscs.map((p) => p.disc)];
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

/** Whether a body label that isn't faded, or Earth's disc, covers the arrow's head, so its label is rightly hidden. */
const headCovered = (a: VelocityArrowOnScreen, { covering, discs: [, earth] }: SceneAt) => {
  const x = (a.tip.x + a.base.x) / 2;
  const y = (a.tip.y + a.base.y) / 2;
  return covering.some((r) => x > r.left && x < r.right && y > r.top && y < r.bottom) || Math.hypot(x - earth.x, y - earth.y) < earth.r;
};

/** The bodies whose spheres (with Jupiter's band and Saturn's rings) `label` is over. */
const spheresUnder = (label: LabelBox, at: SceneAt): string[] =>
  [{ name: "the Sun", disc: at.discs[0] }, { name: "Earth", disc: at.discs[1] }, ...at.planetDiscs]
    .filter(({ disc: d }) => d.r > 0 && Math.hypot(Math.max(Math.abs(d.x - label.x) - label.width / 2, 0), Math.max(Math.abs(d.y - label.y) - label.height / 2, 0)) < d.r)
    .map((b) => b.name);

const views = ["angled", "alongPath", "side", "faceOn"] as const;
const cases = (["galactic", "lsr"] as const).flatMap((sky) =>
  (
    [
      ["Earth alone", {}],
      ["the inner planets", { showInnerPlanets: true }],
      ["the outer planets", { showOuterPlanets: true }],
      ["the inner and outer planets", { showInnerPlanets: true, showOuterPlanets: true }],
    ] as const
  ).flatMap(([shown, extra]) => [
    [sky, shown, heliocentric(sky, extra)] as const,
    [sky, `${shown} at their true sizes`, heliocentric(sky, { ...extra, trueSize: true })] as const,
  ]),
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
          for (const body of spheresUnder(label, at)) problems.push(`${where}: ${id}'s label is over ${body}`);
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
  // In True Sizes the body labels stand off their dots, so with the outer planets' fit, where the longest arrow is some
  // 36 px, the labels round the Sun leave no arrow room for its name in the galactic sky: none is drawn until zoomed in.
  const NONE_DRAWN = new Set(["galactic, the outer planets at their true sizes", "galactic, the inner and outer planets at their true sizes"]);
  it.each(cases)("in the %s sky with %s draw no arrow with its head in view and no label", (sky, shown, view) => {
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
    expect(drawn > 0, `${drawn} drawn`).toBe(!NONE_DRAWN.has(`${sky}, ${shown}`));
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

  it("labels the Nearby stars arrow in the LSR sky, with the inner planets, in every view where it's drawn", () => {
    const view = heliocentric("lsr", { showInnerPlanets: true });
    for (const cameraView of views) {
      fit(view, cameraView);
      const at = sceneAt(view, 0);
      const lsr = place(view, at).find((p) => p.id === "lsr")!;
      if (lsr.arrow.drawn && !headCovered(lsr.arrow, at)) expect(lsr.label.shown, cameraView).toBe(true);
    }
  });

  // Face-on it points well out of the ecliptic, so it's drawn only once zoomed in, and then labelled.
  it.each([0.5, 0.35, 0.25])("labels the Nearby stars arrow Face-on, zoomed in to %s of the fit", (share) => {
    const view = heliocentric("lsr", { showInnerPlanets: true });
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

  // #86, at 60 frames a second, as the planets' labels sweep past: a label shows only where it will stay
  // clear, so it never shows for less than 2 s, whatever is about to pass; it never moves while it shows;
  // and once covered it's gone for a second at the least, so it never blinks. The 2 s and the second are
  // the issue's, written out here so that changing the constants can't loosen them.
  const SHOWN_SECONDS = 2;
  const GONE_SECONDS = 1;
  // What covers a label here is worked out frame by frame, apart from the look-ahead under test. Face-on
  // is the view the button gives at rest; the others are reached by turning the camera.
  const SECONDS = 30;
  const quarter = PLAYBACK_SPEEDS[0];
  const fastest = PLAYBACK_SPEEDS[PLAYBACK_SPEEDS.length - 1];
  const playbackCases = [
    ["the LSR sky's Face-on view with the inner planets", heliocentric("lsr", { showInnerPlanets: true }), "faceOn"],
    ["the galactic sky's Face-on view with the inner planets", heliocentric("galactic", { showInnerPlanets: true }), "faceOn"],
    ["the LSR sky's Angled view", heliocentric("lsr"), "angled"],
    ["the LSR sky's Angled view with the inner planets", heliocentric("lsr", { showInnerPlanets: true }), "angled"],
    ["the galactic sky's Angled view with the inner planets", heliocentric("galactic", { showInnerPlanets: true }), "angled"],
    ["the galactic sky's Side view with the inner planets", heliocentric("galactic", { showInnerPlanets: true }), "side"],
    ["the LSR sky's Side view with the inner planets", heliocentric("lsr", { showInnerPlanets: true }), "side"],
    ["the LSR sky's Angled view with everything", heliocentric("lsr", { showInnerPlanets: true, showOuterPlanets: true }), "angled"],
    ["the LSR sky's Side view with the outer planets", heliocentric("lsr", { showOuterPlanets: true }), "side"],
    // In True Sizes: views where a body label crosses a velocity label's spot, so the look-ahead is put to work.
    ["the galactic sky's Face-on view with the inner planets at their true sizes", heliocentric("galactic", { showInnerPlanets: true, trueSize: true }), "faceOn"],
    ["the LSR sky's Angled view with Earth at its true size", heliocentric("lsr", { trueSize: true }), "angled"],
    ["the LSR sky's Angled view with the inner planets at their true sizes", heliocentric("lsr", { showInnerPlanets: true, trueSize: true }), "angled"],
    [`the LSR sky's Side view with the inner planets at ${quarter}×`, heliocentric("lsr", { showInnerPlanets: true, playbackSpeed: quarter }), "side"],
    [`the LSR sky's Angled view with the inner planets at ${fastest}×`, heliocentric("lsr", { showInnerPlanets: true, playbackSpeed: fastest }), "angled"],
  ] as const;

  /** Each label's showings through `SECONDS` of playback, as [start, length] in seconds, with what went wrong. */
  function play(view: ViewState, cameraView: CameraView) {
    fit(view, cameraView);
    const playback = newPlayback(view);
    const dt = 1 / 60;
    const rate = playbackRate(view);
    const shownAt = new Map<VelocityId, { t: number; x: number; y: number }>();
    const hiddenAt = new Map<VelocityId, number>();
    const showings = new Map<VelocityId, [number, number][]>();
    const problems: string[] = [];
    const frames = SECONDS * 60;
    for (let frame = 0; frame <= frames; frame++) {
      const t = frame * dt;
      const years = t * rate;
      const at = sceneAt(view, years);
      for (const { id, label } of place(view, at, playback, years, frame === 0 ? 0 : dt)) {
        const since = shownAt.get(id);
        // #109: never over a body's sphere, held or not.
        if (label.shown) for (const body of spheresUnder(label, at)) problems.push(`${id} is over ${body} at ${t.toFixed(2)} s`);
        if (!label.shown) {
          if (since === undefined) continue;
          shownAt.delete(id);
          hiddenAt.set(id, t);
          showings.set(id, [...(showings.get(id) ?? []), [since.t, t - since.t]]);
          if (t - since.t < SHOWN_SECONDS - dt / 2) problems.push(`${id} showed for only ${(t - since.t).toFixed(2)} s, from ${since.t.toFixed(2)} s`);
          continue;
        }
        if (since !== undefined) {
          if (Math.hypot(label.x - since.x, label.y - since.y) > 0.5) problems.push(`${id} moved at ${t.toFixed(2)} s`);
          continue;
        }
        shownAt.set(id, { t, x: label.x, y: label.y });
        const gone = hiddenAt.get(id);
        if (gone !== undefined && t - gone < GONE_SECONDS - dt / 2) problems.push(`${id} blinked: back ${(t - gone).toFixed(2)} s after it went, at ${t.toFixed(2)} s`);
      }
    }
    // Still showing at the end.
    for (const [id, since] of shownAt) showings.set(id, [...(showings.get(id) ?? []), [since.t, SECONDS - since.t]]);
    return { showings, problems };
  }

  it.each(playbackCases)("show for 2 s or more at a time, never move and never blink, through playback in %s", (_, view, cameraView) => {
    const { showings, problems } = play(view, cameraView);
    expect(problems).toEqual([]);
    // It mustn't pass by showing nothing.
    expect(showings.size).toBeGreaterThan(0);
    // The True Sizes cases are chosen so a body label crosses a velocity label's spot: some label is hidden, or shown again, along the way.
    if (view.trueSize) expect([...showings.values()].flat().some(([start, length]) => start > 0 || start + length < SECONDS)).toBe(true);
  });

  // Paused at moments through a lap of Mercury's and then played: a label shown while paused either stays
  // exactly where it was, for 2 s or more, or goes at once; none hops as Play is pressed.
  it("keep each label where it was, or hide it, as playback starts in the LSR sky's Side view with the inner planets", () => {
    const view = heliocentric("lsr", { showInnerPlanets: true });
    fit(view, "side");
    const dt = 1 / 60;
    const rate = playbackRate(view);
    const problems: string[] = [];
    let kept = 0;
    let hidden = 0;
    for (let start = 0; start < 6; start += 0.3) {
      const playback = newPlayback(view);
      const paused = new Map(place(view, sceneAt(view, start * rate), playback, start * rate, 0, false).map((p) => [p.id, { ...p.label }]));
      recheckHolds(playback.holds);
      const gone = new Set<VelocityId>();
      for (let frame = 1; frame <= (SHOWN_SECONDS + 0.5) * 60; frame++) {
        const t = start + frame * dt;
        for (const { id, label } of place(view, sceneAt(view, t * rate), playback, t * rate, dt)) {
          const was = paused.get(id)!;
          if (!was.shown || gone.has(id)) continue;
          if (!label.shown) {
            gone.add(id);
            if (frame > 1 && frame * dt < SHOWN_SECONDS - dt / 2) problems.push(`paused at ${start.toFixed(1)} s: ${id} stayed at Play and went ${(frame * dt).toFixed(2)} s later`);
            if (frame === 1) hidden++;
          } else if (Math.hypot(label.x - was.x, label.y - was.y) > 0.5) {
            problems.push(`paused at ${start.toFixed(1)} s: ${id} moved ${(frame * dt).toFixed(2)} s after Play`);
          } else if (frame === 1) {
            kept++;
          }
        }
      }
    }
    expect(problems).toEqual([]);
    // Both happen: it mustn't pass by keeping nothing, or by hiding nothing.
    expect(kept).toBeGreaterThan(0);
    expect(hidden).toBeGreaterThan(0);
  });

  // The look-ahead mustn't pass by hiding everything: where nothing crosses an arrow it stays, and one
  // Earth's label crosses once a lap (5 s) comes back each time.
  it("keep the CMB arrow named throughout in the LSR sky's Angled view, and bring the Local Group's back after Earth passes", () => {
    const { showings } = play(heliocentric("lsr"), "angled");
    expect(showings.get("cmb")).toEqual([[0, SECONDS]]);
    expect(showings.get("localGroup")!.length).toBeGreaterThanOrEqual(5);
  });

  // #85's review: Mercury's label, faded over the Sun, hid the Nearby stars arrow each lap. Faded, it lets the head show.
  it("keep the Nearby stars arrow named much of the time in the LSR sky's Side view with the inner planets", () => {
    const { showings } = play(heliocentric("lsr", { showInnerPlanets: true }), "side");
    const shown = showings.get("lsr")!.reduce((sum, [, length]) => sum + length, 0);
    expect(shown).toBeGreaterThan(SECONDS / 3);
  });
});
