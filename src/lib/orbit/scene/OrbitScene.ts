import * as THREE from "three";
import type { InstancedBufferGeometry, InterleavedBuffer, InterleavedBufferAttribute } from "three";
import {
  ARROWHEAD_RADIUS,
  arrowHeadScale,
  EARTH_SPHERE_RADIUS,
  EARTH_LABEL_LIFT,
  EARTH_TRUE_RADIUS,
  labelCentreY,
  JUPITER_BAND_OUTER,
  PLANET_LABEL_GAP,
  PLANETS,
  planetReach,
  SATURN_RINGS_OUTER,
  SUN_SPHERE_RADIUS,
  SUN_LABEL_DROP,
  SUN_TRUE_RADIUS,
  sunScale,
  TRUE_SIZE_FADE_RADIUS_PX,
  trueRadius,
  trueReach,
  type BodyId,
  type PlanetConfig,
  type PlanetGroup,
} from "../bodies";
import type { Vec3 } from "../cameraFit";
import { orbitsAt, type Orbits } from "../ephemeris";
import {
  NO_FADES,
  OUTRO_SECONDS,
  anglesFrom,
  cameraMove,
  introAt,
  introFades,
  introView,
  labelFade,
  outroAt,
  outroFades,
  outroView,
  type IntroFades,
  type SubtitleId,
} from "../intro";
import type { NarrationLineId } from "../narrationManifest";
import { CameraSettle } from "../cameraSettle";
import { SteadyCount } from "../steadyCount";
import { LabelsAhead, type AheadScene } from "../labelsAhead";
import { PlaybackStep } from "../playbackStep";
import { apexLabelCentre, fadeOverlappingLabels, type LabelBox, type RankedDisc, type ScreenDisc, type ScreenRect } from "../labelLayout";
import { topPanels, viewBand, viewInsets, type ViewBand, type ViewInsets } from "../viewBand";
import {
  axisExtension,
  bodyOffset,
  bodyPosition,
  carryPhase,
  playbackRate,
  sceneOrbits,
  type Drawn,
  type SceneOrbits,
  eclipticDiscRadius,
  helixFrame,
  restAxisReach,
  sunX,
  trailEnd,
  type TrailSpan,
} from "../physics";
import {
  formatDrawnDate,
  axisShown,
  helixInputsChanged,
  isPlanetVisible,
  labelsVisible,
  southCueShown,
  sunAtRest,
  velocitiesShown,
  type SkyFrameId,
  type ViewState,
} from "../view";
import { decodeStars, orbitalPlane, type OrbitalPlane, type Sky } from "../sky";
import { velocityArrows, type VelocityArrow, type VelocityId } from "../velocities";
import {
  VELOCITY_CLEARANCE_PX,
  grownBox,
  newHold,
  fadeToward,
  PlaybackWatch,
  placeVelocityLabels,
  recheckHolds,
  velocityArrowOnScreen,
  velocityArrowShown,
  type VelocityArrowOnScreen,
  type VelocityLabelHold,
} from "../velocityLabels";
import {
  MAX_ZOOM_OUT,
  OrbitCameraController,
  viewAngles,
  viewBounds,
  type CameraAngles,
  type CameraState,
  type CameraView,
  type FitWindow,
} from "./OrbitCameraController";
import { fitFlipped, introGoal, type IntroGoal } from "./introCamera";
import { SkyField } from "./SkyField";
import { clampSegments, makePlanetPath } from "./paths";
import { cutTrail, newTrailCut, type TrailCut } from "./trails";
import { drawEnlarged, drawTrueSize, radiusOnScreen } from "./trueSize";
import {
  ParametricCurve,
  disposeTree,
  makeArrowHead,
  makeCurveLine,
  makeEclipticDisc,
  makeLine,
  makeBodyDot,
  makeSunMask,
  makeTether,
  setLineResolution,
  setTether,
} from "./geometry";

const BACKGROUND = 0x050811;
const SUN_COLOR = 0xfde047;
const EARTH_COLOR = 0x38bdf8;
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
  /** Called when how many velocity arrows are drawn changes: `drawn` of the `shown` turned on (0 while they're off). */
  onVelocitiesDrawn?: (drawn: number, shown: number) => void;
  /** Called when the body playback is slowed for changes, as the camera or the Sun moves: null when it runs at the speed chosen. */
  onPlaybackSlowedFor?: (body: string | null) => void;
  /** Called when the user turns the camera away from the view a fit last set. */
  onOrbit?: () => void;
  /** Called as the intro moves to a new subtitle, shows the choice, or turns the sky to another frame. */
  onIntroCue?: (cue: IntroCue) => void;
  /** Called when the outro (`exploreIntro`) has brought the Sun back to nearby stars and the intro has ended. */
  onIntroEnd?: () => void;
}

/** What the page shows over the intro. */
export interface IntroCue {
  subtitle: SubtitleId | null;
  /** The line to be spoken now, if any: none in the outro. */
  voice: NarrationLineId | null;
  choice: boolean;
  /** The frame the arrow's label names. */
  skyFrame: SkyFrameId;
  /** The outro is nearly done: the controls can come back. */
  showControls: boolean;
}

/** The intro as it plays: its clock, the view it started from, and where the camera was, to go back to. */
interface IntroRun {
  t: number;
  paused: boolean;
  base: ViewState;
  /** Seconds into the outro, once Start exploring was pressed. */
  outro: number | null;
  /** The camera, fog and date as they were before, for a replay to give back. */
  restore: { camera: CameraState; belowPanels: boolean; fog: number; phase: number };
  cue: string;
  /** The last frame's camera goal, to tell when one of its fits leaps below the panels at the top, or out. */
  goal: IntroGoal | null;
}

/** A body's path, drawn while the Sun moves only as far as its body has gone: `segments` evenly in time over `years`. */
interface Trail extends TrailCut {
  geometry: InstancedBufferGeometry;
  /** The segments' ends, `SEGMENT_FLOATS` a segment. */
  buffer: InterleavedBuffer;
  segments: number;
  years: number;
  body: "earth" | PlanetConfig;
  /** The phase it was last drawn at, so a still frame writes nothing. */
  drawnAt: number;
}

/** A material the intro fades, or a velocity arrow's, at its opacity when not faded. */
interface Faded {
  material: THREE.Material;
  opacity: number;
}

/** Something the intro fades: a material, and its opacity when not faded. */
interface Fading {
  material: THREE.Material;
  opacity: number;
  /** The ecliptic's disc, or the Sun's axis and arrowhead. */
  by: "disc" | "axis";
}

interface LabelSlot extends LabelBox {
  el: HTMLElement;
  /** A velocity arrow's label: how much it shows, eased in and out with its arrow. */
  ease?: number;
}

/** Opacity of a label that overlaps one that wins (see `fadeOverlappingLabels`). */
const FADED_LABEL_OPACITY = 0.2;
/** The apex label is hidden within this angle (as a cosine, about 20°) of looking along the arrow. */
const APEX_LABEL_HIDE_COS = Math.cos((20 * Math.PI) / 180);
/** A body label's size in CSS pixels before the labels are measured. */
const TYPICAL_LABEL_SIZE = { width: 80, height: 24 };
/**
 * How far the arrows' labels keep from the edges of the view, the control bar and the other panels; and how far below
 * the panels at the top a fit keeps what it frames.
 */
const APEX_LABEL_MARGIN_PX = 12;
/**
 * Which label wins an overlap: Earth's, which the page is read from, then the
 * Sun's, which every path circles, then the other bodies', then the arrows'.
 */
const EARTH_LABEL_PRIORITY = 2;
const SUN_LABEL_PRIORITY = 1;
const ARROW_LABEL_PRIORITY = -1;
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
  /** Drawn in the group's place in True Sizes, where the planet would be under a pixel. */
  dot: THREE.Points;
  tether: THREE.Line;
}

/**
 * Owns the renderer and everything drawn. Two update paths:
 * - `rebuildHelix()` recreates everything in `helixGroup` when the pitch, span,
 *   visibility, True Sizes, sky frame or epoch changes, or the intro starts or
 *   ends with the Sun at rest. Anything added there must be disposable.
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
  /** Where the Sun's path starts and ends on the x axis, for the Sun `capArrowHead` measures. */
  private sunPathStartX = 0;
  private sunPathEndX = 0;
  /** Where the arrowhead's point is on the x axis, and its length, as drawn this frame. */
  private arrowTipX = 0;
  private arrowSize = 0;
  /** The velocity arrows drawn, while shown (`velocitiesShown`); otherwise none. */
  private velocities: VelocityArrow[] = [];
  /** Each velocity arrow's shaft and head, hidden while it's too short on screen to see which way it points, or unnamed. */
  private velocityParts: THREE.Object3D[][] = [];
  /** Their materials, which fade the arrow out and in. */
  private velocityMaterials: Faded[][] = [];
  /** How much of each velocity arrow shows, eased toward 1 while it's drawn and 0 while it's hidden. */
  private velocityFade: number[] = [];
  /** The velocity arrows and their labels go straight to shown or hidden this frame: they were rebuilt, or the view jumped. */
  private velocityFadeSnap = true;
  /** How many velocity arrows are drawn, of how many, as last told to `onVelocitiesDrawn`. */
  private velocitiesDrawn = 0;
  private velocitiesOf = 0;
  /** Each velocity arrow as it lands on screen this frame. */
  private velocitiesOnScreen: VelocityArrowOnScreen[] = [];
  /** The velocity arrows' indices, longest first: the order their labels are placed in. */
  private longestFirst: number[] = [];
  /** What each velocity arrow's label carries between frames: the spot it holds. */
  private velocityHolds: VelocityLabelHold[] = [];
  /** The bodies have jumped on screen (a fit, or a new Sun speed, sky or date), so the velocity labels start afresh. */
  private velocityLabelsJumped = true;
  /** Where the body labels and spheres will be over the playback to come, which a velocity label must stay clear of to show. */
  private readonly labelsAhead = new LabelsAhead();
  private readonly aheadScene: AheadScene;
  /** Whether the camera has held still: the look-ahead holds only while it does. */
  private readonly cameraSettle = new CameraSettle();
  /** Tells when playback starts or changes speed, when each velocity label shown is checked against what's ahead. */
  private readonly playbackWatch = new PlaybackWatch();
  /** How large the scene is drawn at the Sun, where the bodies are, as of this frame. */
  private readonly drawn: Drawn = { unitShare: 0, viewHeight: 0 };
  private readonly playback = new PlaybackStep((body) => this.overlays.onPlaybackSlowedFor?.(body));
  /** How many velocity arrows are drawn, as the page is told: steadied during playback, so its note doesn't flicker. */
  private readonly drawnCount = new SteadyCount();

  private readonly helixGroup = new THREE.Group();
  private readonly sunGroup = new THREE.Group();
  private readonly sunDot = makeBodyDot(SUN_COLOR, BACKGROUND);
  private readonly sunLight: THREE.PointLight;
  private readonly earthGroup = new THREE.Group();
  private readonly earthDot = makeBodyDot(EARTH_COLOR, BACKGROUND);
  private readonly earthTether: THREE.Line;
  private readonly planets: PlanetObjects[];
  private readonly sky = new SkyField();

  /** The view drawn: the page's, or the intro's while it plays. */
  private view: ViewState;
  /** The page's latest view, which waits while the intro plays. */
  private pageView: ViewState;
  /** Which way the sky is turned: the view's frame, or the intro's direction while it turns. */
  private orientation: Sky;
  /** The ecliptic against that sky: Earth's orbit lies in it, the others close to it. */
  private plane: OrbitalPlane;
  /** Each body's orbit at the view's epoch, and placed against the sky, with t = 0 at that epoch. */
  private epochOrbits: Orbits;
  private orbits: SceneOrbits;
  private intro: IntroRun | null = null;
  /** What the intro fades in or out, as last built, and by how much it's drawn: 1 outside the intro. */
  private fading: Fading[] = [];
  /** The paths, as last built, for `drawTrails`. */
  private trails: Trail[] = [];
  /** Where `drawTrails` works out how much of each path to draw and its body's place, so it allocates nothing a path. */
  private readonly trailSpan: TrailSpan = { count: 0, partial: -1 };
  private readonly trailBody: Vec3 = [0, 0, 0];
  /** How much of what the intro fades shows; nothing is faded outside it. */
  private fades: Readonly<IntroFades> = NO_FADES;
  /** What fading each group of planets fades. */
  private readonly groupFaded: Record<PlanetGroup, Faded[]> = { inner: [], outer: [] };
  private groupPaths: Record<PlanetGroup, Faded[]> = { inner: [], outer: [] };
  /** Whether the paths as last built are fainter south of the ecliptic. */
  private southCueDrawn = false;
  private readonly groupLabelSlots = new Map<LabelSlot, PlanetGroup>();
  /** Where `frame()` writes each body's offset, so moving the bodies doesn't allocate. */
  private readonly earthOffset: Vec3 = [0, 0, 0];
  private readonly planetOffset: Vec3 = [0, 0, 0];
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
  /** The same boxes as they are, and the view above the control bar: where an arrowhead can be seen. */
  private panelRects: ScreenRect[] = [];
  private readonly seenArea: ScreenRect = { left: 0, top: 0, right: 0, bottom: 0 };
  /** Where labels kept inside the view may go: the view less the control bar, inset by `APEX_LABEL_MARGIN_PX`. */
  private readonly labelArea: ScreenRect = { left: 0, top: 0, right: 0, bottom: 0 };
  /** The Sun's and Earth's spheres on screen, which fade the body labels over them that rank below their own. */
  private readonly sunDisc: RankedDisc = { x: 0, y: 0, r: 0, priority: SUN_LABEL_PRIORITY };
  private readonly earthDisc: RankedDisc = { x: 0, y: 0, r: 0, priority: EARTH_LABEL_PRIORITY };
  private readonly fadingDiscs: readonly RankedDisc[] = [this.sunDisc, this.earthDisc];
  /** Each of `PLANETS`' spheres on screen, with Jupiter's band and Saturn's rings; a radius of 0 while it isn't shown. */
  private readonly planetDiscs: ScreenDisc[] = PLANETS.map(() => ({ x: 0, y: 0, r: 0 }));
  /** The spheres the velocity labels keep off: the Sun's, Earth's and the planets'. */
  private readonly velocityDiscs: readonly ScreenDisc[] = [this.sunDisc, this.earthDisc, ...this.planetDiscs];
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
    this.pageView = initialView;
    this.orientation = initialView.skyFrame;
    this.plane = orbitalPlane(initialView.skyFrame);
    this.epochOrbits = orbitsAt(initialView.epoch);
    this.orbits = sceneOrbits(this.plane, this.epochOrbits);
    this.aheadScene = {
      view: this.view,
      orbits: this.orbits,
      phase: 0,
      sunX: 0,
      labelOf: (id) => this.labelSlotById[id],
      area: this.labelArea,
      panels: this.topPanels,
      sunDisc: this.sunDisc,
      earthPriority: EARTH_LABEL_PRIORITY,
      projector: {
        point: (x, y, z, out) => {
          const p = this.tempVec.set(x, y, z).project(this.camera);
          out.x = (p.x * 0.5 + 0.5) * this.width;
          out.y = (-p.y * 0.5 + 0.5) * this.height;
          out.z = p.z;
        },
        disc: (x, y, z, radius, out) => this.discOnScreen(out, x, y, z, radius),
      },
    };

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
      new THREE.Mesh(new THREE.SphereGeometry(SUN_SPHERE_RADIUS, 32, 32), new THREE.MeshBasicMaterial({ color: SUN_COLOR })),
      makeSunMask(SUN_SPHERE_RADIUS),
    );
    this.scene.add(this.sunGroup, this.sunDot);

    this.earthGroup.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(EARTH_SPHERE_RADIUS, 32, 32),
        new THREE.MeshStandardMaterial({
          color: EARTH_COLOR,
          emissive: 0x0284c7,
          emissiveIntensity: 0.45,
          roughness: 0.35,
          metalness: 0.1,
        }),
      ),
    );
    this.scene.add(this.earthGroup, this.earthDot);

    this.planets = PLANETS.map((config) => this.createPlanet(config));
    for (const { config, group, tether } of this.planets) {
      const faded = this.groupFaded[config.group];
      group.traverse((obj) => {
        const material = (obj as THREE.Mesh).material as THREE.Material | undefined;
        if (material) faded.push({ material, opacity: material.opacity });
      });
      const material = tether.material as THREE.Material;
      faded.push({ material, opacity: material.opacity });
    }

    this.earthTether = makeTether(
      new THREE.LineDashedMaterial({ color: 0x94a3b8, dashSize: 0.35, gapSize: 0.25, transparent: true, opacity: 0.7 }),
    );
    this.scene.add(this.earthTether);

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
    for (const p of PLANETS) {
      const slot = this.labelSlotById[p.id];
      if (slot) this.groupLabelSlots.set(slot, p.group);
    }
    if (overlays.apexLabel) this.apexSlot = addSlot(overlays.apexLabel, ARROW_LABEL_PRIORITY);
    for (const [id, el] of Object.entries(overlays.velocityLabels ?? {}) as [VelocityId, HTMLElement | null][]) {
      if (!el) continue;
      this.velocitySlots[id] = addSlot(el, ARROW_LABEL_PRIORITY);
      this.velocitySlots[id].ease = 0;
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

  /** Applies the page's new view, rebuilding the helix only when its inputs changed; while the intro plays, keeps it for when it ends. */
  update(next: ViewState) {
    this.pageView = next;
    if (!this.intro) this.applyView(next, next.skyFrame);
  }

  /** Draws `next` with the sky turned to `sky`, rebuilding the helix only when its inputs, or the sky, changed, or the intro started or ended at rest (`southCueShown`). */
  private applyView(next: ViewState, sky: Sky) {
    const prev = this.view;
    const turned = !sameSky(sky, this.orientation);
    const cue = this.southCue(next) !== this.southCueDrawn;
    if (next === prev && !turned && !cue) return;
    this.phase = carryPhase(this.phase, next);
    this.view = next;
    if (turned) this.orient(sky);
    if (next.epoch !== prev.epoch) this.epochOrbits = orbitsAt(next.epoch);
    if (turned || next.epoch !== prev.epoch) this.orbits = sceneOrbits(this.plane, this.epochOrbits);
    if (next.pitchAU !== prev.pitchAU || turned || next.epoch !== prev.epoch || next.trueSize !== prev.trueSize) this.velocityLabelsJumped = true;
    if (helixInputsChanged(prev, next) || turned || cue) this.rebuildHelix();
  }

  private southCue(view: ViewState): boolean {
    return southCueShown(view, this.intro !== null);
  }

  /** Turns the sky and the ecliptic so the Sun heads toward `sky`. */
  private orient(sky: Sky) {
    this.orientation = sky;
    this.sky.setFrame(sky);
    this.plane = orbitalPlane(sky);
  }

  /**
   * Plays the intro from its start (see `intro.ts`): the scene draws it by
   * itself, and the camera can't be moved, until `endIntro`, or until the outro
   * `exploreIntro` starts ends it. Views `update` is given meanwhile wait until then.
   * With `paused`, it waits on its first frame for `setIntroPaused(false)`.
   */
  playIntro({ paused = false }: { paused?: boolean } = {}) {
    const restore = this.intro?.restore ?? {
      camera: this.controls.saveState(),
      belowPanels: this.belowPanels,
      fog: this.fog.density,
      phase: this.phase,
    };
    this.intro = { t: 0, paused, base: this.pageView, outro: null, restore, cue: "", goal: null };
    this.controls.setInputEnabled(false);
    this.stepIntro(0, true);
    this.render();
  }

  /** Stops or restarts the intro's clock: everything holds still, the camera included. */
  setIntroPaused(paused: boolean) {
    if (this.intro) this.intro.paused = paused;
  }

  /** Starts the outro: the Sun slows and turns back to nearby stars, and then the intro ends, handing over to the page's view, Angled. */
  exploreIntro() {
    if (this.intro && this.intro.outro === null) this.intro.outro = 0;
  }

  /**
   * Ends the intro at once and draws the page's view. With `restoreCamera` (a
   * replay), the camera, fog and date go back to how they were before it;
   * otherwise the camera is left for the page to fit, and the date carries on
   * from the intro's (from today, if that was before the span's start).
   */
  endIntro({ restoreCamera = false }: { restoreCamera?: boolean } = {}) {
    const intro = this.intro;
    if (!intro) return;
    this.intro = null;
    this.controls.stopFollowing();
    this.controls.setInputEnabled(true);
    this.fades = NO_FADES;
    if (restoreCamera) this.phase = intro.restore.phase;
    this.applyView(this.pageView, this.pageView.skyFrame);
    this.applyFades();
    if (restoreCamera) {
      this.belowPanels = intro.restore.belowPanels;
      this.controls.restoreState(intro.restore.camera);
      this.fog.density = intro.restore.fog;
    }
  }

  /**
   * Reframes the camera around the whole visible helix, looking from `view`,
   * or from where it is when `view` is null. Given `shownFrom`, the view before
   * bodies were shown, it refits only when showing them took something off screen.
   */
  fitCamera(view: CameraView | null = "angled", { shownFrom }: { shownFrom?: ViewState } = {}) {
    if (this.intro) return;
    const band = viewBand(this.height, this.insets, this.belowPanels);
    if (shownFrom && !this.controls.pushedOffScreen(shownFrom, this.view, band.visibleFraction, band.topFraction)) return;
    const bounds = viewBounds(this.view, view);
    const angles = view === null ? undefined : viewAngles(view, this.view.skyFrame);
    const { distance, belowPanels } = this.controls.fitInWindow(bounds, this.fitWindow(), angles);
    this.belowPanels = belowPanels;
    this.velocityLabelsJumped = true;
    this.thinFog(distance);
  }

  /** A fit past the usual zoom-out limit thins the fog to match, so the axis and arrow don't fade into it. */
  private thinFog(distance: number) {
    this.fog.density = FOG_DENSITY * Math.min(1, MAX_ZOOM_OUT / distance);
  }

  private fitWindow(): FitWindow {
    return { width: this.width, height: this.height, insets: this.insets, panels: this.topPanels, labelSize: this.labelSize() };
  }

  /**
   * Moves the intro on by `dt` seconds (none while it's paused) and draws it:
   * the view and sky its timeline gives, where the bodies are, what it fades,
   * and the camera, fitted to what's drawn from the timeline's angle and
   * following that fit as the scene grows. With `snap` the camera goes straight there.
   */
  private stepIntro(dt: number, snap = false) {
    const intro = this.intro!;
    const step = intro.paused ? 0 : dt;
    const wasAtRest = sunAtRest(this.view.pitchAU);
    const lastPhase = this.phase;
    let view: ViewState, sky: Sky, look: Vec3, zoom: number, track: boolean, phase: number;
    let cue: IntroCue;
    if (intro.outro !== null) {
      // Its last frame is drawn before the page's view takes over, so that view, which it ends on, needs no rebuild.
      if (intro.outro >= OUTRO_SECONDS) {
        this.finishOutro();
        return;
      }
      intro.outro = Math.min(intro.outro + step, OUTRO_SECONDS);
      const o = outroAt(intro.outro, playbackRate(this.pageView));
      view = outroView(intro.base, o);
      ({ sky, look, phase, zoom } = o);
      track = false;
      this.fades = outroFades(o);
      cue = { subtitle: null, voice: null, choice: false, skyFrame: o.skyFrame, showControls: o.showControls };
    } else {
      intro.t += step;
      const f = introAt(intro.t);
      view = introView(intro.base, f);
      ({ sky, look, zoom, track, phase } = f);
      this.fades = introFades(f);
      cue = { subtitle: f.subtitle, voice: f.voice, choice: f.choice, skyFrame: f.skyFrame, showControls: false };
    }
    this.applyView(view, sky);
    this.phase = phase;
    this.applyFades();
    this.frameIntro(anglesFrom(look), zoom, track, step, snap, cameraMove(wasAtRest, sunAtRest(view.pitchAU), lastPhase, phase));
    const key = `${cue.subtitle}|${cue.voice}|${cue.choice}|${cue.skyFrame}|${cue.showControls}`;
    if (key !== intro.cue) {
      intro.cue = key;
      this.overlays.onIntroCue?.(cue);
    }
  }

  /** The outro has brought the Sun back to nearby stars: the page's view takes over, fitted Angled, as the View button would. */
  private finishOutro() {
    this.endIntro();
    this.fitCamera("angled");
    this.overlays.onIntroEnd?.();
  }

  /**
   * Follows the intro's camera goal (`introGoal`) over `dt`, gliding out the jump
   * when what's framed changes at once (`move`; see `cameraMove`: a cut when
   * playback starts the span over) or either fit moved below the panels at the top, or out of it.
   */
  private frameIntro(angles: CameraAngles, zoom: number, track: boolean, dt: number, snap: boolean, move: ReturnType<typeof cameraMove>) {
    const intro = this.intro!;
    const before = this.controls.placement();
    const goal = introGoal(this.controls, this.view, this.orientation, angles, zoom, track, this.phase, this.fitWindow());
    const flipped = fitFlipped(intro.goal, goal);
    intro.goal = goal;
    this.belowPanels = goal.belowPanels;
    if (snap || move === "cut") {
      this.controls.stopFollowing();
      this.controls.place(goal.placement);
    } else {
      this.controls.follow(goal.placement, dt, move === "glide" || flipped ? before : undefined);
    }
    this.thinFog(goal.placement.radius);
  }

  /** Dims what the intro fades: the ecliptic's disc and its circle on the sky, and the Sun's axis and arrowhead. */
  private applyFades() {
    for (const faded of this.fading) setOpacity(faded, this.fades[faded.by]);
    this.sky.fadeEcliptic(this.fades.disc);
    // Kept transparent while the intro plays, so their shaders compile as it starts rather than stalling a frame as they begin to fade.
    const fading = this.intro !== null;
    for (const g of ["inner", "outer"] as const) {
      for (const faded of this.groupFaded[g]) setOpacity(faded, this.fades[g], fading);
      for (const faded of this.groupPaths[g]) setOpacity(faded, this.fades[g], fading);
    }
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

    const dot = makeBodyDot(config.color, BACKGROUND);
    this.scene.add(group, dot);
    const tether = makeTether(
      new THREE.LineDashedMaterial({ color: config.color, dashSize: 0.45, gapSize: 0.35, transparent: true, opacity: 0.4 }),
    );
    this.scene.add(tether);
    return { config, group, dot, tether };
  }

  private rebuildHelix() {
    disposeTree(this.helixGroup);
    this.helixGroup.clear();
    this.fading = [];
    this.trails = [];
    this.groupPaths = { inner: [], outer: [] };

    const { spanYears } = this.view;
    const atRest = sunAtRest(this.view.pitchAU);
    const frame = helixFrame(this.view.pitchAU, spanYears);
    const xEnd = frame.xStart + frame.totalLength;
    // At rest playback runs on past the span, so each path is one full orbit for its body to stay on.
    const pathYears = (periodYr: number) => (atRest ? periodYr : spanYears);
    this.sky.showFor(this.view);

    // The Sun's straight-line path, and its arrow while it moves; at rest the path only beside the velocity arrows.
    const { extend, arrowSize } = axisExtension(frame.totalLength);
    const axisExtend = atRest ? restAxisReach(this.view) : extend;
    this.arrowCentreX = xEnd + axisExtend;
    this.arrowFullSize = arrowSize;
    this.sunPathStartX = frame.xStart;
    this.sunPathEndX = xEnd;
    if (axisShown(this.view)) {
      const axis = makeLine(
        [new THREE.Vector3(frame.xStart - axisExtend, 0, 0), new THREE.Vector3(xEnd + axisExtend, 0, 0)],
        0xfacc15,
        atRest ? RESTING_AXIS_OPACITY : AXIS_OPACITY,
        true,
      );
      // At rest one velocity arrow lies along the axis: drawn after it, it mustn't lose to the axis's depth.
      (axis.material as THREE.Material).depthWrite = !atRest;
      this.helixGroup.add(axis);
      this.fadeWith(axis.material as THREE.Material, "axis");
    }
    this.arrowHead = atRest
      ? null
      : makeArrowHead(new THREE.Vector3(this.arrowCentreX, 0, 0), new THREE.Vector3(1, 0, 0), 0xfacc15, arrowSize);
    if (this.arrowHead) {
      this.helixGroup.add(this.arrowHead);
      this.fadeWith(this.arrowHead.material as THREE.Material, "axis");
    }
    this.velocities = velocitiesShown(this.view) ? velocityArrows(this.orientation, this.view.trueSize ? SUN_TRUE_RADIUS : SUN_SPHERE_RADIUS) : [];
    this.velocityParts = this.velocities.map((arrow) => this.addVelocityArrow(arrow));
    this.velocityMaterials = this.velocityParts.map((parts) =>
      parts.flatMap((part) => [(part as THREE.Mesh).material].flat().map((material) => ({ material, opacity: material.opacity }))),
    );
    this.velocityFade = this.velocities.map(() => 0);
    this.velocityFadeSnap = true;
    this.velocityHolds = this.velocities.map(newHold);
    this.longestFirst = this.velocities.map((_, i) => i).sort((a, b) => this.velocities[b].length - this.velocities[a].length);

    const plane = this.plane;
    this.southCueDrawn = this.southCue(this.view);
    // With the Sun held still the orbits are closed rings, and the plane they share can be shown.
    if (atRest) {
      const disc = makeEclipticDisc(new THREE.Vector3(frame.xStart, 0, 0), new THREE.Vector3(...plane.normal), eclipticDiscRadius(this.view));
      this.helixGroup.add(disc);
      this.fadeWith(disc.material as THREE.Material, "disc");
    }
    const orbits = this.orbits;
    const earthYears = pathYears(1);
    const earthCurve = new ParametricCurve((t, target) => target.set(...bodyPosition(orbits, frame, "earth", t * earthYears)));
    this.addPath(makeCurveLine(earthCurve, clampSegments(earthYears * 48, 360, 4800), EARTH_COLOR, 3, this.lineResolution), earthYears, "earth");

    for (const p of PLANETS) {
      if (!isPlanetVisible(this.view, p)) continue;
      const years = pathYears(p.periodYr);
      const path = makePlanetPath(orbits, frame, p, years, this.lineResolution, this.southCueDrawn ? plane : null);
      this.addPath(path, years, p);
      this.groupPaths[p.group].push({ material: path.material, opacity: path.material.opacity });
    }
    this.applyFades();
    this.drawTrails();
  }

  /** Adds `body`'s path, `years` long, which `drawTrails` draws as far as the body has gone. */
  private addPath(line: ReturnType<typeof makeCurveLine>, years: number, body: Trail["body"]) {
    this.helixGroup.add(line);
    const geometry = line.geometry as InstancedBufferGeometry;
    const start = geometry.getAttribute("instanceStart") as InterleavedBufferAttribute;
    // One instance a segment.
    this.trails.push({ geometry, buffer: start.data, segments: start.count, years, body, drawnAt: NaN, ...newTrailCut() });
  }

  /**
   * While the Sun moves, draws each path only as far as its body has gone since
   * the span's start, ending exactly at the body (the segment it's on is cut
   * short, and put back once it's passed), so the helix is traced behind it as
   * playback runs, and starts over with it. With the Sun at rest each path is a
   * whole orbit, drawn whole.
   */
  private drawTrails() {
    const view = this.view;
    const atRest = sunAtRest(view.pitchAU);
    const frame = helixFrame(view.pitchAU, view.spanYears);
    const span = this.trailSpan;
    for (const trail of this.trails) {
      trailEnd(this.phase, trail.years, trail.segments, atRest, span);
      trail.geometry.instanceCount = span.count;
      if ((span.partial < 0 && trail.cut < 0) || (span.partial === trail.cut && this.phase === trail.drawnAt)) continue;
      trail.drawnAt = this.phase;
      const at = span.partial < 0 ? this.trailBody : bodyPosition(this.orbits, frame, trail.body, this.phase, this.trailBody);
      cutTrail(trail.buffer.array as Float32Array, trail, span.partial, at);
      if (trail.from < 0) continue;
      // One range a path, widened rather than added to: three.js clears them only once it uploads, which it skips while the path is off screen.
      const pending = trail.buffer.updateRanges[0];
      if (pending) {
        const end = Math.max(pending.start + pending.count, trail.to);
        pending.start = Math.min(pending.start, trail.from);
        pending.count = end - pending.start;
      } else {
        trail.buffer.addUpdateRange(trail.from, trail.to - trail.from);
      }
      trail.buffer.needsUpdate = true;
    }
  }

  private fadeWith(material: THREE.Material, by: Fading["by"]) {
    this.fading.push({ material, opacity: material.opacity, by });
  }

  /** A shaft from the Sun to the head, and the head; drawn after the Sun and the axis, so neither covers it. */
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
    this.panelRects = [];
    for (const el of this.overlays.obstacles ?? []) {
      const r = el?.getBoundingClientRect();
      if (!r || r.width === 0 || r.height === 0) continue;
      this.panelRects.push({ left: r.left - view.left, top: r.top - view.top, right: r.right - view.left, bottom: r.bottom - view.top });
      this.obstacleRects.push({ left: r.left - view.left - m, top: r.top - view.top - m, right: r.right - view.left + m, bottom: r.bottom - view.top + m });
    }
    // The band below the panels starts the margin below them, so nothing drawn or labelled meets their edge.
    this.insets = viewInsets(this.height, bar ? bar.top - view.top : null, this.obstacleRects);
    this.topPanels = topPanels(this.height, this.obstacleRects);
    this.labelArea.left = m;
    this.labelArea.top = m;
    this.labelArea.right = this.width - m;
    this.labelArea.bottom = this.height - this.insets.bottom - m;
    this.seenArea.right = this.width;
    this.seenArea.bottom = this.height - this.insets.bottom;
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
    if (this.intro) this.stepIntro(dt);
    else this.controls.tick(dt);
    // Labels are projected before the render would update the camera's matrices, so they'd lag a camera that moved this frame.
    this.camera.updateMatrixWorld();
    this.sky.followCamera(this.camera);

    const view = this.view;
    const frame = helixFrame(view.pitchAU, view.spanYears);
    // How wide the orbits are drawn where the bodies are, which sets how fast they may turn.
    this.drawn.unitShare = radiusOnScreen(this.camera, 1, this.tempVec.set(sunX(frame, this.phase), 0, 0), 1);
    this.drawn.viewHeight = this.height;
    this.phase = this.playback.advance(this.phase, dt, view, this.drawn, this.intro !== null);
    this.drawTrails();
    const drawnDate = formatDrawnDate(view.epoch, this.phase);
    if (drawnDate !== this.drawnDateText && this.overlays.drawnDate) {
      this.overlays.drawnDate.textContent = drawnDate;
      this.drawnDateText = drawnDate;
    }

    const x = sunX(frame, this.phase);
    const orbits = this.orbits;
    const [ex, ey, ez] = bodyOffset(orbits, "earth", this.phase, this.earthOffset);
    const earthX = x + ex;

    this.sunGroup.position.set(x, 0, 0);
    this.sunLight.position.set(x, 0, 0);
    this.earthGroup.position.set(earthX, ey, ez);
    setTether(this.earthTether, x, 0, 0, earthX, ey, ez);

    const trueSize = view.trueSize;
    for (let i = 0; i < this.planets.length; i++) {
      const { config, group, dot, tether } = this.planets[i];
      const disc = this.planetDiscs[i];
      const visible = isPlanetVisible(view, config);
      group.visible = visible;
      tether.visible = visible;
      if (!visible) {
        dot.visible = false;
        disc.r = 0;
        this.hideLabel(config.id);
        continue;
      }
      const [px, py, pz] = bodyOffset(orbits, config, this.phase, this.planetOffset);
      group.position.set(x + px, py, pz);
      setTether(tether, x, 0, 0, x + px, py, pz);
      if (trueSize) {
        const radiusPx = drawTrueSize(this.camera, this.height, group, dot, trueRadius(config), config.sphereRadius);
        this.placeLabelBeside(config.id, x + px, py, pz, radiusPx, 1);
        this.discOnScreen(disc, x + px, py, pz, trueReach(config), TRUE_SIZE_FADE_RADIUS_PX);
      } else {
        drawEnlarged(group, dot, 1);
        this.placeLabel(config.id, x + px, py + config.sphereRadius + PLANET_LABEL_GAP, pz);
        this.discOnScreen(disc, x + px, py, pz, planetReach(config));
      }
    }

    if (trueSize) {
      this.placeLabelBeside("sun", x, 0, 0, drawTrueSize(this.camera, this.height, this.sunGroup, this.sunDot, SUN_TRUE_RADIUS, SUN_SPHERE_RADIUS), -1);
      this.placeLabelBeside("earth", earthX, ey, ez, drawTrueSize(this.camera, this.height, this.earthGroup, this.earthDot, EARTH_TRUE_RADIUS, EARTH_SPHERE_RADIUS), 1);
      this.discOnScreen(this.sunDisc, x, 0, 0, SUN_TRUE_RADIUS, TRUE_SIZE_FADE_RADIUS_PX);
      this.discOnScreen(this.earthDisc, earthX, ey, ez, EARTH_TRUE_RADIUS, TRUE_SIZE_FADE_RADIUS_PX);
    } else {
      // Scaled up where it would be too small to find, its label moving out with it.
      const sunGrowth = sunScale(SUN_SPHERE_RADIUS * this.pxPerUnitOnAxis(x));
      drawEnlarged(this.sunGroup, this.sunDot, sunGrowth);
      drawEnlarged(this.earthGroup, this.earthDot, 1);
      this.placeLabel("sun", x, -SUN_LABEL_DROP * sunGrowth, 0);
      this.placeLabel("earth", earthX, ey + EARTH_LABEL_LIFT, ez);
      this.discOnScreen(this.sunDisc, x, 0, 0, SUN_SPHERE_RADIUS * sunGrowth);
      this.discOnScreen(this.earthDisc, earthX, ey, ez, EARTH_SPHERE_RADIUS);
    }
    this.capArrowHead();
    this.placeApexLabel();
    this.projectVelocityArrows();
    this.placeVelocityLabels(dt, x);
    this.applyLabels(dt);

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

  /** As `placeLabel`, for True Sizes: the label sits above (`up` 1) or below (−1) a body at (x, y, z) that's `radiusPx` in radius on screen, a fixed gap from its edge (`labelCentreY`). */
  private placeLabelBeside(id: BodyId, x: number, y: number, z: number, radiusPx: number, up: 1 | -1) {
    this.placeLabel(id, x, y, z);
    const slot = this.labelSlotById[id];
    if (slot) slot.y = labelCentreY(slot.y, radiusPx, slot, up, this.labelArea, this.topPanels);
  }

  /**
   * Shrinks the arrowhead about its centre, where the axis ends, so it's no
   * longer on screen than `arrowHeadScale` allows, and moves the tip the apex
   * label is placed from with it.
   */
  private capArrowHead() {
    let scale = 1;
    if (this.arrowHead) {
      // The Sun where it's smallest along the path, at one end or the other, so the cap holds still through playback.
      const fromStart = this.pxPerUnitOnAxis(this.sunPathStartX);
      const fromEnd = this.pxPerUnitOnAxis(this.sunPathEndX);
      const sunPx = 2 * SUN_SPHERE_RADIUS * (fromStart > 0 && fromEnd > 0 ? Math.min(fromStart, fromEnd) : Math.max(fromStart, fromEnd));
      scale = arrowHeadScale(this.arrowFullSize * this.pxPerUnitOnAxis(this.arrowCentreX), this.height, sunPx);
      this.arrowHead.scale.setScalar(scale);
    }
    this.arrowSize = this.arrowFullSize * scale;
    this.arrowTipX = this.arrowCentreX + this.arrowSize / 2;
  }

  /** CSS pixels on screen per world unit across the view, at the point `x` along the axis; 0 when it's behind the camera. */
  private pxPerUnitOnAxis(x: number): number {
    return radiusOnScreen(this.camera, this.height, this.tempVec.set(x, 0, 0), 1);
  }

  /** Writes where a sphere of `radius` centred on (x, y, z) lands on screen to `out`, at least `minPx` in radius; its radius is 0 when it's behind the camera. */
  private discOnScreen(out: ScreenDisc, x: number, y: number, z: number, radius: number, minPx = 0) {
    const p = this.tempVec.set(x, y, z).applyMatrix4(this.camera.matrixWorldInverse);
    const depth = -p.z;
    p.applyMatrix4(this.camera.projectionMatrix);
    out.x = (p.x * 0.5 + 0.5) * this.width;
    out.y = (-p.y * 0.5 + 0.5) * this.height;
    out.r = depth > 0 ? Math.max((radius * this.camera.projectionMatrix.elements[5] * this.height) / 2 / depth, minPx) : 0;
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
    this.placeArrowLabel(slot, arrow, !sunAtRest(this.view.pitchAU) && this.fades.apex > 0, this.obstacleRects);
  }

  /** Projects the velocity arrows; `showVelocityArrows` then draws or hides each. */
  private projectVelocityArrows() {
    const project = (p: Vec3) => {
      const v = this.tempVec.set(...p).project(this.camera);
      return { x: (v.x * 0.5 + 0.5) * this.width, y: (-v.y * 0.5 + 0.5) * this.height, z: v.z };
    };
    this.velocitiesOnScreen = this.velocities.map((a) => velocityArrowOnScreen(a, a.headLength * ARROWHEAD_RADIUS, project, this.sunDisc));
  }

  /**
   * Draws each velocity arrow only while it's named (`velocityArrowShown`), once the labels
   * are settled: one whose tip lands too near the Sun on screen to see which way it points,
   * or whose label is hidden where its head can be seen, is hidden, shaft, head and label.
   * Each fades out and back in with its label, except straight after a rebuild or a jump.
   * Tells the page how many are drawn when that changes.
   */
  private showVelocityArrows(dt: number) {
    const snap = this.velocityFadeSnap;
    this.velocityFadeSnap = false;
    const labelsOn = labelsVisible(this.view);
    let drawn = 0;
    for (let i = 0; i < this.velocities.length; i++) {
      const slot = this.velocitySlots[this.velocities[i].id];
      const named = slot !== undefined && slot.shown && !slot.faded;
      const shown = velocityArrowShown(this.velocitiesOnScreen[i], named, labelsOn && slot !== undefined, this.seenArea, this.panelRects);
      if (shown) drawn++;
      const fade = snap ? (shown ? 1 : 0) : fadeToward(this.velocityFade[i], shown, dt);
      this.velocityFade[i] = fade;
      for (const part of this.velocityParts[i]) part.visible = fade > 0;
      for (const m of this.velocityMaterials[i]) m.material.opacity = m.opacity * fade;
      if (slot) slot.ease = snap ? (named ? 1 : 0) : fadeToward(slot.ease ?? 0, named, dt);
    }
    // A label whose arrow isn't among those drawn now (the arrows were turned off) goes at once.
    if (this.velocities.length === 0) for (const slot of this.velocitySlotSet) slot.ease = 0;
    // While playing, a new count is told only once it has stood a moment: two arrows changing close together would flicker.
    const told = this.drawnCount.update(drawn, dt, snap || !this.view.isPlaying || this.velocities.length !== this.velocitiesOf);
    if (told !== this.velocitiesDrawn || this.velocities.length !== this.velocitiesOf) {
      this.velocitiesDrawn = told;
      this.velocitiesOf = this.velocities.length;
      this.overlays.onVelocitiesDrawn?.(told, this.velocities.length);
    }
  }

  /**
   * Places each velocity arrow's label by its own head (see `placeVelocityLabels`),
   * clear of the panels, the body labels shown, the bodies' spheres and
   * the other arrows, holding a spot during playback. A label
   * with no clear spot is hidden rather than faded. After a fit, or a new Sun
   * speed, sky or date, each starts afresh. During playback a hidden one shows only
   * where `labelsAhead` says it will stay clear, which it can say only once the camera
   * has held still (`cameraSettle`); and as playback starts or changes speed, each stays only if it will (`recheckHolds`). The Sun is at `sunX`.
   */
  private placeVelocityLabels(dt: number, sunX: number) {
    const labels = this.velocities.map((a) => this.velocitySlots[a.id]);
    const shown = new Set<LabelSlot | undefined>(labels);
    for (const slot of Object.values(this.velocitySlots)) if (!shown.has(slot)) slot.shown = false;
    const jumped = this.velocityLabelsJumped;
    this.velocityLabelsJumped = false;
    const playing = this.view.isPlaying;
    // Watched even while no arrow is drawn, so playback starting isn't missed for arrows turned on while paused.
    if (this.playbackWatch.update(playing, this.view.playbackSpeed)) recheckHolds(this.velocityHolds);
    if (labels.length === 0) return;
    if (jumped) {
      for (const hold of this.velocityHolds) Object.assign(hold, newHold());
      this.velocityFadeSnap = true;
    }
    const obstacles = [...this.obstacleRects];
    const covering: ScreenRect[] = [];
    for (const slot of Object.values(this.labelSlotById)) {
      if (!slot.shown) continue;
      obstacles.push(grownBox(slot, VELOCITY_CLEARANCE_PX));
      // Faded, as of the last frame, it lets the head under it show through.
      if (!slot.faded) covering.push(grownBox(slot, 0));
    }
    // After a jump (a fit, or a new Sun speed, sky or date) the camera is where it's staying, so what's ahead can be told at once.
    const settled = this.cameraSettle.update(this.camera.matrixWorld.elements, this.camera.projectionMatrix.elements, this.width, this.height, dt, jumped);
    const lookAhead = playing && labelsVisible(this.view);
    let ahead: ReturnType<LabelsAhead["fill"]> | undefined;
    if (lookAhead && settled) {
      const scene = this.aheadScene;
      scene.view = this.view;
      scene.orbits = this.orbits;
      scene.phase = this.phase;
      scene.sunX = sunX;
      scene.panels = this.topPanels;
      ahead = this.labelsAhead.fill(scene, this.playback.rate);
    }
    placeVelocityLabels(
      this.velocitiesOnScreen,
      labels,
      this.longestFirst,
      { area: this.labelArea, obstacles, discs: this.velocityDiscs, covering, coveringDiscs: [this.earthDisc], ahead, unsettled: lookAhead && !settled },
      labelsVisible(this.view),
      this.velocityHolds,
      jumped ? 0 : dt,
      playing,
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

  /** How much the intro lets `slot` show: 1 outside it. */
  private labelFadeFor(slot: LabelSlot): number {
    const kind = slot === this.apexSlot ? "apex" : this.velocitySlotSet.has(slot) ? "velocity" : "body";
    return labelFade(kind, this.groupLabelSlots.get(slot) ?? null, this.fades);
  }

  /**
   * Fades labels that overlap a winning one, or a body that outranks them, and stacks the winners on top.
   * A velocity arrow's label eases in and out with its arrow, a step of `dt` seconds a frame, staying where it was as it goes.
   */
  private applyLabels(dt: number) {
    // A label the intro has faded out mustn't fade the ones it would overlap.
    for (const slot of this.labelSlots) if (this.labelFadeFor(slot) === 0) slot.shown = false;
    fadeOverlappingLabels(this.labelSlots, undefined, this.fadingDiscs);
    this.showVelocityArrows(dt);
    const count = this.labelSlots.length;
    for (let i = 0; i < count; i++) {
      const slot = this.labelSlots[i];
      const { el, faded, x, y } = slot;
      // A velocity label is placed clear of the labels that would fade it, so one faded all the same is hidden.
      const shown = slot.shown && !(faded && this.velocitySlotSet.has(slot));
      const fade = this.labelFadeFor(slot);
      el.style.opacity = slot.ease !== undefined ? String(slot.ease * fade) : !shown ? "0" : String((faded ? FADED_LABEL_OPACITY : 1) * fade);
      if (!shown) continue;
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      el.style.zIndex = String(count - i);
    }
  }
}

const X_AXIS: Vec3 = [1, 0, 0];

/**
 * Fades a material to `fade` of its usual opacity, keeping it transparent with
 * `keepTransparent`. Whether it's opaque is compiled into its shader, so that's
 * recompiled when it changes.
 */
function setOpacity({ material, opacity }: Faded, fade: number, keepTransparent = false) {
  material.opacity = opacity * fade;
  const transparent = keepTransparent || opacity * fade < 1;
  if (material.transparent !== transparent) {
    material.transparent = transparent;
    material.needsUpdate = true;
  }
}

/** Whether two skies are turned the same way. */
function sameSky(a: Sky, b: Sky): boolean {
  if (typeof a === "string" || typeof b === "string") return a === b;
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}
