import { describe, expect, it } from "vitest";
import { appShortcut, cameraKey, SHORTCUT_KEYS, type AppShortcut, type KeyInput } from "./keyboard";

const press = (key: string, mods: Partial<KeyInput> = {}): KeyInput => ({
  key,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...mods,
});

describe("appShortcut", () => {
  it("maps Space, [, ], 1, 2, 3, 4, R and ? to playback, its speed, the four views, reset and help", () => {
    expect(appShortcut(press(" "))).toBe("togglePlay");
    expect(appShortcut(press("["))).toBe("slower");
    expect(appShortcut(press("]"))).toBe("faster");
    expect(appShortcut(press("1"))).toBe("angledView");
    expect(appShortcut(press("2"))).toBe("pathView");
    expect(appShortcut(press("3"))).toBe("sideView");
    expect(appShortcut(press("4"))).toBe("faceOnView");
    expect(appShortcut(press("r"))).toBe("resetView");
    expect(appShortcut(press("R", { shiftKey: true }))).toBe("resetView");
    expect(appShortcut(press("?", { shiftKey: true }))).toBe("help");
    expect(appShortcut(press("x"))).toBeNull();
  });

  it("matches each key SHORTCUT_KEYS names, so the help and the binding agree", () => {
    for (const [id, name] of Object.entries(SHORTCUT_KEYS) as [AppShortcut, string][]) {
      expect(appShortcut(press(name === "Space" ? " " : name))).toBe(id);
    }
  });

  it("leaves Cmd, Ctrl and Alt combinations to the browser", () => {
    expect(appShortcut(press("r", { metaKey: true }))).toBeNull();
    expect(appShortcut(press("r", { ctrlKey: true }))).toBeNull();
    expect(appShortcut(press(" ", { altKey: true }))).toBeNull();
    expect(appShortcut(press("[", { metaKey: true }))).toBeNull();
    expect(appShortcut(press("]", { ctrlKey: true }))).toBeNull();
  });

  it("keeps [ and ] with Option, which German and French Mac layouts type them with", () => {
    expect(appShortcut(press("[", { altKey: true }))).toBe("slower");
    expect(appShortcut(press("]", { altKey: true, shiftKey: true }))).toBe("faster");
  });
});

describe("cameraKey", () => {
  it("orbits with the arrows and pans with Shift+arrows", () => {
    expect(cameraKey(press("ArrowLeft"))).toEqual({ orbit: [-1, 0], pan: [0, 0], zoom: 0 });
    expect(cameraKey(press("ArrowUp"))).toEqual({ orbit: [0, -1], pan: [0, 0], zoom: 0 });
    expect(cameraKey(press("ArrowRight", { shiftKey: true }))).toEqual({ orbit: [0, 0], pan: [1, 0], zoom: 0 });
  });

  it("zooms in with + or = and out with − or _", () => {
    expect(cameraKey(press("="))?.zoom).toBe(-1);
    expect(cameraKey(press("+", { shiftKey: true }))?.zoom).toBe(-1);
    expect(cameraKey(press("-"))?.zoom).toBe(1);
    expect(cameraKey(press("_", { shiftKey: true }))?.zoom).toBe(1);
  });

  it("leaves browser zoom (Cmd/Ctrl with + and −) alone", () => {
    expect(cameraKey(press("=", { metaKey: true }))).toBeNull();
    expect(cameraKey(press("-", { ctrlKey: true }))).toBeNull();
    expect(cameraKey(press("ArrowLeft", { altKey: true }))).toBeNull();
  });
});
