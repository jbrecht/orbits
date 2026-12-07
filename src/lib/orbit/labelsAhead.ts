import {
  EARTH_LABEL_LIFT,
  EARTH_SPHERE_RADIUS,
  EARTH_TRUE_RADIUS,
  labelCentreY,
  PLANETS,
  PLANET_LABEL_GAP,
  TRUE_SIZE_FADE_RADIUS_PX,
  trueRadius,
  type BodyId,
} from "./bodies";
import type { Vec3 } from "./cameraFit";
import { fadeOverlappingLabels, type LabelBox, type RankedDisc, type ScreenDisc, type ScreenRect } from "./labelLayout";
import { bodyOffset, type SceneOrbits } from "./physics";
import { LOOK_AHEAD_SECONDS, VELOCITY_CLEARANCE_PX, type VelocityLabelAhead } from "./velocityLabels";
import { isPlanetVisible, type ViewState } from "./view";

/** How far apart in time the look-ahead places the bodies; what they cross in between is covered by sweeping each from one place to the next. */
export const LOOK_AHEAD_STEP_SECONDS = 1 / 30;
const STRETCHES = Math.round(LOOK_AHEAD_SECONDS / LOOK_AHEAD_STEP_SECONDS);

/** Projects world positions to CSS pixels through the camera, as the scene does for its labels and discs. */
export interface Projector {
  /** Writes where (x, y, z) lands to `out`, with its normalized depth: above 1 is behind the camera. */
  point(x: number, y: number, z: number, out: { x: number; y: number; z: number }): void;
  /** Writes where a sphere of `radius` centred on (x, y, z) lands to `out`; its radius is 0 when it's behind the camera. */
  disc(x: number, y: number, z: number, radius: number, out: ScreenDisc): void;
}

/** What the look-ahead needs of the scene as it is now, with the Sun at rest. */
export interface AheadScene {
  /** What's shown. */
  view: ViewState;
  orbits: SceneOrbits;
  /** Playback's phase now, in years. */
  phase: number;
  /** The Sun's place on the axis. */
  sunX: number;
  /** Each body's label as placed this frame, for its size and priority (and, for the Sun's, which holds still, its place); undefined for a body with none. */
  labelOf(id: BodyId): LabelBox | undefined;
  /** Where labels may go, and the panels at the top: in True Sizes a label that would land under one goes on the other side of its body (`labelCentreY`). */
  area: ScreenRect;
  panels: readonly ScreenRect[];
  /** The Sun's sphere on screen, which fades the labels over it that rank below it. */
  sunDisc: RankedDisc;
  /** The priority Earth's sphere fades labels with. */
  earthPriority: number;
  projector: Projector;
}

const BODY_IDS: readonly BodyId[] = ["sun", "earth", ...PLANETS.map((p) => p.id)];
const NOTHING = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };

interface Moment {
  /** Each of `BODY_IDS`' labels, in that order. */
  labels: LabelBox[];
  /** The same boxes, in whatever order `fadeOverlappingLabels` left them. */
  ranked: LabelBox[];
  discs: [RankedDisc, RankedDisc];
}

/**
 * Where the body labels and Earth's sphere will be over the next
 * `LOOK_AHEAD_SECONDS` of playback, for `placeVelocityLabels`: with the Sun at
 * rest and the camera still, only they move, each along its orbit at
 * playback's rate. The bodies are placed every `LOOK_AHEAD_STEP_SECONDS`, as
 * `OrbitScene.frame` places them, and faded as `fadeOverlappingLabels` will
 * fade them; each stretch between two of those moments then holds the box
 * round both places of each label, and the disc round both of Earth's, each
 * grown by about how far its path bows out between the two (`bow`), so
 * nothing slips through between them, however fast playback runs. Everything
 * is written into buffers made once, since `frame()` fills it every frame.
 */
export class LabelsAhead {
  private readonly moments: Moment[] = [];
  private readonly stretches: { obstacles: ScreenRect[]; covering: ScreenRect[]; discs: ScreenDisc[] }[] = [];
  private readonly offset: Vec3 = [0, 0, 0];
  private readonly planetOffset: Vec3 = [0, 0, 0];
  private readonly point = { x: 0, y: 0, z: 0 };
  private readonly body: ScreenDisc = { x: 0, y: 0, r: 0 };

  constructor() {
    for (let k = 0; k <= STRETCHES; k++) {
      const labels = BODY_IDS.map((): LabelBox => ({ x: 0, y: 0, width: 0, height: 0, depth: 0, priority: 0, shown: false, faded: false }));
      this.moments.push({ labels, ranked: [...labels], discs: [{ x: 0, y: 0, r: 0, priority: 0 }, { x: 0, y: 0, r: 0, priority: 0 }] });
    }
    for (let k = 0; k < STRETCHES; k++) {
      this.stretches.push({
        obstacles: BODY_IDS.map(() => ({ ...NOTHING })),
        covering: BODY_IDS.map(() => ({ ...NOTHING })),
        discs: [{ x: 0, y: 0, r: 0 }],
      });
    }
  }

  /**
   * The playback to come from `scene`, stretch by stretch, at `yearsPerSecond`: the rate playback runs at now
   * (`PlaybackStep.rate`), which goes by how wide the camera shows the orbits. The result is this object's own,
   * overwritten by the next call.
   */
  fill(scene: AheadScene, yearsPerSecond: number): readonly VelocityLabelAhead[] {
    // With the Sun at rest playback never starts over, so its phase just runs on at its rate.
    const yearsPerStep = yearsPerSecond * LOOK_AHEAD_STEP_SECONDS;
    for (let k = 0; k <= STRETCHES; k++) this.place(this.moments[k], scene, scene.phase + k * yearsPerStep);
    for (let k = 0; k < STRETCHES; k++) {
      const from = this.moments[k];
      const to = this.moments[k + 1];
      // With the moment after, or the one before at the end, three in a row: how much each path curves.
      const last = k + 2 >= this.moments.length;
      const m0 = last ? this.moments[k - 1] : from;
      const m1 = last ? from : to;
      const m2 = last ? to : this.moments[k + 2];
      const stretch = this.stretches[k];
      for (let b = 0; b < BODY_IDS.length; b++) {
        const p = from.labels[b];
        const q = to.labels[b];
        const obstacle = stretch.obstacles[b];
        const covering = stretch.covering[b];
        const grow = m0.labels[b].shown && m1.labels[b].shown && m2.labels[b].shown ? bow(m0.labels[b], m1.labels[b], m2.labels[b]) : 0;
        Object.assign(obstacle, NOTHING);
        if (p.shown) include(obstacle, p, VELOCITY_CLEARANCE_PX + grow);
        if (q.shown) include(obstacle, q, VELOCITY_CLEARANCE_PX + grow);
        Object.assign(covering, NOTHING);
        if ((p.shown && !p.faded) || (q.shown && !q.faded)) {
          if (p.shown) include(covering, p, grow);
          if (q.shown) include(covering, q, grow);
        }
      }
      const disc = stretch.discs[0];
      sweep(disc, from.discs[1], to.discs[1]);
      if (m0.discs[1].r > 0 && m1.discs[1].r > 0 && m2.discs[1].r > 0) disc.r += bow(m0.discs[1], m1.discs[1], m2.discs[1]);
    }
    return this.stretches;
  }

  /** Places and fades the body labels, and places Earth's sphere, as they'll be with playback at `years`. */
  private place(moment: Moment, scene: AheadScene, years: number) {
    const { view, orbits, sunX, projector } = scene;
    const [ex, ey, ez] = bodyOffset(orbits, "earth", years, this.offset);
    const earthX = sunX + ex;
    for (let b = 0; b < BODY_IDS.length; b++) {
      const id = BODY_IDS[b];
      const box = moment.labels[b];
      const label = scene.labelOf(id);
      box.shown = false;
      box.faded = false;
      if (!label) continue;
      box.width = label.width;
      box.height = label.height;
      box.priority = label.priority ?? 0;
      if (id === "sun") {
        box.x = label.x;
        box.y = label.y;
        box.depth = label.depth;
        box.shown = label.shown;
        continue;
      }
      // As frame() places them: above the body, a lift in world units, or in True Sizes a gap on screen.
      let x = earthX;
      let y = ey;
      let z = ez;
      let lift = EARTH_LABEL_LIFT;
      let radius = EARTH_TRUE_RADIUS;
      if (id !== "earth") {
        const planet = PLANETS[b - 2];
        if (!isPlanetVisible(view, planet)) continue;
        const offset = bodyOffset(orbits, planet, years, this.planetOffset);
        x = sunX + offset[0];
        y = offset[1];
        z = offset[2];
        lift = planet.sphereRadius + PLANET_LABEL_GAP;
        radius = trueRadius(planet);
      }
      if (view.trueSize) {
        projector.point(x, y, z, this.point);
        projector.disc(x, y, z, radius, this.body);
        box.x = this.point.x;
        box.y = labelCentreY(this.point.y, this.body.r, box, 1, scene.area, scene.panels);
      } else {
        projector.point(x, y + lift, z, this.point);
        box.x = this.point.x;
        box.y = this.point.y;
      }
      box.depth = this.point.z;
      box.shown = this.point.z <= 1;
    }
    const [sun, earth] = moment.discs;
    sun.x = scene.sunDisc.x;
    sun.y = scene.sunDisc.y;
    sun.r = scene.sunDisc.r;
    sun.priority = scene.sunDisc.priority;
    if (view.trueSize) {
      projector.disc(earthX, ey, ez, EARTH_TRUE_RADIUS, earth);
      if (earth.r > 0) earth.r = Math.max(earth.r, TRUE_SIZE_FADE_RADIUS_PX);
    } else {
      projector.disc(earthX, ey, ez, EARTH_SPHERE_RADIUS, earth);
    }
    earth.priority = scene.earthPriority;
    fadeOverlappingLabels(moment.ranked, undefined, moment.discs);
  }
}

/**
 * About how far, in pixels, a path through three places in a row, evenly spaced in time, bows out from the
 * straight line between two neighbours: for an arc, an eighth of how far the middle one is from halfway
 * between the other two, and half as much again to be safe.
 */
function bow(a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }): number {
  return (1.5 * Math.hypot(a.x - 2 * b.x + c.x, a.y - 2 * b.y + c.y)) / 8;
}

/** Widens `rect` to hold `label`'s box, grown by `by` on every side. */
function include(rect: ScreenRect, label: LabelBox, by: number) {
  rect.left = Math.min(rect.left, label.x - label.width / 2 - by);
  rect.top = Math.min(rect.top, label.y - label.height / 2 - by);
  rect.right = Math.max(rect.right, label.x + label.width / 2 + by);
  rect.bottom = Math.max(rect.bottom, label.y + label.height / 2 + by);
}

/** Writes to `out` the disc round both `a` and `b`, or round the one that's on screen. */
function sweep(out: ScreenDisc, a: ScreenDisc, b: ScreenDisc) {
  if (!(a.r > 0) || !(b.r > 0)) {
    const one = a.r > 0 ? a : b;
    out.x = one.x;
    out.y = one.y;
    out.r = Math.max(one.r, 0);
    return;
  }
  out.x = (a.x + b.x) / 2;
  out.y = (a.y + b.y) / 2;
  out.r = Math.max(a.r, b.r) + Math.hypot(a.x - b.x, a.y - b.y) / 2;
}
