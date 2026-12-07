import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import {
  dotColor,
  labelCentreY,
  EARTH_SPHERE_RADIUS,
  EARTH_TRUE_RADIUS,
  SUN_SPHERE_RADIUS,
  SUN_TRUE_RADIUS,
  TRUE_SIZE_DOT_RADIUS_PX,
  TRUE_SIZE_LABEL_GAP_PX,
} from "../bodies";
import type { ScreenRect } from "../labelLayout";
import { disposeTree, DOT_RING_PX, makeBodyDot } from "./geometry";
import { drawEnlarged, drawTrueSize, radiusOnScreen } from "./trueSize";

const HEIGHT = 900;
const BACKGROUND = 0x050811;

/** A camera `distance` from the origin, looking at it down −z, as the scene's is: 45° tall. */
function cameraAt(distance: number): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(45, 1.6, 0.1, 5000);
  camera.position.set(0, 0, distance);
  camera.updateMatrixWorld();
  return camera;
}
/** Pixels on screen per world unit at `distance`, in a view `HEIGHT` tall. */
const pxPerUnit = (distance: number) => HEIGHT / (2 * distance * Math.tan((45 * Math.PI) / 360));

function body(at: [number, number, number] = [0, 0, 0]) {
  const group = new THREE.Group();
  group.position.set(...at);
  return { group, dot: makeBodyDot(0x38bdf8, BACKGROUND) };
}

describe("radiusOnScreen", () => {
  it("in a view 1 tall gives the share of the view's height a radius covers, the same whatever the view's height: what playback's cap goes by", () => {
    const at = new THREE.Vector3(3, -2, 0);
    const share = radiusOnScreen(cameraAt(20), 1, at, 1);
    expect(share).toBeCloseTo(1 / (40 * Math.tan((45 * Math.PI) / 360)), 12);
    for (const height of [600, 1440]) expect(radiusOnScreen(cameraAt(20), height, at, 1) / height).toBeCloseTo(share, 12);
    expect(radiusOnScreen(cameraAt(20), 1, new THREE.Vector3(0, 0, 25), 1)).toBe(0);
  });

  it("is the sphere's radius in pixels at its depth, and 0 behind the camera", () => {
    expect(radiusOnScreen(cameraAt(20), HEIGHT, new THREE.Vector3(), 0.4)).toBeCloseTo(0.4 * pxPerUnit(20), 9);
    expect(radiusOnScreen(cameraAt(20), HEIGHT, new THREE.Vector3(3, -2, 0), 0.4)).toBeCloseTo(0.4 * pxPerUnit(20), 9);
    expect(radiusOnScreen(cameraAt(20), HEIGHT, new THREE.Vector3(0, 0, 25), 0.4)).toBe(0);
  });
});

describe("drawTrueSize", () => {
  it("shows the dot in a far body's place, where its sphere would be under a pixel", () => {
    const { group, dot } = body([1.5, -2, 0.5]);
    const px = drawTrueSize(cameraAt(20), HEIGHT, group, dot, EARTH_TRUE_RADIUS, EARTH_SPHERE_RADIUS);
    expect(px).toBeCloseTo(EARTH_TRUE_RADIUS * pxPerUnit(19.5), 9);
    expect(px).toBeLessThan(TRUE_SIZE_DOT_RADIUS_PX);
    expect([group.visible, dot.visible]).toEqual([false, true]);
    expect(dot.position.toArray()).toEqual([1.5, -2, 0.5]);
  });

  it("draws the sphere, scaled from the radius it was built at to its true one, once that's a pixel or more", () => {
    const { group, dot } = body();
    // The Sun from the closest the camera gets to its target.
    const px = drawTrueSize(cameraAt(6), HEIGHT, group, dot, SUN_TRUE_RADIUS, SUN_SPHERE_RADIUS);
    expect(px).toBeGreaterThan(TRUE_SIZE_DOT_RADIUS_PX);
    expect([group.visible, dot.visible]).toEqual([true, false]);
    expect(group.scale.toArray()).toEqual(Array(3).fill(SUN_TRUE_RADIUS / SUN_SPHERE_RADIUS));
    expect(group.scale.x).toBeLessThan(1 / 25);
  });

  it("shows the dot, to be clipped, for a body behind the camera", () => {
    const { group, dot } = body([0, 0, 30]);
    expect(drawTrueSize(cameraAt(20), HEIGHT, group, dot, SUN_TRUE_RADIUS, SUN_SPHERE_RADIUS)).toBe(0);
    expect([group.visible, dot.visible]).toEqual([false, true]);
  });
});

describe("drawEnlarged", () => {
  it.each([1, 3.2])("puts a body back as built, %s times over, after True Sizes drew it as a dot or shrunk", (scale) => {
    for (const distance of [20, 6]) {
      const { group, dot } = body();
      drawTrueSize(cameraAt(distance), HEIGHT, group, dot, SUN_TRUE_RADIUS, SUN_SPHERE_RADIUS);
      drawEnlarged(group, dot, scale);
      expect([group.visible, dot.visible]).toEqual([true, false]);
      expect(group.scale.toArray()).toEqual([scale, scale, scale]);
    }
  });
});

describe("labelCentreY", () => {
  const AREA: ScreenRect = { left: 12, top: 12, right: 1428, bottom: 760 };
  const PANEL: ScreenRect = { left: 12, top: 12, right: 232, bottom: 92 };
  const label = { x: 700, width: 90, height: 26 };
  const edgeGap = (bodyY: number, radiusPx: number, y: number) => Math.abs(y - bodyY) - label.height / 2 - Math.max(radiusPx, TRUE_SIZE_DOT_RADIUS_PX);

  it("puts a label above its body, and the Sun's below, the gap from the body's edge", () => {
    const above = labelCentreY(400, 0.05, label, 1, AREA, [PANEL]);
    const below = labelCentreY(400, 2.5, label, -1, AREA, [PANEL]);
    expect(above).toBeLessThan(400);
    expect(below).toBeGreaterThan(400);
    expect(edgeGap(400, 0.05, above)).toBeCloseTo(TRUE_SIZE_LABEL_GAP_PX, 9);
    expect(edgeGap(400, 2.5, below)).toBeCloseTo(TRUE_SIZE_LABEL_GAP_PX, 9);
  });

  it("goes on the other side when its own would put it under a panel, off the top of the view or under the bar", () => {
    // Under the info panel: a dot just below the panel's bottom edge.
    const underPanel = labelCentreY(100, 0.05, { ...label, x: 150 }, 1, AREA, [PANEL]);
    expect(underPanel).toBeGreaterThan(100);
    expect(edgeGap(100, 0.05, underPanel)).toBeCloseTo(TRUE_SIZE_LABEL_GAP_PX, 9);
    // Beside the panel, the same dot's label has room above.
    expect(labelCentreY(100, 0.05, label, 1, AREA, [PANEL])).toBeLessThan(100);
    expect(labelCentreY(20, 0.05, label, 1, AREA, [])).toBeGreaterThan(20);
    expect(labelCentreY(750, 0.05, label, -1, AREA, [])).toBeLessThan(750);
  });

  it("stays on its own side when the other is no better", () => {
    const squeezed: ScreenRect = { ...AREA, top: 390, bottom: 410 };
    expect(labelCentreY(400, 0.05, label, 1, squeezed, [])).toBeLessThan(400);
    expect(labelCentreY(400, 0.05, label, -1, squeezed, [])).toBeGreaterThan(400);
  });
});

describe("makeBodyDot", () => {
  const dot = makeBodyDot(0x6366f1, BACKGROUND);
  const ring = dot.children[0] as THREE.Points;
  const material = (p: THREE.Points) => p.material as THREE.PointsMaterial;

  it("is a point 2 px across in the body's lighter shade, the same size however far away, hidden until shown", () => {
    expect(dot.visible).toBe(false);
    expect(material(dot).size).toBe(2 * TRUE_SIZE_DOT_RADIUS_PX);
    expect(material(dot).size).toBe(2);
    expect(material(dot).sizeAttenuation).toBe(false);
    expect(material(dot).color.getHex()).toBe(dotColor(0x6366f1));
  });

  it("sits in a ring of the background's colour a pixel wide, drawn under it and over everything else", () => {
    expect(dot.children).toHaveLength(1);
    expect(material(ring).color.getHex()).toBe(BACKGROUND);
    expect(material(ring).size - material(dot).size).toBe(2 * DOT_RING_PX);
    expect(material(ring).sizeAttenuation).toBe(false);
    // The velocity arrows are drawn at 1, the paths and bodies at 0.
    expect(ring.renderOrder).toBeGreaterThan(1);
    expect(dot.renderOrder).toBeGreaterThan(ring.renderOrder);
    for (const p of [dot, ring]) expect([material(p).depthTest, material(p).transparent, material(p).fog]).toEqual([false, true, false]);
  });

  it("is freed with the scene", () => {
    const scene = new THREE.Group().add(dot);
    const disposed = [dot.geometry, material(dot), material(ring)].map((r) => vi.spyOn(r, "dispose"));
    disposeTree(scene);
    for (const spy of disposed) expect(spy).toHaveBeenCalled();
  });
});
