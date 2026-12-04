import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { ARROWHEAD_RADIUS, dotColor, TRUE_SIZE_DOT_RADIUS_PX } from "../bodies";

/** A curve defined by a function of t in [0, 1]. */
export class ParametricCurve extends THREE.Curve<THREE.Vector3> {
  constructor(private readonly fn: (t: number, target: THREE.Vector3) => THREE.Vector3) {
    super();
  }

  override getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    return this.fn(t, target);
  }
}

export function makeLine(points: THREE.Vector3[], color: number, opacity = 1, dashed = false): THREE.Line {
  const geo = new THREE.BufferGeometry().setFromPoints(points);
  const transparent = opacity < 1;
  const mat = dashed
    ? new THREE.LineDashedMaterial({ color, dashSize: 0.5, gapSize: 0.35, transparent, opacity })
    : new THREE.LineBasicMaterial({ color, transparent, opacity });
  const line = new THREE.Line(geo, mat);
  if (dashed) line.computeLineDistances();
  return line;
}

/**
 * A solid line through `segments + 1` points of the curve, `widthPx` CSS
 * pixels wide however far it is from the camera. `resolution` is the canvas
 * size in CSS pixels; update it with `setLineResolution` when the canvas resizes.
 * `shade`, when given, multiplies the colour at each point (0 to 1), blending
 * along a segment whose ends differ.
 */
export function makeCurveLine(
  curve: THREE.Curve<THREE.Vector3>,
  segments: number,
  color: number,
  widthPx: number,
  resolution: THREE.Vector2,
  opacity = 1,
  shade?: (t: number) => number,
): Line2 {
  const points = curve.getPoints(segments);
  const positions = new Float32Array(points.length * 3);
  points.forEach((p, i) => p.toArray(positions, i * 3));
  const geo = new LineGeometry().setPositions(positions);
  if (shade) {
    const shades = new Float32Array(points.length * 3);
    for (let i = 0; i <= segments; i++) shades.fill(shade(i / segments), i * 3, i * 3 + 3);
    geo.setColors(shades);
  }
  const transparent = opacity < 1;
  const mat = new LineMaterial({ color, linewidth: widthPx, resolution, transparent, opacity, vertexColors: shade !== undefined });
  return new Line2(geo, mat);
}

export function setLineResolution(root: THREE.Object3D, resolution: THREE.Vector2) {
  root.traverse((obj) => {
    const material = (obj as THREE.Mesh).material;
    if (material instanceof LineMaterial) material.resolution = resolution;
  });
}

/**
 * A cone `size` long centred on `pos`, pointing along `dir`. Unlit by default;
 * `shaded` gives it flat facets, lighter toward the top left, so a cone seen
 * end-on still reads as one. The shading is a grey matcap rather than the
 * scene's lights, which would tint it (the rim light is blue) and change its hue.
 */
export function makeArrowHead(pos: THREE.Vector3, dir: THREE.Vector3, color: number, size = 0.42, shaded = false): THREE.Mesh {
  const material = shaded
    ? new THREE.MeshMatcapMaterial({ color, matcap: facetMatcap(), flatShading: true })
    : new THREE.MeshBasicMaterial({ color });
  const cone = new THREE.Mesh(new THREE.ConeGeometry(size * ARROWHEAD_RADIUS, size, shaded ? 12 : 16), material);
  cone.position.copy(pos);
  cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return cone;
}

let sharedFacetMatcap: THREE.CanvasTexture | null = null;

/** A neutral grey matcap, shared by every shaded arrowhead and never disposed: full brightness to the middle, 70% at the bottom right. */
function facetMatcap(): THREE.CanvasTexture {
  if (sharedFacetMatcap) return sharedFacetMatcap;
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  // Full brightness over the top-left half, where the facets facing the camera land, so they match the shaft.
  const gradient = ctx.createLinearGradient(0, 0, size, size);
  gradient.addColorStop(0.5, "rgb(255,255,255)");
  gradient.addColorStop(1, "rgb(179,179,179)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  sharedFacetMatcap = new THREE.CanvasTexture(canvas);
  return sharedFacetMatcap;
}

/**
 * A two-point line whose endpoints are rewritten every frame. It carries its
 * own dash distances so `setTether` needn't call `computeLineDistances()`,
 * which allocates a new attribute on every call.
 */
export function makeTether(material: THREE.LineBasicMaterial | THREE.LineDashedMaterial): THREE.Line {
  const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  geo.setAttribute("lineDistance", new THREE.Float32BufferAttribute([0, 0], 1));
  const line = new THREE.Line(geo, material);
  // Its bounding sphere is computed once and goes stale as the endpoints move.
  line.frustumCulled = false;
  return line;
}

export function setTether(line: THREE.Line, ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  const attr = line.geometry.attributes.position as THREE.BufferAttribute;
  const a = attr.array as Float32Array;
  a[0] = ax;
  a[1] = ay;
  a[2] = az;
  a[3] = bx;
  a[4] = by;
  a[5] = bz;
  attr.needsUpdate = true;
  const distances = line.geometry.attributes.lineDistance as THREE.BufferAttribute;
  distances.setX(1, Math.hypot(bx - ax, by - ay, bz - az));
  distances.needsUpdate = true;
}

/** The ecliptic's disc and its circle on the sky share this colour, so they read as one plane. */
export const ECLIPTIC_COLOR = 0xc084fc;
/** The ecliptic's circle on the sky. */
export const ECLIPTIC_LINE_WIDTH_PX = 1.25;
export const ECLIPTIC_LINE_OPACITY = 0.35;

/**
 * Stencil bits, one per use, so they don't interfere: where `makeSunMask` marks
 * the Sun, and where the ecliptic's circle on the sky has already drawn this frame.
 */
const SUN_STENCIL = 1;
export const SKY_LINE_STENCIL = 2;

/**
 * Makes a see-through line draw each pixel once. Its segments overlap at the
 * joints, which a faint line would otherwise show as beads, read as dots.
 */
export function drawOnce(line: Line2, bit: number) {
  Object.assign(line.material, {
    stencilWrite: true,
    stencilRef: bit,
    stencilFuncMask: bit,
    stencilWriteMask: bit,
    stencilFunc: THREE.NotEqualStencilFunc,
    stencilZPass: THREE.ReplaceStencilOp,
  });
}

/**
 * An invisible sphere that marks the Sun in the stencil buffer, so the
 * ecliptic's disc can stop at the Sun's edge instead of tinting part of the
 * Sun. The renderer needs a stencil buffer.
 */
export function makeSunMask(radius: number): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.SphereGeometry(radius, 32, 32),
    new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      depthTest: false,
      stencilWrite: true,
      stencilRef: SUN_STENCIL,
      stencilWriteMask: SUN_STENCIL,
      stencilFunc: THREE.AlwaysStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    }),
  );
}

/**
 * A faint disc of radius `radius` centred on `centre`, across `normal`, with no
 * rim, which would read as one more orbit. It doesn't write depth and is drawn
 * before the other see-through objects, so it never hides a path, whichever
 * side it's on; and it's left out wherever `makeSunMask` marked the Sun.
 */
export function makeEclipticDisc(centre: THREE.Vector3, normal: THREE.Vector3, radius: number): THREE.Mesh {
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 128),
    new THREE.MeshBasicMaterial({
      color: ECLIPTIC_COLOR,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.08,
      depthWrite: false,
      // Turns on the stencil test; the fill itself leaves the stencil as it is.
      stencilWrite: true,
      stencilRef: SUN_STENCIL,
      stencilFuncMask: SUN_STENCIL,
      stencilFunc: THREE.NotEqualStencilFunc,
    }),
  );
  disc.renderOrder = -1;
  disc.position.copy(centre);
  // CircleGeometry lies across +z.
  disc.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal.clone().normalize());
  return disc;
}

/** A white disc that fades out at its edge, so points draw as round stars instead of squares. */
export function roundStarTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.45, "rgba(255,255,255,1)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  // Stars are a few pixels across: mipmaps would average the disc into a faint smudge.
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  return texture;
}

/** How wide the dark ring round a body's dot is, in CSS pixels. */
export const DOT_RING_PX = 1;

/**
 * A body's dot in True Sizes: a point at its centre, the same size on screen
 * however far away, unlit and lighter than the body's `color`, in a ring of
 * `ringColor` (the background's) that breaks the body's own path, which is as
 * wide as the dot and ends on it. Both are drawn over everything; hidden until
 * the scene shows it.
 */
export function makeBodyDot(color: number, ringColor: number): THREE.Points {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0], 3));
  const point = (color: number, size: number, renderOrder: number) => {
    const p = new THREE.Points(geometry, new THREE.PointsMaterial({ color, size, sizeAttenuation: false, fog: false, depthTest: false, transparent: true }));
    p.renderOrder = renderOrder;
    return p;
  };
  const dot = point(dotColor(color), 2 * TRUE_SIZE_DOT_RADIUS_PX, 3);
  dot.add(point(ringColor, 2 * (TRUE_SIZE_DOT_RADIUS_PX + DOT_RING_PX), 2));
  dot.visible = false;
  return dot;
}

/** Frees the GPU resources of an object and everything under it. */
export function disposeTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
    for (const m of Array.isArray(material) ? material : material ? [material] : []) {
      (m as THREE.Material & { map?: THREE.Texture | null }).map?.dispose();
      m.dispose();
    }
  });
}
