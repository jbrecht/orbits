import * as THREE from "three";
import { drawnAsDot } from "../bodies";

const temp = new THREE.Vector3();

/** A sphere's radius on screen, in CSS pixels, centred on `at` in a view `heightPx` tall; 0 when it's behind the camera. The camera's matrices must be current. */
export function radiusOnScreen(camera: THREE.PerspectiveCamera, heightPx: number, at: THREE.Vector3, radius: number): number {
  const depth = -temp.copy(at).applyMatrix4(camera.matrixWorldInverse).z;
  return depth > 0 ? (radius * camera.projectionMatrix.elements[5] * heightPx) / 2 / depth : 0;
}

/** Draws a body as built, `scale` times over, without its dot: how it's drawn outside True Sizes. */
export function drawEnlarged(group: THREE.Object3D, dot: THREE.Object3D, scale: number) {
  group.visible = true;
  group.scale.setScalar(scale);
  dot.visible = false;
}

/**
 * Draws a body, built `builtRadius` in radius and already in place, at its
 * true `radius`, or as its dot where that would be under a pixel on screen.
 * Returns its true radius on screen in CSS pixels; 0 behind the camera.
 */
export function drawTrueSize(
  camera: THREE.PerspectiveCamera,
  heightPx: number,
  group: THREE.Object3D,
  dot: THREE.Object3D,
  radius: number,
  builtRadius: number,
): number {
  const radiusPx = radiusOnScreen(camera, heightPx, group.position, radius);
  const asDot = drawnAsDot(radiusPx);
  group.visible = !asDot;
  group.scale.setScalar(radius / builtRadius);
  dot.visible = asDot;
  dot.position.copy(group.position);
  return radiusPx;
}
