import * as THREE from "three";
import {
  ARROWHEAD_RADIUS,
  arrowHeadScale,
  EARTH_GLOW_RADIUS,
  EARTH_SPHERE_RADIUS,
  EARTH_LABEL_LIFT,
  EARTH_RING_HALF_WIDTH,
  JUPITER_BAND_OUTER,
  MOON_LABEL_LIFT,
  MOON_SPHERE_RADIUS,
  PLANET_LABEL_GAP,
  PLANETS,
  SATURN_RINGS_OUTER,
  SUN_GLOW_RADIUS,
  SUN_SPHERE_RADIUS,
  SUN_LABEL_DROP,
  type BodyId,
  type PlanetConfig,
} from "../bodies";
import { MOON_PERIOD_YR, RADIUS_UNITS } from "../constants";
import type { Vec3 } from "../cameraFit";
import { startLongitudes, type StartLongitudes } from "../ephemeris";
import {
  LOOK_AHEAD_SAMPLES,
  LOOK_AHEAD_SECONDS,
  apexLabelCentre,
  easeLabel,
  fadeFromPlaced,
  placeSunAndEarthLabels,
  sunSpotSide,
  type LabelBox,
  type LabelEase,
  type PlacedLabel,
  type RankedDisc,
  type ScreenDisc,
  type ScreenRect,
  type ScreenSegment,
  type SunEarthAhead,
  type SunEarthLabelState,
} from "../labelLayout";
import { topPanels, viewBand, viewInsets, type ViewBand, type ViewInsets } from "../viewBand";
import {
  advancePlayback,
  axisExtension,
  bodyOffset,
  carryPhase,
  eclipticDiscRadius,
  helixFrame,
  playbackAhead,
  playbackRate,
  restAxisReach,
  sunX,
} from "../physics";
import {
  formatDrawnDate,
  helixInputsChanged,
  isPlanetVisible,
  labelsVisible,
  sunAtRest,
  type ViewState,
} from "../view";
import { decodeStars, orbitalPlane, type OrbitalPlane } from "../sky";
import { velocityArrows, type VelocityArrow, type VelocityId } from "../velocities";
import {
  VELOCITY_CLEARANCE_PX,
  grownBox,
  newHold,
  placeVelocityLabels,
  velocityArrowOnScreen,
  type VelocityArrowOnScreen,
  type VelocityLabelHold,
} from "../velocityLabels";
import { MAX_ZOOM_OUT, OrbitCameraController, viewAngles, viewBounds, type CameraView } from "./OrbitCameraController";
import { SkyField } from "./SkyField";
import {
  ParametricCurve,
  disposeTree,
  makeArrowHead,
  makeCurveLine,
  makeEclipticDisc,
  makeLine,
  makeSunMask,
  makeTether,
  setLineResolution,
  setTether,
} from "./geometry";

const BACKGROUND = 0x050811;
const FOG_DENSITY = 0.000045;

/**
 * The prototype was written against Three.js r128, before physically based
 * lighting and sRGB colour management became the defaults. These settings
 * keep its colours: r128 multiplied light intensities by π. One difference
 * remains: r128's Sun light faded linearly to zero at 300 units, while the
 * current falloff stays near full strength for longer, so bodies far from
 * the Sun are lit somewhat more brightly than in the prototype.
 */
THREE.ColorManagement.enabled = false;
const LEGACY_LIGHT_SCALE = Math.PI;

type LabelElements = Partial<Record<BodyId, HTMLElement | null>>;

/** Page elements outside the canvas that the scene reads or writes, and what it tells the page. */
export interface SceneOverlays {
  /** The control bar: fits fill the space above it, and the scene is centred there. */
  bottomBar?: HTMLElement | null;
  /** Shows the date drawn, rewritten as it changes. */
  drawnDate?: HTMLElement | null;
  /** Says where among the stars the arrow points; placed just past its tip. */
  apexLabel?: HTMLElement | null;
  /** Name each velocity arrow drawn with the Sun at rest, and its speed; placed like the apex label. */
  velocityLabels?: Partial<Record<VelocityId, HTMLElement | null>>;
  /**
   * Panels over the view that the arrows' labels keep clear of. A fit that
   * would put something under the ones at the top fills only the band below them.
   */
  obstacles?: readonly (HTMLElement | null)[];
  /** Called when the user turns the camera away from the view a fit last set. */
  onOrbit?: () => void;
}

interface LabelSlot extends LabelBox {
  el: HTMLElement;
}

/** Opacity of a label that overlaps one that wins (see `fadeOverlappingLabels`). */
const FADED_LABEL_OPACITY = 0.2;
/** The apex label is hidden within this angle (as a cosine, about 20°) of looking along the arrow. */
const APEX_LABEL_HIDE_COS = Math.cos((20 * Math.PI) / 180);
/** A body label's size in CSS pixels before the labels are measured. */
const TYPICAL_LABEL_SIZE = { width: 80, height: 24 };
/**
 * How far the arrows' labels keep from the edges of the view, the control bar and the other panels, and Earth's, when it
 * steps off the Sun, from the edges and the bar; and how far below the panels at the top a fit keeps what it frames.
 */
const APEX_LABEL_MARGIN_PX = 12;
/** How far the Sun's and Earth's labels keep from the Sun's and Earth's discs and each other. */
const BODY_LABEL_GAP_PX = 3;
/**
 * Which label wins an overlap: Earth's, which the page is read from, then the
 * Sun's, which every path circles, then the other bodies', then the arrows'.
 */
const EARTH_LABEL_PRIORITY = 2;
const SUN_LABEL_PRIORITY = 1;
const ARROW_LABEL_PRIORITY = -1;
/** The time constant with which the Sun's and Earth's labels slide to a new place relative to their body (see `easeLabel`). */
const LABEL_EASE_SECONDS = 0.05;
/** How long the Sun's label takes to fade in where it lands when it steps out from under Earth or back, as long as the labels' opacity transition. */
const SUN_LABEL_FADE_MS = 150;
/** Points on Earth's orbit projected to find its outline on screen. */
const RING_SAMPLES = 32;
/** With the Sun at rest the axis is dimmed, so it isn't read as a fifth, longer velocity arrow. */
const AXIS_OPACITY = 0.75;
const RESTING_AXIS_OPACITY = 0.35;
const VELOCITY_SHAFT_PX = 2;

/** An arrow as it lands on screen, in CSS pixels, for placing a label at its tip. */
interface ArrowOnScreen {
  tip: { x: number; y: number };
  /** A point four head lengths back from the tip. */
  back: { x: number; y: number };
  depth: number;
  /** Its tip or back is behind the camera, or the camera looks within `APEX_LABEL_HIDE_COS` of along it. */
  hidden: boolean;
  /** About how far the head reaches either side of the arrow. */
  clearPx: number;
  /** The head's outline: its tip and the rim of its base. */
  head: ScreenRect;
}

interface PlanetObjects {
  config: PlanetConfig;
  group: THREE.Group;
  tether: THREE.Line;
}

/**
 * Owns the renderer and everything drawn. Two update paths:
 * - `rebuildHelix()` recreates everything in `helixGroup` when the pitch, span,
 *   visibility, sky frame or epoch changes. Anything added there must be disposable.
 * - `frame()` runs every animation frame and only moves existing objects.
 *   It must not allocate geometry.
 */
export class OrbitScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  /** Drawn first, on its own, so the stars are always behind everything in `scene`. */
  private readonly skyScene = new THREE.Scene();
  private readonly fog = new THREE.FogExp2(BACKGROUND, FOG_DENSITY);
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitCameraController;
  private readonly resizeObserver: ResizeObserver;
  private readonly labelObserver: ResizeObserver;
  private readonly labelSlots: LabelSlot[] = [];
  private readonly labelSlotById: Partial<Record<BodyId, LabelSlot>> = {};
  private readonly apexSlot: LabelSlot | null = null;
  private readonly velocitySlots: Partial<Record<VelocityId, LabelSlot>> = {};
  /** The velocity arrows' labels, which are hidden rather than shown faded. */
  private readonly velocitySlotSet = new Set<LabelSlot>();
  /** The arrowhead while the Sun moves, where its centre is on the x axis, and its length before `capArrowHead` shrinks it. */
  private arrowHead: THREE.Mesh | null = null;
  private arrowCentreX = 0;
  private arrowFullSize = 0;
  /** Where the Sun's path starts and ends on the x axis, for the glow `capArrowHead` measures. */
  private sunPathStartX = 0;
  private sunPathEndX = 0;
  /** Where the arrowhead's point is on the x axis, and its length, as drawn this frame. */
  private arrowTipX = 0;
  private arrowSize = 0;
  /** The velocity arrows drawn, with the Sun at rest; otherwise none. */
  private velocities: VelocityArrow[] = [];
  /** Each velocity arrow's shaft and head, hidden while it's too short on screen to see which way it points. */
  private velocityParts: THREE.Object3D[][] = [];
  /** Each velocity arrow as it lands on screen this frame. */
  private velocitiesOnScreen: VelocityArrowOnScreen[] = [];
  /** The velocity arrows' indices, longest first: the order their labels are placed in. */
  private longestFirst: number[] = [];
  /** What each velocity arrow's label carries between frames: the spot it holds. */
  private velocityHolds: VelocityLabelHold[] = [];

  private readonly helixGroup = new THREE.Group();
  private readonly sunGroup = new THREE.Group();
  private readonly sunLight: THREE.PointLight;
  private readonly sunGlow = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.28 });
  private readonly earthGroup = new THREE.Group();
  private readonly moonGroup = new THREE.Group();
  private readonly moonTether: THREE.Line;
  private readonly earthTether: THREE.Line;
  private readonly movingPlaneRing: THREE.Mesh;
  private readonly planets: PlanetObjects[];
  private readonly sky = new SkyField();

  private view: ViewState;
  /** The ecliptic for the view's sky frame: every orbit lies in it. */
  private plane: OrbitalPlane;
  /** Each body's longitude at t = 0, the view's epoch. */
  private start: StartLongitudes;
  /** Earth years since the epoch: t = 0 is the moment the page loaded. */
  private phase = 0;
  private frameId = 0;
  private lastTime: number | null = null;
  private disposed = false;
  private width = 1;
  private height = 1;
  private drawnDateText = "";
  /** CSS pixels at the bottom of the view covered by the control bar, and at the top by the `obstacleRects` there (the panels and their margin). */
  private insets: ViewInsets = { top: 0, bottom: 0 };
  /** The `obstacleRects` at the top. */
  private topPanels: ScreenRect[] = [];
  /** Whether the last fit kept below the panels at the top: the view stays centred on the band it filled. */
  private belowPanels = false;
  /** The `obstacles` overlays' boxes in the view, grown by `APEX_LABEL_MARGIN_PX`. */
  private obstacleRects: ScreenRect[] = [];
  /** Where labels kept inside the view may go: the view less the control bar, inset by `APEX_LABEL_MARGIN_PX`. */
  private readonly labelArea: ScreenRect = { left: 0, top: 0, right: 0, bottom: 0 };
  /** The Sun's and Earth's glows on screen, which fade the body labels over them that rank below their own. */
  private readonly sunDisc: RankedDisc = { x: 0, y: 0, r: 0, priority: SUN_LABEL_PRIORITY };
  private readonly earthDisc: RankedDisc = { x: 0, y: 0, r: 0, priority: EARTH_LABEL_PRIORITY };
  private readonly fadingDiscs: readonly RankedDisc[] = [this.sunDisc, this.earthDisc];
  /** The box around the ring of Earth's orbit on screen. */
  private readonly ringRect: ScreenRect = { left: 0, top: 0, right: 0, bottom: 0 };
  private readonly sunEarthLabels: SunEarthLabelState = { cluster: false, spot: -1, spotAge: 0, sunSpot: -1 };
  /** Where the Sun's and Earth's discs will be on screen through the next moments of playback (see `placeSunAndEarthLabels`). */
  private readonly sunEarthAhead: SunEarthAhead[] = Array.from({ length: LOOK_AHEAD_SAMPLES }, () => ({
    seconds: 0,
    sun: { x: 0, y: 0, r: 0 },
    earth: { x: 0, y: 0, r: 0 },
  }));
  /** The Sun's and Earth's labels and where they were placed this frame, which they may still be sliding to; empty before they're placed. */
  private readonly placedLabels: PlacedLabel[] = [];
  /** The velocity arrows on screen, one per arrow in `velocities`, which the Sun's label keeps off when it steps aside. */
  private velocityShafts: ScreenSegment[] = [];
  /** The Sun's label changed sides of the Sun this frame, so it fades in there (see `applyLabels`). */
  private sunLabelMoved = false;
  /** The Sun and Earth have jumped on screen (a fit, or a new speed, sky or date), so the Sun's label starts from its own place again. */
  private sunLabelHome = true;
  private readonly sunLabelEase: LabelEase = { x: 0, y: 0, dx: 0, dy: 0, shown: false };
  private readonly earthLabelEase: LabelEase = { x: 0, y: 0, dx: 0, dy: 0, shown: false };
  /** Set when bodies or the camera jump, so the labels go straight to their new places. */
  private snapLabels = true;
  private readonly tempVec = new THREE.Vector3();
  private readonly tempVec2 = new THREE.Vector3();
  /** The canvas size in CSS pixels, which line-mode orbit paths need for their width. */
  private readonly lineResolution = new THREE.Vector2(1, 1);

  constructor(
    private readonly container: HTMLElement,
    private readonly labels: LabelElements,
    initialView: ViewState,
    private readonly overlays: SceneOverlays = {},
  ) {
    this.view = initialView;
    this.plane = orbitalPlane(initialView.skyFrame);
    this.start = startLongitudes(initialView.epoch);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      // For `makeSunMask`.
      stencil: true,
    });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(BACKGROUND, 1);
    this.renderer.autoClear = false;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 30000);
    this.controls = new OrbitCameraController(this.camera, this.renderer.domElement, overlays.onOrbit);
    this.scene.fog = this.fog;

    this.scene.add(new THREE.AmbientLight(0x334155, 1.4 * LEGACY_LIGHT_SCALE));
    this.sunLight = new THREE.PointLight(0xfff3c4, 2.8 * LEGACY_LIGHT_SCALE, 300, 0);
    this.scene.add(this.sunLight);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.7 * LEGACY_LIGHT_SCALE);
    rimLight.position.set(20, 40, -30);
    this.scene.add(rimLight);
    this.sky.setFrame(initialView.skyFrame);
    this.skyScene.add(this.sky.group);
    this.loadStars();

    this.scene.add(this.helixGroup);

    this.sunGroup.add(
      new THREE.Mesh(new THREE.SphereGeometry(SUN_SPHERE_RADIUS, 32, 32), new THREE.MeshBasicMaterial({ color: 0xfde047 })),
      new THREE.Mesh(new THREE.SphereGeometry(SUN_GLOW_RADIUS, 32, 32), this.sunGlow),
      makeSunMask(SUN_GLOW_RADIUS),
    );
    this.scene.add(this.sunGroup);

    this.earthGroup.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(EARTH_SPHERE_RADIUS, 32, 32),
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x0284c7,
          emissiveIntensity: 0.45,
          roughness: 0.35,
          metalness: 0.1,
        }),
      ),
      new THREE.Mesh(
        new THREE.SphereGeometry(EARTH_GLOW_RADIUS, 24, 24),
        new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.25 }),
      ),
    );
    this.scene.add(this.earthGroup);

    this.moonGroup.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(MOON_SPHERE_RADIUS, 20, 20),
        new THREE.MeshStandardMaterial({
          color: 0xe2e8f0,
          emissive: 0x64748b,
          emissiveIntensity: 0.45,
          roughness: 0.6,
          metalness: 0.05,
        }),
      ),
    );
    this.scene.add(this.moonGroup);
    this.moonTether = makeTether(new THREE.LineBasicMaterial({ color: 0xcbd5e1, transparent: true, opacity: 0.55 }));
    this.scene.add(this.moonTether);

    this.planets = PLANETS.map((config) => this.createPlanet(config));

    this.earthTether = makeTether(
      new THREE.LineDashedMaterial({ color: 0x94a3b8, dashSize: 0.35, gapSize: 0.25, transparent: true, opacity: 0.7 }),
    );
    this.scene.add(this.earthTether);

    // Earth's orbit around where the Sun is now, in the tilted orbital plane.
    this.movingPlaneRing = new THREE.Mesh(
      new THREE.RingGeometry(RADIUS_UNITS - EARTH_RING_HALF_WIDTH, RADIUS_UNITS + EARTH_RING_HALF_WIDTH, 64),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.35 }),
    );
    this.orientRing();
    this.scene.add(this.movingPlaneRing);

    // Label sizes change only with their text, so they're measured on change, not every frame.
    const slotByElement = new Map<Element, LabelSlot>();
    this.labelObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const slot = slotByElement.get(entry.target)!;
        slot.width = entry.borderBoxSize[0].inlineSize;
        slot.height = entry.borderBoxSize[0].blockSize;
      }
    });
    const addSlot = (el: HTMLElement, priority: number): LabelSlot => {
      const slot: LabelSlot = { el, x: 0, y: 0, width: 0, height: 0, depth: 0, priority, shown: false, faded: false };
      this.labelSlots.push(slot);
      slotByElement.set(el, slot);
      this.labelObserver.observe(el);
      return slot;
    };
    for (const [id, el] of Object.entries(labels) as [BodyId, HTMLElement | null][]) {
      const priority = id === "earth" ? EARTH_LABEL_PRIORITY : id === "sun" ? SUN_LABEL_PRIORITY : 0;
      if (el) this.labelSlotById[id] = addSlot(el, priority);
    }
    if (overlays.apexLabel) this.apexSlot = addSlot(overlays.apexLabel, ARROW_LABEL_PRIORITY);
    for (const [id, el] of Object.entries(overlays.velocityLabels ?? {}) as [VelocityId, HTMLElement | null][]) {
      if (!el) continue;
      this.velocitySlots[id] = addSlot(el, ARROW_LABEL_PRIORITY);
      this.velocitySlotSet.add(this.velocitySlots[id]);
    }

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    if (overlays.bottomBar) this.resizeObserver.observe(overlays.bottomBar);
    for (const el of overlays.obstacles ?? []) if (el) this.resizeObserver.observe(el);
    this.resize();

    this.rebuildHelix();
    this.fitCamera();
    this.frameId = requestAnimationFrame(this.frame);
  }

  /** Applies a new view, rebuilding the helix only when its inputs changed. */
  update(next: ViewState) {
    const prev = this.view;
    if (next === prev) return;
    this.phase = carryPhase(this.phase, next);
    this.view = next;
    if (next.skyFrame !== prev.skyFrame) {
      this.sky.setFrame(next.skyFrame);
      this.plane = orbitalPlane(next.skyFrame);
      this.orientRing();
    }
    if (next.epoch !== prev.epoch) this.start = startLongitudes(next.epoch);
    if (helixInputsChanged(prev, next)) this.rebuildHelix();
    // Showing or hiding a body moves neither the Sun nor Earth, so it leaves the Sun's label where it is.
    if (next.pitchAU !== prev.pitchAU || next.skyFrame !== prev.skyFrame || next.epoch !== prev.epoch) this.sunLabelHome = true;
    this.snapLabels = true;
  }

  /**
   * Reframes the camera around the whole visible helix, looking from `view`,
   * or from where it is when `view` is null. Given `shownFrom`, the view before
   * bodies were shown, it refits only when showing them took something off screen.
   */
  fitCamera(view: CameraView | null = "angled", { shownFrom }: { shownFrom?: ViewState } = {}) {
    const band = viewBand(this.height, this.insets, this.belowPanels);
    if (shownFrom && !this.controls.pushedOffScreen(shownFrom, this.view, band.visibleFraction, band.topFraction)) return;
    const bounds = viewBounds(this.view, view);
    const angles = view === null ? undefined : viewAngles(view, this.view.skyFrame);
    const area = { width: this.width, height: this.height, insets: this.insets, panels: this.topPanels, labelSize: this.labelSize() };
    const { distance, belowPanels } = this.controls.fitInWindow(bounds, area, angles);
    this.belowPanels = belowPanels;
    // A fit past the usual zoom-out limit thins the fog to match, so the axis and arrow don't fade into it.
    this.fog.density = FOG_DENSITY * Math.min(1, MAX_ZOOM_OUT / distance);
    this.snapLabels = true;
    this.sunLabelHome = true;
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    this.resizeObserver.disconnect();
    this.labelObserver.disconnect();
    this.controls.dispose();
    disposeTree(this.scene);
    disposeTree(this.skyScene);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  /** The sky stays empty until the catalogue arrives, and if it can't be loaded. */
  private async loadStars() {
    try {
      const response = await fetch("/stars.bin");
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const catalog = decodeStars(await response.arrayBuffer());
      if (!this.disposed) this.sky.setCatalog(catalog);
    } catch (err) {
      console.warn("Couldn't load the star catalogue:", err);
    }
  }

  /** Turns the ring (a RingGeometry, which lies across +z) into the orbital plane. */
  private orientRing() {
    this.movingPlaneRing.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...this.plane.normal));
  }

  private createPlanet(config: PlanetConfig): PlanetObjects {
    const group = new THREE.Group();
    group.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(config.sphereRadius, 28, 28),
        new THREE.MeshStandardMaterial({
          color: config.color,
          emissive: config.emissive,
          emissiveIntensity: 0.45,
          roughness: 0.45,
          metalness: 0.1,
        }),
      ),
    );

    if (config.id === "jupiter") {
      const band = new THREE.Mesh(
        new THREE.RingGeometry(config.sphereRadius * 1.25, config.sphereRadius * JUPITER_BAND_OUTER, 48),
        new THREE.MeshBasicMaterial({ color: 0xfdba74, side: THREE.DoubleSide, transparent: true, opacity: 0.32 }),
      );
      band.rotation.x = Math.PI * 0.45;
      group.add(band);
    }

    if (config.id === "saturn") {
      const rings = new THREE.Mesh(
        new THREE.RingGeometry(config.sphereRadius * 1.35, config.sphereRadius * SATURN_RINGS_OUTER, 64),
        new THREE.MeshBasicMaterial({ color: 0xfde68a, side: THREE.DoubleSide, transparent: true, opacity: 0.62 }),
      );
      rings.rotation.x = Math.PI * 0.38;
      rings.rotation.y = 0.25;
      group.add(rings);
    }

    this.scene.add(group);
    const tether = makeTether(
      new THREE.LineDashedMaterial({ color: config.color, dashSize: 0.45, gapSize: 0.35, transparent: true, opacity: 0.4 }),
    );
    this.scene.add(tether);
    return { config, group, tether };
  }

  private rebuildHelix() {
    disposeTree(this.helixGroup);
    this.helixGroup.clear();

    const { spanYears, showMoon } = this.view;
    const atRest = sunAtRest(this.view.pitchAU);
    const frame = helixFrame(this.view.pitchAU, spanYears);
    const xEnd = frame.xStart + frame.totalLength;
    // At rest playback runs on past the span, so each path is one full orbit for its body to stay on.
    const pathYears = (periodYr: number) => (atRest ? periodYr : spanYears);
    // It would sit on Earth's path.
    this.movingPlaneRing.visible = !atRest;
    // At rest the velocity arrows, drawn after the glow, show through it untinted rather than lost behind it.
    this.sunGlow.depthWrite = !atRest;
    this.sky.showFor(this.view);

    // The Sun's straight-line path, and its arrow while it moves.
    const { extend, arrowSize } = axisExtension(frame.totalLength);
    const axisExtend = atRest ? restAxisReach(this.view) : extend;
    this.arrowCentreX = xEnd + axisExtend;
    this.arrowFullSize = arrowSize;
    this.sunPathStartX = frame.xStart;
    this.sunPathEndX = xEnd;
    const axis = makeLine(
      [new THREE.Vector3(frame.xStart - axisExtend, 0, 0), new THREE.Vector3(xEnd + axisExtend, 0, 0)],
      0xfacc15,
      atRest ? RESTING_AXIS_OPACITY : AXIS_OPACITY,
      true,
    );
    // At rest one velocity arrow lies along the axis: drawn after it, it mustn't lose to the axis's depth.
    (axis.material as THREE.Material).depthWrite = !atRest;
    this.helixGroup.add(axis);
    this.arrowHead = atRest
      ? null
      : makeArrowHead(new THREE.Vector3(this.arrowCentreX, 0, 0), new THREE.Vector3(1, 0, 0), 0xfacc15, arrowSize);
    if (this.arrowHead) this.helixGroup.add(this.arrowHead);
    this.velocities = atRest ? velocityArrows(this.view.skyFrame) : [];
    this.velocityParts = this.velocities.map((arrow) => this.addVelocityArrow(arrow));
    this.velocityShafts = this.velocities.map(() => ({ x1: 0, y1: 0, x2: 0, y2: 0, r: -1 }));
    this.velocityHolds = this.velocities.map(newHold);
    this.longestFirst = this.velocities.map((_, i) => i).sort((a, b) => this.velocities[b].length - this.velocities[a].length);

    const plane = this.plane;
    // With the Sun held still the orbits are closed rings, and the plane they share can be shown.
    if (atRest) {
      this.helixGroup.add(
        makeEclipticDisc(
          new THREE.Vector3(frame.xStart, 0, 0),
          new THREE.Vector3(...plane.normal),
          eclipticDiscRadius(this.view),
        ),
      );
    }
    const start = this.start;
    const earthYears = pathYears(1);
    const earthCurve = new ParametricCurve((t, target) => {
      const yr = t * earthYears;
      const [x, y, z] = bodyOffset(plane, start, "earth", yr);
      return target.set(sunX(frame, yr) + x, y, z);
    });
    this.helixGroup.add(
      makeCurveLine(earthCurve, clampSegments(earthYears * 48, 360, 4800), 0x38bdf8, 3, this.lineResolution),
    );

    // At rest the Moon's path never closes, so the Moon would leave it as playback runs on.
    if (showMoon && !atRest) {
      const moonCurve = new ParametricCurve((t, target) => {
        const yr = t * spanYears;
        const [ex, ey, ez] = bodyOffset(plane, start, "earth", yr);
        const [mx, my, mz] = bodyOffset(plane, start, "moon", yr);
        return target.set(sunX(frame, yr) + ex + mx, ey + my, ez + mz);
      });
      // The tilt makes the Moon and the inner planets loop back along the path at slow speeds; sampled more
      // finely than a plain coil needs, so the loops stay round (until the caps, at long spans).
      const moonSegments = clampSegments((spanYears / MOON_PERIOD_YR) * 48, 480, 16000);
      this.helixGroup.add(makeCurveLine(moonCurve, moonSegments, 0xe2e8f0, 1.5, this.lineResolution, 0.78));
    }

    for (const p of PLANETS) {
      if (!isPlanetVisible(this.view, p)) continue;
      const years = pathYears(p.periodYr);
      const curve = new ParametricCurve((t, target) => {
        const yr = t * years;
        const [x, y, z] = bodyOffset(plane, start, p, yr);
        return target.set(sunX(frame, yr) + x, y, z);
      });
      const segments = clampSegments((years / p.periodYr) * 72, 200, 12000);
      this.helixGroup.add(makeCurveLine(curve, segments, p.color, p.pathWidthPx, this.lineResolution, 0.85));
    }
  }

  /** A shaft from the Sun's glow to the head, and the head; drawn after the glow and the axis, so neither covers it. */
  private addVelocityArrow({ start, tip, dir, headLength, color }: VelocityArrow): THREE.Object3D[] {
    const base = new THREE.Vector3(...tip).addScaledVector(new THREE.Vector3(...dir), -headLength);
    const from = new THREE.Vector3(...start);
    const shaft = makeCurveLine(
      new ParametricCurve((t, target) => target.lerpVectors(from, base, t)),
      1,
      color,
      VELOCITY_SHAFT_PX,
      this.lineResolution,
    );
    const head = makeArrowHead(
      new THREE.Vector3(...tip).addScaledVector(new THREE.Vector3(...dir), -headLength / 2),
      new THREE.Vector3(...dir),
      color,
      headLength,
      true,
    );
    for (const part of [shaft, head]) {
      for (const m of [part.material].flat()) m.transparent = true;
      part.renderOrder = 1;
      this.helixGroup.add(part);
    }
    return [shaft, head];
  }

  /** The largest body label's size, as measured, or a typical one before any is; none while labels are hidden. */
  private labelSize(): { width: number; height: number } {
    if (!labelsVisible(this.view)) return { width: 0, height: 0 };
    const slots = Object.values(this.labelSlotById);
    const width = Math.max(0, ...slots.map((s) => s.width));
    const height = Math.max(0, ...slots.map((s) => s.height));
    return width > 0 && height > 0 ? { width, height } : TYPICAL_LABEL_SIZE;
  }

  /** Centres the view on the band the last fit filled, and returns that band. */
  private applyViewOffset(): ViewBand {
    const band = viewBand(this.height, this.insets, this.belowPanels);
    this.controls.setViewBand(this.width, this.height, band);
    return band;
  }

  private resize() {
    this.width = Math.max(1, this.container.clientWidth);
    this.height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = this.width / this.height;
    const bar = this.overlays.bottomBar?.getBoundingClientRect();
    const view = this.container.getBoundingClientRect();
    const m = APEX_LABEL_MARGIN_PX;
    this.obstacleRects = [];
    for (const el of this.overlays.obstacles ?? []) {
      const r = el?.getBoundingClientRect();
      if (!r || r.width === 0 || r.height === 0) continue;
      this.obstacleRects.push({ left: r.left - view.left - m, top: r.top - view.top - m, right: r.right - view.left + m, bottom: r.bottom - view.top + m });
    }
    // The band below the panels starts the margin below them, so nothing drawn or labelled meets their edge.
    this.insets = viewInsets(this.height, bar ? bar.top - view.top : null, this.obstacleRects);
    this.topPanels = topPanels(this.height, this.obstacleRects);
    this.labelArea.left = m;
    this.labelArea.top = m;
    this.labelArea.right = this.width - m;
    this.labelArea.bottom = this.height - this.insets.bottom - m;
    this.applyViewOffset();
    this.renderer.setSize(this.width, this.height, false);
    this.lineResolution.set(this.width, this.height);
    setLineResolution(this.helixGroup, this.lineResolution);
    setLineResolution(this.sky.group, this.lineResolution);
    // ResizeObserver fires after this frame rendered and setSize cleared it.
    this.render();
  }

  private frame = (now: number) => {
    this.frameId = requestAnimationFrame(this.frame);
    const dt = this.lastTime === null ? 0 : Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;
    this.controls.tick(dt);
    // Labels are projected before the render would update the camera's matrices, so they'd lag a camera that moved this frame.
    this.camera.updateMatrixWorld();
    this.sky.followCamera(this.camera);

    const view = this.view;
    if (view.isPlaying) {
      const before = this.phase;
      this.phase = advancePlayback(this.phase, dt, view);
      // Starting the span over jumps everything, so a spot Earth's label held means nothing.
      if (this.phase < before) this.snapLabels = true;
    }
    const drawnDate = formatDrawnDate(view.epoch, this.phase);
    if (drawnDate !== this.drawnDateText && this.overlays.drawnDate) {
      this.overlays.drawnDate.textContent = drawnDate;
      this.drawnDateText = drawnDate;
    }

    const frame = helixFrame(view.pitchAU, view.spanYears);
    const x = sunX(frame, this.phase);
    const plane = this.plane;
    const start = this.start;
    const [ex, ey, ez] = bodyOffset(plane, start, "earth", this.phase);
    const earthX = x + ex;

    this.sunGroup.position.set(x, 0, 0);
    this.sunLight.position.set(x, 0, 0);
    this.earthGroup.position.set(earthX, ey, ez);
    this.movingPlaneRing.position.set(x, 0, 0);
    setTether(this.earthTether, x, 0, 0, earthX, ey, ez);

    this.moonGroup.visible = view.showMoon;
    this.moonTether.visible = view.showMoon;
    if (view.showMoon) {
      const [dx, dy, dz] = bodyOffset(plane, start, "moon", this.phase);
      const mx = earthX + dx;
      const my = ey + dy;
      const mz = ez + dz;
      this.moonGroup.position.set(mx, my, mz);
      setTether(this.moonTether, earthX, ey, ez, mx, my, mz);
      this.placeLabel("moon", mx, my + MOON_LABEL_LIFT, mz);
    } else {
      this.hideLabel("moon");
    }

    for (const { config, group, tether } of this.planets) {
      const visible = isPlanetVisible(view, config);
      group.visible = visible;
      tether.visible = visible;
      if (!visible) {
        this.hideLabel(config.id);
        continue;
      }
      const [px, py, pz] = bodyOffset(plane, start, config, this.phase);
      group.position.set(x + px, py, pz);
      setTether(tether, x, 0, 0, x + px, py, pz);
      this.placeLabel(config.id, x + px, py + config.sphereRadius + PLANET_LABEL_GAP, pz);
    }

    this.placeLabel("sun", x, -SUN_LABEL_DROP, 0);
    this.placeLabel("earth", earthX, ey + EARTH_LABEL_LIFT, ez);
    // Read before placeSunAndEarthLabels clears them.
    const snapped = this.snapLabels;
    const jumped = this.sunLabelHome;
    this.projectVelocityArrows(x);
    this.placeSunAndEarthLabels(x, earthX, ey, ez, dt);
    this.capArrowHead();
    this.placeApexLabel();
    this.placeVelocityLabels(snapped ? 0 : dt, jumped);
    this.applyLabels();

    this.render();
  };

  private render() {
    this.renderer.clear();
    this.renderer.render(this.skyScene, this.camera);
    this.renderer.clearDepth();
    this.renderer.render(this.scene, this.camera);
  }

  private hideLabel(id: BodyId) {
    const slot = this.labelSlotById[id];
    if (slot) slot.shown = false;
  }

  /** Projects a world position to its label's centre; hides it behind the camera. */
  private placeLabel(id: BodyId, x: number, y: number, z: number) {
    const slot = this.labelSlotById[id];
    if (!slot) return;
    const p = this.tempVec.set(x, y, z).project(this.camera);
    slot.shown = labelsVisible(this.view) && p.z <= 1;
    slot.x = (p.x * 0.5 + 0.5) * this.width;
    slot.y = (-p.y * 0.5 + 0.5) * this.height;
    slot.depth = p.z;
  }

  /**
   * Shrinks the arrowhead about its centre, where the axis ends, so it's no
   * longer on screen than `arrowHeadScale` allows, and moves the tip the apex
   * label is placed from with it.
   */
  private capArrowHead() {
    let scale = 1;
    if (this.arrowHead) {
      // The Sun's glow where it's smallest along the path, at one end or the other, so the cap holds still through playback.
      const fromStart = this.pxPerUnitOnAxis(this.sunPathStartX);
      const fromEnd = this.pxPerUnitOnAxis(this.sunPathEndX);
      const glowPx = 2 * SUN_GLOW_RADIUS * (fromStart > 0 && fromEnd > 0 ? Math.min(fromStart, fromEnd) : Math.max(fromStart, fromEnd));
      scale = arrowHeadScale(this.arrowFullSize * this.pxPerUnitOnAxis(this.arrowCentreX), this.height, glowPx);
      this.arrowHead.scale.setScalar(scale);
    }
    this.arrowSize = this.arrowFullSize * scale;
    this.arrowTipX = this.arrowCentreX + this.arrowSize / 2;
  }

  /** CSS pixels on screen per world unit across the view, at the point `x` along the axis; 0 when it's behind the camera. */
  private pxPerUnitOnAxis(x: number): number {
    const depth = -this.tempVec.set(x, 0, 0).applyMatrix4(this.camera.matrixWorldInverse).z;
    return depth > 0 ? (this.camera.projectionMatrix.elements[5] * this.height) / 2 / depth : 0;
  }

  /** Writes where a sphere of `radius` centred on (x, y, z) lands on screen to `out`; its radius is 0 when it's behind the camera. */
  private discOnScreen(out: ScreenDisc, x: number, y: number, z: number, radius: number) {
    const p = this.tempVec.set(x, y, z).applyMatrix4(this.camera.matrixWorldInverse);
    const depth = -p.z;
    p.applyMatrix4(this.camera.projectionMatrix);
    out.x = (p.x * 0.5 + 0.5) * this.width;
    out.y = (-p.y * 0.5 + 0.5) * this.height;
    out.r = depth > 0 ? (radius * this.camera.projectionMatrix.elements[5] * this.height) / 2 / depth : 0;
  }

  /**
   * Keeps the Sun's and Earth's labels off the Sun, its label and Earth (see
   * `placeSunAndEarthLabels`), sliding each to a new place rather than
   * jumping, except that the Sun's label, stepping out from under Earth or
   * back, fades in where it lands: a slide would say the Sun had moved. A
   * label whose body is behind the camera is hidden.
   */
  private placeSunAndEarthLabels(sunX: number, earthX: number, ey: number, ez: number, dt: number) {
    const sun = this.labelSlotById.sun;
    const earth = this.labelSlotById.earth;
    this.discOnScreen(this.sunDisc, sunX, 0, 0, SUN_GLOW_RADIUS);
    this.discOnScreen(this.earthDisc, earthX, ey, ez, EARTH_GLOW_RADIUS);
    if (!sun || !earth) return;
    if (this.sunDisc.r <= 0) sun.shown = false;
    if (this.earthDisc.r <= 0) earth.shown = false;
    const state = this.sunEarthLabels;
    if (this.snapLabels) {
      // After a jump, a spot chosen for the old view means nothing.
      state.spot = -1;
      state.spotAge = 0;
    }
    // Not on every snap: pausing or changing speed while the Sun's label is above the Sun leaves it there.
    if (this.sunLabelHome) state.sunSpot = -1;
    this.sunLabelHome = false;
    const { cluster, spot, sunSpot } = state;
    placeSunAndEarthLabels(
      sun,
      earth,
      this.sunDisc,
      this.earthDisc,
      this.ringOnScreen() ? this.ringRect : null,
      this.labelArea,
      state,
      dt,
      BODY_LABEL_GAP_PX,
      this.velocityShafts,
      this.view.isPlaying ? this.projectAhead() : NO_AHEAD,
    );
    if (this.placedLabels.length === 0) this.placedLabels.push({ box: sun, at: { x: 0, y: 0 } }, { box: earth, at: { x: 0, y: 0 } });
    this.placedLabels[0].at.x = sun.x;
    this.placedLabels[0].at.y = sun.y;
    this.placedLabels[1].at.x = earth.x;
    this.placedLabels[1].at.y = earth.y;
    // The Sun's label fades in where it lands on another side of the Sun, and slides when it only moves along to clear an arrow.
    const sunSpotChanged = state.sunSpot !== sunSpot && !this.snapLabels && this.sunLabelEase.shown && sun.shown;
    this.sunLabelMoved = sunSpotChanged && sunSpotSide(state.sunSpot) !== sunSpotSide(sunSpot);
    if (this.sunLabelMoved) this.sunLabelEase.dx = this.sunLabelEase.dy = 0;
    const keep = this.snapLabels ? 0 : Math.exp(-dt / LABEL_EASE_SECONDS);
    easeLabel(sun, this.sunDisc.x, this.sunDisc.y, this.sunLabelEase, (state.cluster !== cluster || sunSpotChanged) && !this.sunLabelMoved, keep);
    easeLabel(earth, this.earthDisc.x, this.earthDisc.y, this.earthLabelEase, state.cluster !== cluster || state.spot !== spot, keep);
    this.snapLabels = false;
  }

  /**
   * Writes where the Sun's and Earth's discs will be on screen, the camera staying put, to `sunEarthAhead`: at moments
   * through as much playback as takes `LOOK_AHEAD_SECONDS` at 1×, up to the end of the span.
   */
  private projectAhead(): readonly SunEarthAhead[] {
    const view = this.view;
    const frame = helixFrame(view.pitchAU, view.spanYears);
    const rate = playbackRate(view);
    const yearsAhead = playbackAhead(this.phase, LOOK_AHEAD_SECONDS, view);
    const ahead = this.sunEarthAhead;
    for (let k = 0; k < ahead.length; k++) {
      const years = (yearsAhead * (k + 1)) / ahead.length;
      const phase = this.phase + years;
      ahead[k].seconds = years / rate;
      const x = sunX(frame, phase);
      const [ex, ey, ez] = bodyOffset(this.plane, this.start, "earth", phase);
      this.discOnScreen(ahead[k].sun, x, 0, 0, SUN_GLOW_RADIUS);
      this.discOnScreen(ahead[k].earth, x + ex, ey, ez, EARTH_GLOW_RADIUS);
    }
    return ahead;
  }

  /** Writes the box around the ring of Earth's orbit on screen to `ringRect`; false when part of it is behind the camera. */
  private ringOnScreen(): boolean {
    const ring = this.movingPlaneRing;
    ring.updateMatrixWorld();
    const r = this.ringRect;
    r.left = r.top = Infinity;
    r.right = r.bottom = -Infinity;
    for (let i = 0; i < RING_SAMPLES; i++) {
      const t = (i / RING_SAMPLES) * Math.PI * 2;
      const p = this.tempVec.set(RADIUS_UNITS * Math.cos(t), RADIUS_UNITS * Math.sin(t), 0).applyMatrix4(ring.matrixWorld);
      p.applyMatrix4(this.camera.matrixWorldInverse);
      if (p.z >= 0) return false;
      p.applyMatrix4(this.camera.projectionMatrix);
      const x = (p.x * 0.5 + 0.5) * this.width;
      const y = (-p.y * 0.5 + 0.5) * this.height;
      r.left = Math.min(r.left, x);
      r.right = Math.max(r.right, x);
      r.top = Math.min(r.top, y);
      r.bottom = Math.max(r.bottom, y);
    }
    return true;
  }

  /**
   * Puts the apex label just past the arrow's tip, along the arrow's direction on
   * screen, or beside the arrowhead when there's no room past it; kept inside the
   * view and off the panels over it. Hidden when looking nearly along the arrow, where its tip lies behind the Sun.
   */
  private placeApexLabel() {
    const slot = this.apexSlot;
    if (!slot) return;
    const arrow = this.arrowOnScreen([this.arrowTipX, 0, 0], X_AXIS, this.arrowSize, this.arrowSize * ARROWHEAD_RADIUS);
    this.placeArrowLabel(slot, arrow, !sunAtRest(this.view.pitchAU), this.obstacleRects);
  }

  /**
   * Projects the velocity arrows, hides each one whose tip lands too near the
   * Sun's glow on screen to see which way it points, and writes each shaft to
   * `velocityShafts` for the Sun's label to keep off (with r −1 when it's hidden).
   */
  private projectVelocityArrows(sunX: number) {
    this.discOnScreen(this.sunDisc, sunX, 0, 0, SUN_GLOW_RADIUS);
    const project = (p: Vec3) => {
      const v = this.tempVec.set(...p).project(this.camera);
      return { x: (v.x * 0.5 + 0.5) * this.width, y: (-v.y * 0.5 + 0.5) * this.height, z: v.z };
    };
    this.velocitiesOnScreen = this.velocities.map((a) => velocityArrowOnScreen(a, a.headLength * ARROWHEAD_RADIUS, project, this.sunDisc));
    for (let i = 0; i < this.velocitiesOnScreen.length; i++) {
      const arrow = this.velocitiesOnScreen[i];
      for (const part of this.velocityParts[i]) part.visible = arrow.drawn;
      const shaft = this.velocityShafts[i];
      shaft.x1 = arrow.start.x;
      shaft.y1 = arrow.start.y;
      shaft.x2 = arrow.tip.x;
      shaft.y2 = arrow.tip.y;
      shaft.r = arrow.drawn && arrow.inFront ? VELOCITY_CLEARANCE_PX : -1;
    }
  }

  /**
   * Places each velocity arrow's label by its own head (see `placeVelocityLabels`),
   * clear of the panels, the body labels shown, the Sun's and Earth's glows and
   * the other arrows, holding a spot during playback as Earth's label does. A label
   * with no clear spot is hidden rather than faded. When the Sun's label starts
   * from its own place again (a fit, or a new Sun speed, sky or date), so do these.
   */
  private placeVelocityLabels(dt: number, jumped: boolean) {
    const labels = this.velocities.map((a) => this.velocitySlots[a.id]);
    const shown = new Set<LabelSlot | undefined>(labels);
    for (const slot of Object.values(this.velocitySlots)) if (!shown.has(slot)) slot.shown = false;
    if (labels.length === 0) return;
    if (jumped) for (const hold of this.velocityHolds) Object.assign(hold, newHold());
    const obstacles = [...this.obstacleRects];
    const covering: ScreenRect[] = [];
    for (const slot of Object.values(this.labelSlotById)) {
      if (!slot.shown) continue;
      obstacles.push(grownBox(slot, VELOCITY_CLEARANCE_PX));
      covering.push(grownBox(slot, 0));
    }
    // Where the Sun's and Earth's labels are going, which they fade others from (see `applyLabels`).
    for (const { box, at } of this.placedLabels) {
      if (box.shown) obstacles.push(grownBox({ x: at.x, y: at.y, width: box.width, height: box.height }, VELOCITY_CLEARANCE_PX));
    }
    placeVelocityLabels(
      this.velocitiesOnScreen,
      labels,
      this.longestFirst,
      { area: this.labelArea, obstacles, discs: this.fadingDiscs, covering, coveringDiscs: [this.earthDisc] },
      labelsVisible(this.view),
      this.velocityHolds,
      dt,
      this.view.isPlaying,
    );
  }

  /** Where an arrow with its tip at `tip`, pointing along `dir` (a unit vector), lands on screen. */
  private arrowOnScreen(tip: Vec3, dir: Vec3, headLength: number, headRadius: number): ArrowOnScreen {
    const toPx = (v: THREE.Vector3) => ({ x: (v.x * 0.5 + 0.5) * this.width, y: (-v.y * 0.5 + 0.5) * this.height });
    const along = (t: number) => this.tempVec2.set(tip[0] - dir[0] * t, tip[1] - dir[1] * t, tip[2] - dir[2] * t);
    const toTip = this.tempVec.set(...tip).sub(this.camera.position);
    const alongView = Math.abs(toTip.x * dir[0] + toTip.y * dir[1] + toTip.z * dir[2]) / toTip.length() > APEX_LABEL_HIDE_COS;
    const tipNdc = this.tempVec.set(...tip).project(this.camera);
    const depth = tipNdc.z;
    const tipPx = toPx(tipNdc);
    const backNdc = along(headLength * 4).project(this.camera);
    const hidden = alongView || depth > 1 || backNdc.z > 1;
    const backPx = toPx(backNdc);
    const basePx = toPx(along(headLength).project(this.camera));
    // Roughly the head's radius on screen: its share of the tip-to-back distance, exact side-on and
    // smaller as the arrow turns toward the camera, which the label's gap covers at ordinary zoom.
    const radiusPerLength = headRadius / (headLength * 4);
    const clearPx = Math.hypot(tipPx.x - backPx.x, tipPx.y - backPx.y) * radiusPerLength;
    const rimX = Math.abs(tipPx.y - backPx.y) * radiusPerLength;
    const rimY = Math.abs(tipPx.x - backPx.x) * radiusPerLength;
    return {
      tip: tipPx,
      back: backPx,
      depth,
      hidden,
      clearPx,
      head: {
        left: Math.min(tipPx.x, basePx.x - rimX),
        top: Math.min(tipPx.y, basePx.y - rimY),
        right: Math.max(tipPx.x, basePx.x + rimX),
        bottom: Math.max(tipPx.y, basePx.y + rimY),
      },
    };
  }

  /**
   * Puts a label just past an arrow's tip, along the arrow's direction on screen,
   * or beside its head when there's no room past it; kept inside the view and off `obstacles`.
   */
  private placeArrowLabel(slot: LabelSlot, arrow: ArrowOnScreen, show: boolean, obstacles: readonly ScreenRect[]) {
    slot.shown = labelsVisible(this.view) && show && !arrow.hidden;
    slot.depth = arrow.depth;
    const at = apexLabelCentre(
      arrow.tip,
      arrow.back,
      slot.width,
      slot.height,
      this.labelArea,
      arrow.clearPx,
      { obstacles, arrowhead: arrow.head },
    );
    slot.x = at.x;
    slot.y = at.y;
  }

  /**
   * Fades labels that overlap a winning one and stacks the winners on top. The
   * Sun's and Earth's labels fade others from where they were placed, so one
   * sliding there doesn't blink the labels it passes over on the way.
   */
  private applyLabels() {
    fadeFromPlaced(this.labelSlots, this.fadingDiscs, this.placedLabels);
    const count = this.labelSlots.length;
    for (let i = 0; i < count; i++) {
      const slot = this.labelSlots[i];
      const { el, faded, x, y } = slot;
      // A velocity label is placed clear of the labels that would fade it, so one faded all the same is hidden.
      const shown = slot.shown && !(faded && this.velocitySlotSet.has(slot));
      el.style.opacity = !shown ? "0" : faded ? String(FADED_LABEL_OPACITY) : "1";
      if (!shown) continue;
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.style.zIndex = String(count - i);
    }
    // An animation, not the labels' opacity transition, which would first fade the label out where it has just arrived.
    if (this.sunLabelMoved) this.labelSlotById.sun?.el.animate?.({ opacity: 0, offset: 0 }, SUN_LABEL_FADE_MS);
    this.sunLabelMoved = false;
  }
}

const X_AXIS: Vec3 = [1, 0, 0];
/** No moments ahead: paused, so nothing will move. */
const NO_AHEAD: readonly SunEarthAhead[] = [];

function clampSegments(n: number, min: number, max: number): number {
  return clamp(Math.round(n), min, max);
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
