// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// OrbitScene's velocity arrows and labels (#108), run frame by frame with everything but the GPU: three.js's
// renderer is stubbed, so the scene builds, projects and places as it does in the browser, and draws nothing.
vi.mock("three", async (importOriginal) => {
  const three = await importOriginal<typeof import("three")>();
  class StubRenderer {
    domElement = document.createElement("canvas");
    outputColorSpace = "";
    autoClear = true;
    setPixelRatio() {}
    setClearColor() {}
    setSize() {}
    clear() {}
    clearDepth() {}
    render() {}
    dispose() {}
    forceContextLoss() {}
  }
  return { ...three, WebGLRenderer: StubRenderer };
});

// Spied on, to see what the scene hands them each frame; they still run as written.
vi.mock("../velocityLabels", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../velocityLabels")>();
  return { ...actual, recheckHolds: vi.fn(actual.recheckHolds), placeVelocityLabels: vi.fn(actual.placeVelocityLabels) };
});

import type { Placement } from "./OrbitCameraController";
import { OrbitScene } from "./OrbitScene";
import type { ScreenRect } from "../labelLayout";
import { LabelsAhead, type AheadScene } from "../labelsAhead";
import { COUNT_STEADY_SECONDS } from "../steadyCount";
import { CAMERA_SETTLE_SECONDS } from "../cameraSettle";
import { VELOCITY_IDS, type VelocityId } from "../velocities";
import { ARROW_FADE_OUT_SECONDS, placeVelocityLabels, recheckHolds } from "../velocityLabels";
import { INITIAL_VIEW, type ViewState } from "../view";

/** The page as measured in Chrome at 1440 × 900: the info panel and the Help button at the top, the control bar's top 189 px above the bottom. */
const PAGE = { width: 1440, height: 900 };
const BAR: ScreenRect = { left: 0, top: PAGE.height - 189, right: PAGE.width, bottom: PAGE.height };
const INFO_PANEL: ScreenRect = { left: 20, top: 20, right: 379, bottom: 147 };
const HELP_BUTTON: ScreenRect = { left: PAGE.width - 56, top: 20, right: PAGE.width - 20, bottom: 56 };
const VELOCITY_LABEL = { width: 140, height: 22 };
const BODY_LABEL = { width: 90, height: 26 };
const FRAME_MS = 16;
/** Far enough out that every velocity arrow's tip lands too near the Sun to draw. */
const ZOOM_OUT = 30;

/** Heliocentric, paused, with the velocity arrows on: Face-on fits it with three of the four named. */
const AT_REST: ViewState = { ...INITIAL_VIEW, pitchAU: 0, preset: "heliocentric", isPlaying: false, showVelocities: true };

/** The parts of the scene these tests watch, which the page can't see: how much each arrow shows, the camera, and the phase, orbits and view the look-ahead is given. */
interface SceneInside {
  velocityFade: number[];
  velocityMaterials: { material: { opacity: number }; opacity: number }[][];
  velocityParts: { visible: boolean }[][];
  velocities: { id: VelocityId }[];
  controls: { placement(): Placement; place(p: Placement): void };
  phase: number;
  orbits: unknown;
  view: ViewState;
}

interface Mounted {
  scene: OrbitScene;
  inside: SceneInside;
  labels: Record<VelocityId, HTMLElement>;
  bodyLabels: { sun: HTMLElement; earth: HTMLElement };
  /** Each call to `onVelocitiesDrawn`. */
  told: [number, number][];
  /** Runs `n` animation frames, `FRAME_MS` apart. */
  step(n?: number): void;
  update(change: Partial<ViewState>): void;
  /** Gives labels their sizes, as the ResizeObserver would. */
  measure(sizes?: Partial<Record<string, { width: number; height: number }>>): void;
  /** Moves the camera without a fit, as a drag or the keys do. */
  moveCamera(change: (p: Placement) => Placement): void;
}

let frameQueue: FrameRequestCallback[];
let observers: { callback: ResizeObserverCallback; targets: Element[] }[];
let mounted: OrbitScene[];
const getContext = HTMLCanvasElement.prototype.getContext;

beforeEach(() => {
  frameQueue = [];
  observers = [];
  mounted = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frameQueue.push(cb));
  vi.stubGlobal("cancelAnimationFrame", () => {});
  // The star catalogue never arrives: the sky isn't under test.
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private readonly entry: { callback: ResizeObserverCallback; targets: Element[] };
      constructor(callback: ResizeObserverCallback) {
        this.entry = { callback, targets: [] };
        observers.push(this.entry);
      }
      observe(el: Element) {
        this.entry.targets.push(el);
      }
      disconnect() {}
    },
  );
  // happy-dom has no 2D canvas; the textures drawn on one (the arrowheads' matcap, the stars') only need it to answer.
  const gradient = { addColorStop() {} };
  HTMLCanvasElement.prototype.getContext = (() => ({ createLinearGradient: () => gradient, createRadialGradient: () => gradient, fillRect() {} })) as never;
  vi.mocked(recheckHolds).mockClear();
  vi.mocked(placeVelocityLabels).mockClear();
});

afterEach(() => {
  try {
    for (const scene of mounted) scene.dispose();
  } finally {
    HTMLCanvasElement.prototype.getContext = getContext;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  }
});

function element(rect: ScreenRect): HTMLElement {
  const el = document.createElement("div");
  el.getBoundingClientRect = () => ({ ...rect, x: rect.left, y: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top, toJSON() {} });
  return el;
}

/** Builds the scene on `view`, fitted Face-on (the View button Heliocentric presses), with its labels measured; no frame has run yet. */
function mount(view: ViewState = AT_REST): Mounted {
  const container = element({ left: 0, top: 0, right: PAGE.width, bottom: PAGE.height });
  Object.defineProperty(container, "clientWidth", { value: PAGE.width });
  Object.defineProperty(container, "clientHeight", { value: PAGE.height });
  document.body.appendChild(container);
  const bodyLabels = { sun: document.createElement("div"), earth: document.createElement("div") };
  const labels = Object.fromEntries(VELOCITY_IDS.map((id) => [id, document.createElement("div")])) as unknown as Record<VelocityId, HTMLElement>;
  const told: [number, number][] = [];
  const scene = new OrbitScene(container, bodyLabels, view, {
    bottomBar: element(BAR),
    obstacles: [element(INFO_PANEL), element(HELP_BUTTON)],
    velocityLabels: labels,
    onVelocitiesDrawn: (drawn, shown) => told.push([drawn, shown]),
  });
  mounted.push(scene);
  const inside = scene as unknown as SceneInside;
  let now = 1000;
  let current = view;
  const m: Mounted = {
    scene,
    inside,
    labels,
    bodyLabels,
    told,
    step(n = 1) {
      for (let i = 0; i < n; i++) {
        now += FRAME_MS;
        const frame = frameQueue.shift()!;
        frameQueue.length = 0;
        frame(now);
      }
    },
    update(change) {
      current = { ...current, ...change };
      scene.update(current);
    },
    measure(sizes = {}) {
      const velocityEls = new Set<Element>(Object.values(labels));
      const labelObserver = observers.find((o) => o.targets.some((el) => velocityEls.has(el)))!;
      const size = (el: Element) => {
        const id = (Object.entries(bodyLabels).find(([, e]) => e === el) ?? Object.entries(labels).find(([, e]) => e === el))?.[0];
        return (id === undefined ? undefined : sizes[id]) ?? (velocityEls.has(el) ? VELOCITY_LABEL : BODY_LABEL);
      };
      const entries = labelObserver.targets.map((target) => {
        const { width, height } = size(target);
        return { target, borderBoxSize: [{ inlineSize: width, blockSize: height }] };
      });
      labelObserver.callback(entries as unknown as ResizeObserverEntry[], {} as ResizeObserver);
    },
    moveCamera(change) {
      inside.controls.place(change(inside.controls.placement()));
    },
  };
  m.measure();
  scene.fitCamera("faceOn");
  return m;
}

/** How much each arrow shows, by its label's id. */
function arrowFades(m: Mounted): Record<string, number> {
  return Object.fromEntries(m.inside.velocities.map((a, i) => [a.id, m.inside.velocityFade[i]]));
}

function opacities(m: Mounted): Record<string, string> {
  return Object.fromEntries(VELOCITY_IDS.map((id) => [id, m.labels[id].style.opacity]));
}

/** Each arrow's drawn opacity as a share of its full opacity, or 0 while its parts are hidden; one number an arrow, as its shaft and head always agree. */
function arrowsDrawn(m: Mounted): number[] {
  return m.inside.velocityMaterials.map((materials, i) => {
    const shares = materials.map(({ material, opacity }) => material.opacity / opacity);
    expect(Math.max(...shares) - Math.min(...shares)).toBeLessThan(1e-9);
    return m.inside.velocityParts[i].every((p) => p.visible) ? shares[0] : 0;
  });
}

/** Each arrow is drawn as much as it shows. */
function expectArrowsDrawnAsFaded(m: Mounted) {
  const drawn = arrowsDrawn(m);
  m.inside.velocityFade.forEach((fade, i) => expect(drawn[i]).toBeCloseTo(fade, 9));
}

/** Steps a second, past every fade. */
function settle(m: Mounted) {
  m.step(Math.ceil(1 / (FRAME_MS / 1000)));
}

describe("OrbitScene's velocity arrows and labels", () => {
  it("draws three of the four arrows named in Face-on at Heliocentric, which the other tests rely on", () => {
    const m = mount();
    settle(m);
    expect(Object.values(arrowFades(m)).sort()).toEqual([0, 1, 1, 1]);
    expect(m.told.at(-1)).toEqual([3, 4]);
  });

  describe("go straight to shown or hidden, with no fade", () => {
    it("after a rebuild: the arrows turned back on", () => {
      const m = mount();
      settle(m);
      m.update({ showVelocities: false });
      settle(m);
      m.update({ showVelocities: true });
      m.step();
      const fades = arrowFades(m);
      expect(Object.values(fades).sort()).toEqual([0, 1, 1, 1]);
      for (const id of VELOCITY_IDS) expect(m.labels[id].style.opacity).toBe(String(fades[id]));
      expectArrowsDrawnAsFaded(m);
    });

    it("after a fit, from where none was drawn", () => {
      const m = mount();
      settle(m);
      m.moveCamera((p) => ({ ...p, radius: p.radius * ZOOM_OUT }));
      settle(m);
      expect(Object.values(arrowFades(m))).toEqual([0, 0, 0, 0]);
      m.scene.fitCamera("faceOn");
      m.step();
      const fades = arrowFades(m);
      expect(Object.values(fades).sort()).toEqual([0, 1, 1, 1]);
      for (const id of VELOCITY_IDS) expect(m.labels[id].style.opacity).toBe(String(fades[id]));
    });

    it("after a fit during playback, rather than waiting for the camera to settle", () => {
      const m = mount({ ...AT_REST, isPlaying: true });
      m.moveCamera((p) => ({ ...p, radius: p.radius * ZOOM_OUT }));
      settle(m);
      expect(Object.values(opacities(m))).toEqual(["0", "0", "0", "0"]);
      m.scene.fitCamera("faceOn");
      m.step();
      const shown = Object.values(opacities(m));
      expect(shown.every((o) => o === "0" || o === "1")).toBe(true);
      expect(shown).toContain("1");
    });
  });

  it("fades each label with its arrow, leaving it where it was", () => {
    const m = mount();
    settle(m);
    const before = Object.fromEntries(VELOCITY_IDS.map((id) => [id, [m.labels[id].style.left, m.labels[id].style.top]]));
    // Zoomed out without a fit, every arrow is too short to draw, so each fades out with its label.
    m.moveCamera((p) => ({ ...p, radius: p.radius * ZOOM_OUT }));
    let midway = 0;
    for (let i = 0; i < Math.ceil(ARROW_FADE_OUT_SECONDS / (FRAME_MS / 1000)) + 1; i++) {
      m.step();
      const fades = arrowFades(m);
      expectArrowsDrawnAsFaded(m);
      for (const id of VELOCITY_IDS) {
        expect(m.labels[id].style.opacity).toBe(String(fades[id]));
        expect([m.labels[id].style.left, m.labels[id].style.top]).toEqual(before[id]);
        if (fades[id] > 0 && fades[id] < 1) midway++;
      }
    }
    expect(midway).toBeGreaterThan(0);
    expect(Object.values(arrowFades(m))).toEqual([0, 0, 0, 0]);
  });

  it("hides the labels at once when the arrows are turned off", () => {
    const m = mount();
    settle(m);
    m.update({ showVelocities: false });
    m.step();
    expect(Object.values(opacities(m))).toEqual(["0", "0", "0", "0"]);
  });

  describe("tells the page how many arrows are drawn", () => {
    it("only when the count or the total changes", () => {
      const m = mount();
      settle(m);
      expect(m.told).toEqual([[3, 4]]);
      m.update({ showVelocities: false });
      m.step();
      expect(m.told.at(-1)).toEqual([0, 0]);
      settle(m);
      expect(m.told).toHaveLength(2);
    });

    it("when only the total changes: the arrows turned off or on with none drawn", () => {
      const m = mount();
      settle(m);
      m.moveCamera((p) => ({ ...p, radius: p.radius * ZOOM_OUT }));
      settle(m);
      expect(m.told.at(-1)).toEqual([0, 4]);
      m.update({ showVelocities: false });
      m.step();
      expect(m.told.at(-1)).toEqual([0, 0]);
      m.update({ showVelocities: true });
      m.step();
      expect(m.told.at(-1)).toEqual([0, 4]);
    });

    it("at once while paused", () => {
      const m = mount();
      settle(m);
      m.moveCamera((p) => ({ ...p, radius: p.radius * ZOOM_OUT }));
      m.step();
      expect(m.told.at(-1)).toEqual([0, 4]);
    });

    it("while playing, once a new count has stood a moment", () => {
      const m = mount({ ...AT_REST, isPlaying: true });
      settle(m);
      const count = m.told.at(-1)![0];
      expect(count).toBeGreaterThan(0);
      const calls = m.told.length;
      m.moveCamera((p) => ({ ...p, radius: p.radius * ZOOM_OUT }));
      m.step();
      expect(m.told).toHaveLength(calls);
      m.step(Math.ceil(COUNT_STEADY_SECONDS / (FRAME_MS / 1000)) + 1);
      expect(m.told.at(-1)).toEqual([0, 4]);
      // A fit is told at once, as is a new total.
      m.scene.fitCamera("faceOn");
      m.step();
      expect(m.told.at(-1)![0]).toBeGreaterThan(0);
      m.update({ showVelocities: false });
      m.step();
      expect(m.told.at(-1)).toEqual([0, 0]);
    });
  });

  describe("checks the labels shown against what's ahead as playback starts", () => {
    /** The spot each label held as `recheckHolds` was called (-1 for none), a list a call. */
    async function watchRechecks(): Promise<number[][]> {
      const { recheckHolds: actual } = await vi.importActual<typeof import("../velocityLabels")>("../velocityLabels");
      const calls: number[][] = [];
      vi.mocked(recheckHolds).mockImplementation((holds) => {
        calls.push(holds.map((h) => h.ring));
        actual(holds);
      });
      return calls;
    }

    it("each label shown while paused, as Play is pressed", async () => {
      const calls = await watchRechecks();
      const m = mount();
      settle(m);
      expect(calls).toEqual([]);
      m.update({ isPlaying: true });
      m.step();
      expect(calls).toHaveLength(1);
      expect(calls[0].filter((ring) => ring >= 0)).toHaveLength(3);
    });

    // The arrows come back only through a rebuild, which leaves no label holding a spot, so the recheck here has
    // nothing to check today: the test is that the watch keeps up while the arrows are off, so Play isn't missed.
    it("keeps watching playback while the arrows are off, so Play in the frame they come back still counts", async () => {
      const calls = await watchRechecks();
      const m = mount({ ...AT_REST, isPlaying: true });
      settle(m);
      m.update({ showVelocities: false });
      m.step();
      m.update({ isPlaying: false });
      m.step();
      calls.length = 0;
      m.update({ isPlaying: true, showVelocities: true });
      m.step();
      expect(calls).toHaveLength(1);
    });
  });

  it("shows no new label while the camera moves during playback, and shows them once it has held still", () => {
    const m = mount({ ...AT_REST, isPlaying: true });
    m.step();
    const fit = m.inside.controls.placement();
    m.moveCamera((p) => ({ ...p, radius: p.radius * ZOOM_OUT }));
    settle(m);
    expect(Object.values(opacities(m))).toEqual(["0", "0", "0", "0"]);
    // Zooms back in, a little every frame, as a held key does.
    const frames = 30;
    for (let i = 1; i <= frames; i++) {
      m.moveCamera((p) => ({ ...p, radius: fit.radius * ZOOM_OUT ** (1 - i / frames) }));
      m.step();
      expect(Object.values(opacities(m))).toEqual(["0", "0", "0", "0"]);
    }
    m.step(Math.ceil(CAMERA_SETTLE_SECONDS / (FRAME_MS / 1000)) + 30);
    expect(Object.values(opacities(m)).some((o) => o === "1")).toBe(true);
  });

  it("lets an arrowhead show through a body label that's faded, though no velocity label goes over it", () => {
    // Earth's label, made wide, overlaps the Sun's and fades it.
    const m = mount();
    m.measure({ earth: { width: 600, height: 300 }, sun: { width: 600, height: 300 } });
    settle(m);
    expect(m.bodyLabels.sun.style.opacity).toBe("0.2");
    expect(m.bodyLabels.earth.style.opacity).toBe("1");
    const { covering, obstacles } = vi.mocked(placeVelocityLabels).mock.lastCall![3];
    const centres = (boxes: readonly ScreenRect[] = []) => boxes.map((r) => `${Math.round((r.left + r.right) / 2)},${Math.round((r.top + r.bottom) / 2)}`);
    const at = (el: HTMLElement) => `${Math.round(parseFloat(el.style.left))},${Math.round(parseFloat(el.style.top))}`;
    // Both labels keep the velocity labels off them; only Earth's hides an arrowhead under it.
    expect(centres(obstacles)).toEqual(expect.arrayContaining([at(m.bodyLabels.sun), at(m.bodyLabels.earth)]));
    expect(centres(covering)).toEqual([at(m.bodyLabels.earth)]);
  });

  describe("gives the look-ahead the scene as it is each frame", () => {
    it("the phase, as playback moves it", () => {
      // Its `sunX` is left out: the arrows are drawn only with the Sun at rest, where it doesn't move.
      const seen: { phase: number }[] = [];
      const fill = LabelsAhead.prototype.fill;
      vi.spyOn(LabelsAhead.prototype, "fill").mockImplementation(function (this: LabelsAhead, scene: AheadScene, rate: number) {
        seen.push({ phase: scene.phase });
        return fill.call(this, scene, rate);
      });
      const m = mount({ ...AT_REST, isPlaying: true });
      for (let i = 0; i < 5; i++) {
        m.step();
        expect(seen.at(-1)?.phase).toBe(m.inside.phase);
      }
      expect(new Set(seen.map((s) => s.phase)).size).toBe(seen.length);
    });

    it("the orbits and view, after the sky turns", () => {
      const seen: { orbits: unknown; view: ViewState }[] = [];
      const fill = LabelsAhead.prototype.fill;
      vi.spyOn(LabelsAhead.prototype, "fill").mockImplementation(function (this: LabelsAhead, scene: AheadScene, rate: number) {
        seen.push({ orbits: scene.orbits, view: scene.view });
        return fill.call(this, scene, rate);
      });
      const m = mount({ ...AT_REST, isPlaying: true });
      m.step();
      const before = m.inside.orbits;
      m.update({ skyFrame: "galactic" });
      m.step();
      expect(m.inside.orbits).not.toBe(before);
      expect(seen.at(-1)?.orbits).toBe(m.inside.orbits);
      expect(seen.at(-1)?.view).toBe(m.inside.view);
    });
  });
});
