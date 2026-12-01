import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { topPanels, viewBand, viewInsets } from "./viewBand";

const INFO = { left: 20, top: 20, right: 379, bottom: 147 };
const HELP = { left: 1224, top: 20, right: 1260, bottom: 56 };

describe("viewInsets", () => {
  it("takes the bar's top and the lowest bottom of the panels in the top quarter", () => {
    expect(viewInsets(720, 531, [INFO, HELP])).toEqual({ top: 147, bottom: 189 });
  });

  it("counts as panels at the top only those that start in the top quarter", () => {
    const low = { left: 0, top: 200, right: 100, bottom: 300 };
    expect(topPanels(720, [INFO, low, HELP])).toEqual([INFO, HELP]);
  });

  it("ignores panels that start below the top quarter, and a missing bar", () => {
    expect(viewInsets(720, null, [{ left: 0, top: 200, right: 100, bottom: 300 }])).toEqual({ top: 0, bottom: 0 });
  });

  it("keeps the bar to half the view and the panels to a third of what the bar leaves", () => {
    expect(viewInsets(400, 100, [{ left: 0, top: 0, right: 100, bottom: 150 }])).toEqual({ top: 200 / 3, bottom: 200 });
  });
});

describe("viewBand", () => {
  const insets = { top: 147, bottom: 189 };

  it("fills the height above the bar, or only the band below the panels too", () => {
    expect(viewBand(720, insets, false)).toEqual({ visibleFraction: 531 / 720, topFraction: 0, shift: 94.5 });
    expect(viewBand(720, insets, true)).toEqual({ visibleFraction: 384 / 720, topFraction: 147 / 720, shift: 21 });
  });

  it.each([false, true])("puts the camera's line of sight at the band's middle once the view is shifted (below panels: %s)", (belowPanels) => {
    const band = viewBand(720, insets, belowPanels);
    const camera = new THREE.PerspectiveCamera(45, 1280 / 720, 0.1, 100);
    camera.setViewOffset(1280, 720, 0, band.shift, 1280, 720);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const ndcY = new THREE.Vector3(0, 0, -10).project(camera).y;
    const pxY = ((1 - ndcY) / 2) * 720;
    const top = belowPanels ? insets.top : 0;
    expect(pxY).toBeCloseTo((top + 720 - insets.bottom) / 2, 9);
  });
});
