import * as THREE from "three";
import {
  ECLIPTIC,
  FAINTEST_MAGNITUDE,
  STAR_SIZE_GROUPS,
  skyAxes,
  starColor,
  type Sky,
  starIntensity,
  type StarCatalog,
} from "../sky";
import { sunAtRest, type ViewState } from "../view";
import type { Line2 } from "three/examples/jsm/lines/Line2.js";
import type { Vec3 } from "../cameraFit";
import {
  ECLIPTIC_COLOR,
  ECLIPTIC_LINE_OPACITY,
  ECLIPTIC_LINE_WIDTH_PX,
  ParametricCurve,
  SKY_LINE_STENCIL,
  drawOnce,
  makeCurveLine,
  roundStarTexture,
} from "./geometry";

/** Inside the camera's far plane. The sky is drawn before the scene, in its own pass, so this doesn't decide what it hides. */
export const SKY_RADIUS = 10000;

/**
 * The real naked-eye sky, turned so the scene's x axis (the Sun's path) points
 * at the chosen frame's apex. It's centred on the camera every frame, so the
 * stars sit at infinity: no parallax, and no zooming out past them.
 */
export class SkyField {
  readonly group = new THREE.Group();
  /**
   * The ecliptic's great circle, drawn faintly under the stars, only with the Sun
   * at rest (see `showFor`). A fat line, so it keeps its width on high-density
   * screens; its width needs the canvas size, which `setLineResolution` gives it on resize.
   */
  readonly ecliptic: Line2;
  /** Made with the first points, since it needs a canvas. */
  private texture: THREE.Texture | null = null;
  private readonly rotation = new THREE.Matrix4();

  constructor() {
    const { u, v } = ECLIPTIC;
    const circle = new ParametricCurve((t, target) => {
      const a = t * Math.PI * 2;
      return target.set(...([0, 1, 2].map((k) => (Math.cos(a) * u[k] + Math.sin(a) * v[k]) * SKY_RADIUS) as Vec3));
    });
    this.ecliptic = makeCurveLine(circle, 720, ECLIPTIC_COLOR, ECLIPTIC_LINE_WIDTH_PX, new THREE.Vector2(1, 1), ECLIPTIC_LINE_OPACITY);
    this.ecliptic.material.depthWrite = false;
    drawOnce(this.ecliptic, SKY_LINE_STENCIL);
    // Drawn first, so every star lies on top of it.
    this.ecliptic.renderOrder = -1;
    this.ecliptic.frustumCulled = false;
    this.ecliptic.visible = false;
    this.group.add(this.ecliptic);
  }

  /**
   * Shows the ecliptic's circle only with the Sun at rest, beside the disc. While
   * the Sun moves, the circle, fixed on the sky, would seem to mark a place along its path.
   */
  showFor(view: Pick<ViewState, "pitchAU">) {
    this.ecliptic.visible = sunAtRest(view.pitchAU);
  }

  /** Dims the ecliptic's circle by `fade`, from 0 (gone) to 1 (as usual), for the intro to fade it out before the Sun moves. */
  fadeEcliptic(fade: number) {
    this.ecliptic.material.opacity = ECLIPTIC_LINE_OPACITY * fade;
  }

  /** Builds the points, one set per drawn size. Called once the catalogue has loaded. */
  setCatalog(catalog: StarCatalog) {
    this.texture ??= roundStarTexture();
    let start = 0;
    for (const { brighterThan, sizePx } of STAR_SIZE_GROUPS) {
      let end = start;
      // The catalogue is sorted brightest first.
      while (end < catalog.count && catalog.magnitudes[end] < brighterThan && catalog.magnitudes[end] <= FAINTEST_MAGNITUDE) {
        end++;
      }
      if (end > start) this.group.add(this.makePoints(catalog, start, end, sizePx));
      start = end;
    }
  }

  /** Turns the sky so the scene's x axis points at `sky`'s apex. */
  setFrame(sky: Sky) {
    const [x, y, z] = skyAxes(sky);
    // Rows are the scene's axes in galactic coordinates, so this maps galactic directions into the scene.
    this.rotation.set(...x, 0, ...y, 0, ...z, 0, 0, 0, 0, 1);
    this.group.setRotationFromMatrix(this.rotation);
  }

  followCamera(camera: THREE.Camera) {
    this.group.position.copy(camera.position);
  }

  private makePoints(catalog: StarCatalog, start: number, end: number, sizePx: number): THREE.Points {
    const n = end - start;
    const positions = new Float32Array(n * 3);
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const star = start + i;
      const tint = starColor(catalog.colors[star]);
      const intensity = starIntensity(catalog.magnitudes[star]);
      for (let k = 0; k < 3; k++) {
        positions[i * 3 + k] = catalog.directions[star * 3 + k] * SKY_RADIUS;
        colors[i * 3 + k] = tint[k] * intensity;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        size: sizePx,
        sizeAttenuation: false,
        map: this.texture,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        // Brightness comes from the magnitudes alone.
        fog: false,
      }),
    );
    // The camera is always at the centre, so the points are never all out of view.
    points.frustumCulled = false;
    return points;
  }
}
