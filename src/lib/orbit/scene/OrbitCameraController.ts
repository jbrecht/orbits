import * as THREE from "three";
import { bodyPoints, fitBounds, sceneBounds, type Bounds, type FitOptions, type FitPoint, type Vec3 } from "../cameraFit";
import { cameraKey, keyBelongsToTarget, type CameraKey } from "../keyboard";
import type { ScreenRect } from "../labelLayout";
import { orbitalPlane, type Sky } from "../sky";
import type { SkyFrameId, ViewState } from "../view";
import { viewBand, type ViewBand, type ViewInsets } from "../viewBand";

export interface CameraAngles {
  theta: number;
  phi: number;
}

/** The view a fit fills, in CSS pixels: its size, the insets the control bar and the panels at the top leave, those panels, and a label's size. */
export interface FitWindow {
  width: number;
  height: number;
  insets: ViewInsets;
  panels: readonly ScreenRect[];
  labelSize?: { width: number; height: number };
}

/**
 * Where the Angled view looks from, per sky frame, with the arrow
 * pointing right. The orbits' plane leans a different way in each frame:
 * Nearby Stars looks from behind the Sun, Galactic from ahead of it, so each
 * sees its plane open (about 36° and 31°) rather than edge-on. At Nearby
 * Stars, Earth's path seems to loop back on itself from here on most dates,
 * where it only slows: no angle that sees the plane more than about 21° open
 * is free of that, and from further behind the loop grows (#57).
 */
export const DEFAULT_ANGLES: Record<SkyFrameId, CameraAngles> = {
  lsr: { theta: -0.2, phi: 1.18 },
  galactic: { theta: 0.52, phi: 1.18 },
};

/** Where the camera is: its target, its distance from it, its angles round it, and the view offset's shift in CSS pixels (see `setViewBand`). */
export interface Placement {
  target: Vec3;
  radius: number;
  theta: number;
  phi: number;
  shift: number;
}

/** A placement with the zoom limit and far plane the last fit set: everything to put back after the camera has been elsewhere. */
export interface CameraState {
  placement: Placement;
  maxRadius: number;
  far: number;
}

/** How long `follow` takes to close most of a jump: the gap falls to 1/e in this many seconds. */
export const FOLLOW_SECONDS = 0.35;

/** The views the View buttons and keys 1–4 go to. */
export type CameraView = "angled" | "alongPath" | "side" | "faceOn";

/**
 * Where each view looks from. Angled is the frame's default angle. Along Path
 * sits behind the start of the Sun's path looking toward the apex, and Side on
 * +z with the arrow pointing right; both are level, so galactic north is up.
 * Face-on sits on the ecliptic's north pole, so the planets go round the Sun
 * counter-clockwise; it isn't level, but north stays as near up as it can.
 */
export function viewAngles(view: CameraView, frame: SkyFrameId): CameraAngles {
  switch (view) {
    case "angled":
      return DEFAULT_ANGLES[frame];
    case "alongPath":
      return { theta: -Math.PI / 2, phi: Math.PI / 2 };
    case "side":
      return { theta: 0, phi: Math.PI / 2 };
    case "faceOn": {
      const [x, y, z] = orbitalPlane(frame).normal;
      return { theta: Math.atan2(x, z), phi: Math.acos(y) };
    }
  }
}

/**
 * The box a fit looking from `cameraView` frames (null: from wherever the
 * camera is). Along Path leaves out the axis behind the path's start, which it
 * sees end-on, and keeps its line of sight on the axis, so the camera sits on
 * the axis line rather than beside it, where the line would streak across the view.
 */
export function viewBounds(view: ViewState, cameraView: CameraView | null, sky: Sky = view.skyFrame): Bounds {
  if (cameraView !== "alongPath") return sceneBounds(view, true, sky);
  return { ...sceneBounds(view, false, sky), lookThrough: [0, 0, 0] };
}

/** The share of the visible area a fitted scene fills. */
export const FIT_FILL = 0.92;
/** The farthest the wheel, a pinch or the keys zoom out, unless a fit needed more. */
export const MAX_ZOOM_OUT = 18000;
/** How fast held keys move the camera: radians, CSS pixels (as a drag) and e-folds of distance per second. */
const KEY_ORBIT_RATE = 1.1;
const KEY_PAN_RATE = 420;
const KEY_ZOOM_RATE = 1.3;
/** How far, in CSS pixels, a press must move before it turns the camera, so a click's wobble doesn't leave the view. */
const DRAG_THRESHOLD_PX = 3;

/**
 * Orbits the camera around a target: left-drag or one finger rotates, the
 * wheel or a pinch zooms, right-drag, shift-drag or two fingers pan. Held
 * arrow keys orbit (with Shift, pan) and + and − zoom, applied in `tick`.
 */
export class OrbitCameraController {
  readonly target = new THREE.Vector3();
  private radius = 260;
  private theta = DEFAULT_ANGLES.lsr.theta;
  private phi = DEFAULT_ANGLES.lsr.phi;
  /** Raised by a fit that needs to be further back than `MAX_ZOOM_OUT`, so zooming can't undo it. */
  private maxRadius = MAX_ZOOM_OUT;
  /** The far plane the camera came with, kept unless a fit needs more. */
  private readonly baseFar: number;

  private isDragging = false;
  private isPanning = false;
  /** Whether the current press has passed `DRAG_THRESHOLD_PX`. */
  private dragMoved = false;
  private prevPointer = { x: 0, y: 0 };
  private initialPinchDist: number | null = null;
  private initialRadius = this.radius;
  /** Camera keys held down, by `KeyboardEvent.code` so a key's release matches its press. */
  private readonly heldKeys = new Map<string, CameraKey>();
  /** Whether the user has turned the camera since a fit last set its angle. */
  private orbitedSinceFit = false;
  /** While false the mouse, wheel, touch and keys leave the camera alone: the intro moves it. */
  private inputEnabled = true;
  /** The view offset's shift, and the view it was set for, in CSS pixels. */
  private shift = 0;
  private viewWidth = 1;
  private viewHeight = 1;
  /** What's left of a jump `follow` is gliding out: the camera's placement less its goal's. */
  private followGap: Placement | null = null;
  /** With reduced motion a jump isn't glided out: the camera goes straight to the goal. */
  private readonly reducedMotion = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;

  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();

  /** `onOrbit` is called the first time the user turns the camera after a fit sets its angle. */
  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly element: HTMLElement,
    private readonly onOrbit?: () => void,
  ) {
    this.baseFar = camera.far;
    element.addEventListener("mousedown", this.onMouseDown);
    window.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("mouseup", this.onMouseUp);
    element.addEventListener("contextmenu", this.onContextMenu);
    element.addEventListener("wheel", this.onWheel, { passive: false });
    element.addEventListener("touchstart", this.onTouchStart, { passive: true });
    element.addEventListener("touchmove", this.onTouchMove, { passive: true });
    element.addEventListener("touchend", this.onTouchEnd);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    this.update();
  }

  dispose() {
    this.element.removeEventListener("mousedown", this.onMouseDown);
    window.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("mouseup", this.onMouseUp);
    this.element.removeEventListener("contextmenu", this.onContextMenu);
    this.element.removeEventListener("wheel", this.onWheel);
    this.element.removeEventListener("touchstart", this.onTouchStart);
    this.element.removeEventListener("touchmove", this.onTouchMove);
    this.element.removeEventListener("touchend", this.onTouchEnd);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
  }

  /** Turns the user's control of the camera on or off; off, keys held down are let go. */
  setInputEnabled(enabled: boolean) {
    this.inputEnabled = enabled;
    if (!enabled) {
      this.heldKeys.clear();
      this.isDragging = false;
      this.initialPinchDist = null;
    }
  }

  /** Where the camera is now. */
  placement(): Placement {
    return { target: this.target.toArray() as Vec3, radius: this.radius, theta: this.theta, phi: this.phi, shift: this.shift };
  }

  /** Where the camera is, with the zoom limit and far plane its last fit set. */
  saveState(): CameraState {
    return { placement: this.placement(), maxRadius: this.maxRadius, far: this.camera.far };
  }

  /** Puts the camera back as `saveState` found it. */
  restoreState(state: CameraState) {
    this.maxRadius = state.maxRadius;
    if (this.camera.far !== state.far) {
      this.camera.far = state.far;
      this.camera.updateProjectionMatrix();
    }
    this.followGap = null;
    this.place(state.placement);
  }

  /** Puts the camera at `p`. */
  place(p: Placement) {
    this.target.set(...p.target);
    this.radius = p.radius;
    this.theta = p.theta;
    this.phi = p.phi;
    this.setShift(p.shift);
    this.update();
  }

  /**
   * Puts the camera at `goal`, plus what's left of any jump it's gliding out.
   * A goal that moves smoothly from frame to frame, as a fit does while the
   * scene grows, is tracked exactly, so what it frames stays framed. Given
   * `from`, where the camera was before the goal leapt (a fit that framed
   * something new), the camera starts there and closes on the goal over about
   * `FOLLOW_SECONDS`, unless the user prefers reduced motion.
   */
  follow(goal: Placement, dt: number, from?: Placement) {
    if (from) this.followGap = this.reducedMotion?.matches ? null : gapBetween(from, goal);
    else if (this.followGap) this.followGap = scaleGap(this.followGap, Math.exp(-dt / FOLLOW_SECONDS));
    this.place(this.followGap ? addGap(goal, this.followGap) : goal);
  }

  /** Forgets any jump `follow` was gliding out. */
  stopFollowing() {
    this.followGap = null;
  }

  /** Moves the camera for the keys held down over the last `dt` seconds. */
  tick(dt: number) {
    if (this.heldKeys.size === 0 || dt === 0) return;
    let orbitX = 0, orbitY = 0, panX = 0, panY = 0, zoom = 0;
    for (const k of this.heldKeys.values()) {
      orbitX += k.orbit[0];
      orbitY += k.orbit[1];
      panX += k.pan[0];
      panY += k.pan[1];
      zoom += k.zoom;
    }
    // The same directions as dragging that way.
    this.orbitBy(-orbitX * KEY_ORBIT_RATE * dt, -orbitY * KEY_ORBIT_RATE * dt);
    if (panX || panY) this.pan(panX * KEY_PAN_RATE * dt, panY * KEY_PAN_RATE * dt);
    this.radius *= Math.exp(zoom * KEY_ZOOM_RATE * dt);
    this.update();
  }

  /**
   * Frames `bounds` (see `fitBounds`), looking from `angles`, or from where it
   * is without them. Returns the camera's distance from its new target.
   */
  fitTo(bounds: Bounds, view: Pick<FitOptions, "fovDeg" | "aspect" | "visibleFraction">, angles?: CameraAngles): number {
    if (angles) {
      this.theta = angles.theta;
      this.phi = angles.phi;
      this.orbitedSinceFit = false;
    }
    const fit = fitBounds(bounds, { ...view, theta: this.theta, phi: this.phi, fill: FIT_FILL });
    this.target.set(...fit.target);
    this.radius = fit.distance;
    this.maxRadius = Math.max(MAX_ZOOM_OUT, fit.distance);
    // Far enough to keep the box's farthest corner from the target in front of the far plane, even fully zoomed out.
    let reach = 0;
    for (let corner = 0; corner < 8; corner++) {
      const p = [0, 1, 2].map((i) => ((corner >> i) & 1 ? bounds.max[i] : bounds.min[i]));
      reach = Math.max(reach, Math.hypot(p[0] - fit.target[0], p[1] - fit.target[1], p[2] - fit.target[2]));
    }
    const far = Math.max(this.baseFar, (this.maxRadius + reach) * 1.05);
    if (far !== this.camera.far) {
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
    }
    this.update();
    return this.radius;
  }

  /**
   * Frames `bounds` in `area`: in the whole height above the control bar,
   * unless that puts one of its points, or a label `labelSize` across on a
   * label's anchor, under a panel at the top (see `covers`), and then in the
   * band below the panels. Shifts the view to centre the band it fills, looking
   * from `angles`, or from where the camera is without them. Returns the
   * camera's distance from its new target and whether it fit below the panels.
   */
  fitInWindow(bounds: Bounds, area: FitWindow, angles?: CameraAngles): { distance: number; belowPanels: boolean } {
    const { width, height, insets } = area;
    const fit = (belowPanels: boolean) => {
      const band = viewBand(height, insets, belowPanels);
      this.setViewBand(width, height, band);
      return this.fitTo(bounds, { fovDeg: this.camera.fov, aspect: width / height, visibleFraction: band.visibleFraction }, angles);
    };
    const distance = fit(false);
    if (insets.top > 0 && this.covers(bounds.points!, area.panels, width, height, area.labelSize)) return { distance: fit(true), belowPanels: true };
    return { distance, belowPanels: false };
  }

  /** Shifts the rendered window so `band`'s middle is where the camera looks, in a `width` × `height` view. */
  setViewBand(width: number, height: number, band: ViewBand) {
    this.viewWidth = width;
    this.viewHeight = height;
    this.setShift(band.shift);
  }

  private setShift(shift: number) {
    this.shift = shift;
    if (shift !== 0) {
      this.camera.setViewOffset(this.viewWidth, this.viewHeight, 0, shift, this.viewWidth, this.viewHeight);
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.updateProjectionMatrix();
  }

  /**
   * Whether every one of `points`, with a sphere of its pad around it, is in
   * front of the camera and inside the band of the view `visibleFraction` high
   * that starts `topFraction` down: the part the panels at the top and the
   * control bar don't cover.
   */
  shows(points: readonly FitPoint[], visibleFraction: number, topFraction = 0): boolean {
    this.camera.updateMatrixWorld();
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const back = new THREE.Vector3();
    this.camera.matrixWorld.extractBasis(right, up, back);
    const top = 1 - 2 * topFraction;
    const bottom = top - 2 * visibleFraction;
    const ndc = new THREE.Vector3();
    const inside = (p: Vec3, axis: THREE.Vector3, d: number) => {
      ndc.set(...p).addScaledVector(axis, d).project(this.camera);
      return Math.abs(ndc.x) <= 1 && ndc.y <= top && ndc.y >= bottom && Math.abs(ndc.z) <= 1;
    };
    // A sphere's edges on screen, near enough: its pad either way across and up the view, and its near side.
    return points.every(
      ({ p, pad }) => inside(p, right, pad) && inside(p, right, -pad) && inside(p, up, pad) && inside(p, up, -pad) && inside(p, back, pad),
    );
  }

  /**
   * Whether any of `points` lands on screen inside any of `rects`, in CSS
   * pixels from the top-left corner of a `width` × `height` view: a point with
   * the circle its pad's sphere makes on screen, and a label's anchor with a
   * label `labelSize` across centred on it. A label's pad is left out: only the
   * Moon's has one, and growing its box by it, all round Earth, would push fits
   * below the panels that the Moon's label never comes near. A velocity
   * arrow's label is placed off the panels anyway, so its box only errs toward
   * keeping clear.
   */
  covers(
    points: readonly FitPoint[],
    rects: readonly ScreenRect[],
    width: number,
    height: number,
    labelSize: { width: number; height: number } = { width: 0, height: 0 },
  ): boolean {
    if (rects.length === 0) return false;
    this.camera.updateMatrixWorld();
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const back = new THREE.Vector3();
    this.camera.matrixWorld.extractBasis(right, up, back);
    const ndc = new THREE.Vector3();
    const toPx = (p: Vec3, axis: THREE.Vector3, d: number) => {
      ndc.set(...p).addScaledVector(axis, d).project(this.camera);
      return { x: ((ndc.x + 1) / 2) * width, y: ((1 - ndc.y) / 2) * height, inFront: Math.abs(ndc.z) <= 1 };
    };
    return points.some(({ p, pad, on }) => {
      const c = toPx(p, right, 0);
      if (!c.inFront) return false;
      // A sphere's radius on screen, near enough: how far its pad either way across and up the view lands.
      const radius = Math.max(0, ...[toPx(p, right, pad), toPx(p, right, -pad), toPx(p, up, pad), toPx(p, up, -pad)].map((e) => Math.hypot(e.x - c.x, e.y - c.y)));
      if (on === "label") {
        const [w, h] = [labelSize.width / 2, labelSize.height / 2];
        return rects.some((r) => c.x - w < r.right && c.x + w > r.left && c.y - h < r.bottom && c.y + h > r.top);
      }
      return rects.some((r) => {
        const dx = Math.max(r.left - c.x, 0, c.x - r.right);
        const dy = Math.max(r.top - c.y, 0, c.y - r.bottom);
        return (dx === 0 && dy === 0) || Math.hypot(dx, dy) < radius;
      });
    });
  }

  /**
   * Whether showing bodies, going from `before` to `after`, takes one off
   * screen: the Sun and every path for `before` are in view, and not all of
   * them for `after`. The axis, labels, the ecliptic's disc and the velocity arrows don't count:
   * zooming in pushes them out of view first, which would leave new bodies off screen.
   */
  pushedOffScreen(before: ViewState, after: ViewState, visibleFraction: number, topFraction = 0): boolean {
    const shows = (view: ViewState) => this.shows(bodyPoints(view), visibleFraction, topFraction);
    return shows(before) && !shows(after);
  }

  private update() {
    this.phi = Math.max(0.12, Math.min(Math.PI - 0.12, this.phi));
    this.radius = Math.max(6, Math.min(this.maxRadius, this.radius));
    const sinPhi = Math.sin(this.phi);
    this.camera.position.set(
      this.target.x + this.radius * sinPhi * Math.sin(this.theta),
      this.target.y + this.radius * Math.cos(this.phi),
      this.target.z + this.radius * sinPhi * Math.cos(this.theta),
    );
    this.camera.lookAt(this.target);
  }

  private onMouseDown = (e: MouseEvent) => {
    if (!this.inputEnabled) return;
    this.isDragging = true;
    this.isPanning = e.button === 2 || e.shiftKey;
    this.dragMoved = false;
    this.prevPointer = { x: e.clientX, y: e.clientY };
  };

  private onMouseMove = (e: MouseEvent) => {
    if (!this.isDragging) return;
    if (!this.isPanning && !this.pastThreshold(e.clientX, e.clientY)) return;
    const dx = e.clientX - this.prevPointer.x;
    const dy = e.clientY - this.prevPointer.y;
    this.prevPointer = { x: e.clientX, y: e.clientY };

    if (this.isPanning) {
      this.pan(dx, dy);
    } else {
      this.orbitBy(-dx * 0.0065, -dy * 0.0065);
    }
    this.update();
  };

  /** Whether the press has moved far enough from where it started (still `prevPointer` until then) to turn the camera. */
  private pastThreshold(x: number, y: number): boolean {
    if (!this.dragMoved) this.dragMoved = Math.hypot(x - this.prevPointer.x, y - this.prevPointer.y) >= DRAG_THRESHOLD_PX;
    return this.dragMoved;
  }

  private orbitBy(dTheta: number, dPhi: number) {
    if (dTheta === 0 && dPhi === 0) return;
    this.theta += dTheta;
    this.phi += dPhi;
    if (!this.orbitedSinceFit) {
      this.orbitedSinceFit = true;
      this.onOrbit?.();
    }
  }

  /** Moves the target with the pointer, by `dx`, `dy` CSS pixels. */
  private pan(dx: number, dy: number) {
    const panSpeed = this.radius * 0.0012;
    this.camera.getWorldDirection(this.forward);
    this.right.crossVectors(this.forward, this.camera.up).normalize();
    this.up.crossVectors(this.right, this.forward).normalize();
    this.target.addScaledVector(this.right, -dx * panSpeed);
    this.target.addScaledVector(this.up, dy * panSpeed);
  }

  private onMouseUp = () => {
    this.isDragging = false;
    this.isPanning = false;
  };

  private onContextMenu = (e: Event) => e.preventDefault();

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (!this.inputEnabled) return;
    this.radius *= e.deltaY > 0 ? 1.09 : 0.91;
    this.update();
  };

  private onKeyDown = (e: KeyboardEvent) => {
    // On macOS no keyup arrives for a key released while Cmd is down, so it would stay held.
    if (e.metaKey) this.heldKeys.clear();
    if (!this.inputEnabled) return;
    const key = cameraKey(e);
    if (!key || keyBelongsToTarget(e.key, e.target)) return;
    e.preventDefault();
    this.heldKeys.set(e.code, key);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (e.key === "Meta") this.heldKeys.clear();
    else this.heldKeys.delete(e.code);
  };

  /** Key releases aren't seen while the window is in the background. */
  private onBlur = () => this.heldKeys.clear();

  private onTouchStart = (e: TouchEvent) => {
    if (!this.inputEnabled) return;
    if (e.touches.length === 1) {
      this.isDragging = true;
      this.dragMoved = false;
      this.prevPointer = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    } else if (e.touches.length === 2) {
      this.isDragging = false;
      this.initialPinchDist = touchDistance(e.touches);
      this.initialRadius = this.radius;
      this.prevPointer = touchMidpoint(e.touches);
    }
  };

  private onTouchMove = (e: TouchEvent) => {
    if (e.touches.length === 1 && this.isDragging) {
      if (!this.pastThreshold(e.touches[0].clientX, e.touches[0].clientY)) return;
      const dx = e.touches[0].clientX - this.prevPointer.x;
      const dy = e.touches[0].clientY - this.prevPointer.y;
      this.prevPointer = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      this.orbitBy(-dx * 0.0075, -dy * 0.0075);
      this.update();
    } else if (e.touches.length === 2 && this.initialPinchDist) {
      this.radius = this.initialRadius * (this.initialPinchDist / touchDistance(e.touches));
      const mid = touchMidpoint(e.touches);
      this.pan(mid.x - this.prevPointer.x, mid.y - this.prevPointer.y);
      this.prevPointer = mid;
      this.update();
    }
  };

  private onTouchEnd = () => {
    this.isDragging = false;
    this.initialPinchDist = null;
  };
}

/** The placement a share `k` of the way from `a` to `b`: the radius evenly in its logarithm, the angles the short way round. */
export function lerpPlacement(a: Placement, b: Placement, k: number): Placement {
  return addGap(a, scaleGap(gapBetween(b, a), k));
}

/** `a` less `b`: the radius as a log ratio, so a gap scales evenly however far out, and theta the short way round. */
function gapBetween(a: Placement, b: Placement): Placement {
  const turn = 2 * Math.PI;
  const dTheta = a.theta - b.theta;
  return {
    target: [a.target[0] - b.target[0], a.target[1] - b.target[1], a.target[2] - b.target[2]],
    radius: Math.log(a.radius / b.radius),
    theta: dTheta - turn * Math.round(dTheta / turn),
    phi: a.phi - b.phi,
    shift: a.shift - b.shift,
  };
}

function scaleGap(g: Placement, k: number): Placement {
  return { target: [g.target[0] * k, g.target[1] * k, g.target[2] * k], radius: g.radius * k, theta: g.theta * k, phi: g.phi * k, shift: g.shift * k };
}

function addGap(p: Placement, g: Placement): Placement {
  return {
    target: [p.target[0] + g.target[0], p.target[1] + g.target[1], p.target[2] + g.target[2]],
    radius: p.radius * Math.exp(g.radius),
    theta: p.theta + g.theta,
    phi: p.phi + g.phi,
    shift: p.shift + g.shift,
  };
}

function touchDistance(touches: TouchList): number {
  return Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
}

function touchMidpoint(touches: TouchList): { x: number; y: number } {
  return {
    x: (touches[0].clientX + touches[1].clientX) / 2,
    y: (touches[0].clientY + touches[1].clientY) / 2,
  };
}
