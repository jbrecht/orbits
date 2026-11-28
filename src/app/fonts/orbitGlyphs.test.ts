import { readFileSync } from "node:fs";
import opentype from "opentype.js";
import { describe, expect, it } from "vitest";
import { BODY_LABELS } from "../../lib/orbit/bodies";
import { strokeWidth } from "../../../scripts/glyph-geometry.mjs";

const ARROWS = ["←", "→", "↑", "↓"];
const SYMBOLS = BODY_LABELS.map((b) => b.symbol);
const byNumber = (a: number, b: number) => a - b;

function load(file: string) {
  const bytes = readFileSync(new URL(file, import.meta.url));
  return opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

const fonts = { regular: load("./orbit-glyphs-regular.otf"), semibold: load("./orbit-glyphs-semibold.otf") };

/** The code points a unicode-range descriptor names, e.g. "U+2190-2193, U+2295". */
function codePoints(range: string): number[] {
  return range.split(",").flatMap((part) => {
    const [from, to = from] = part.trim().replace(/^U\+/, "").split("-");
    const out = [];
    for (let c = parseInt(from, 16); c <= parseInt(to, 16); c++) out.push(c);
    return out;
  });
}

const median = (xs: number[]) => [...xs].sort(byNumber)[xs.length >> 1];

describe.each(Object.entries(fonts))("orbit-glyphs-%s.otf", (_, font) => {
  function glyph(char: string) {
    const g = font.charToGlyph(char);
    expect(g.unicode, `no glyph for ${char}`).toBe(char.codePointAt(0));
    return g;
  }
  const stroke = (char: string) => strokeWidth(glyph(char).path.commands);

  it("draws every body symbol at one ink height", () => {
    const heights = SYMBOLS.map((s) => {
      const box = glyph(s).getBoundingBox();
      return box.y2 - box.y1;
    });
    for (const h of heights) expect(h).toBeCloseTo(heights[0], -1);
  });

  it("draws every body symbol at one stroke width", () => {
    const strokes = SYMBOLS.map(stroke);
    const typical = median(strokes);
    for (const [i, s] of strokes.entries()) expect(Math.abs(s - typical), SYMBOLS[i]).toBeLessThan(typical * 0.06);
  });

  it("gives the four arrows one advance, one length and one stroke", () => {
    const glyphs = ARROWS.map(glyph);
    const lengths = glyphs.map((g) => {
      const box = g.getBoundingBox();
      return Math.max(box.x2 - box.x1, box.y2 - box.y1);
    });
    expect(new Set(glyphs.map((g) => g.advanceWidth)).size).toBe(1);
    for (const l of lengths) expect(l).toBeCloseTo(lengths[0], -1);
    const strokes = ARROWS.map(stroke);
    for (const s of strokes) expect(s).toBeCloseTo(strokes[0], -1);
  });

  it("has exactly the characters it is meant to", () => {
    const inFont = Object.keys(font.tables.cmap.glyphIndexMap).map(Number);
    const expected = [...SYMBOLS, ...ARROWS, "−"].map((c) => c.codePointAt(0)!);
    expect(inFont.sort(byNumber)).toEqual(expected.sort(byNumber));
  });
});

describe("the two weights", () => {
  it("draw the symbols heavier for the labels than for the help", () => {
    const weight = (font: opentype.Font) => median(SYMBOLS.map((s) => strokeWidth(font.charToGlyph(s).path.commands)));
    expect(weight(fonts.semibold)).toBeGreaterThan(weight(fonts.regular) * 1.25);
  });

  it("are limited by the layout's unicode-range to exactly their characters", () => {
    const layout = readFileSync(new URL("../layout.tsx", import.meta.url), "utf8");
    const range = layout.match(/prop: "unicode-range", value: "([^"]+)"/)?.[1];
    expect(range).toBeDefined();
    for (const font of Object.values(fonts)) {
      const inFont = Object.keys(font.tables.cmap.glyphIndexMap).map(Number);
      expect(codePoints(range!).sort(byNumber)).toEqual(inFont.sort(byNumber));
    }
  });
});
