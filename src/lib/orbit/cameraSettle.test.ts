import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CAMERA_SETTLE_SECONDS, CameraSettle } from "./cameraSettle";

const DT = 1 / 60;
const FRAMES = Math.ceil(CAMERA_SETTLE_SECONDS / DT);

function setup() {
  const camera = new THREE.PerspectiveCamera(45, 1440 / 900, 0.1, 30000);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld();
  const settle = new CameraSettle();
  const size = { width: 1440, height: 900 };
  const frame = (placed = false) => {
    camera.updateMatrixWorld();
    return settle.update(camera.matrixWorld.elements, camera.projectionMatrix.elements, size.width, size.height, DT, placed);
  };
  const untilStill = () => {
    for (let k = 0; k < FRAMES + 1; k++) frame();
    expect(frame()).toBe(true);
  };
  return { camera, size, frame, untilStill };
}

describe("CameraSettle", () => {
  it("is still only once the camera has held still CAMERA_SETTLE_SECONDS", () => {
    const { frame } = setup();
    expect(frame()).toBe(false);
    for (let k = 1; k < FRAMES; k++) expect(frame()).toBe(false);
    expect(frame()).toBe(true);
    expect(frame()).toBe(true);
  });

  it("isn't still through a drag that leaves frames with no movement in them", () => {
    const { camera, frame, untilStill } = setup();
    untilStill();
    for (let k = 0; k <= 60; k++) {
      // The mouse moves every fourth frame, the last of them included.
      if (k % 4 === 0) camera.position.x += 0.01;
      expect(frame()).toBe(false);
    }
    for (let k = 1; k < FRAMES; k++) expect(frame()).toBe(false);
    expect(frame()).toBe(true);
  });

  it("starts over when the camera turns, zooms through its projection, or the canvas is resized", () => {
    const { camera, size, frame, untilStill } = setup();
    untilStill();
    camera.rotation.y += 0.01;
    expect(frame()).toBe(false);
    untilStill();
    camera.setViewOffset(1440, 900, 0, 40, 1440, 900);
    expect(frame()).toBe(false);
    untilStill();
    size.height = 800;
    expect(frame()).toBe(false);
    untilStill();
    size.width = 1200;
    expect(frame()).toBe(false);
  });

  it("is still at once where a fit has placed the camera, and stays so", () => {
    const { camera, frame, untilStill } = setup();
    untilStill();
    camera.position.set(3, 4, 12);
    expect(frame(true)).toBe(true);
    expect(frame()).toBe(true);
  });
});
