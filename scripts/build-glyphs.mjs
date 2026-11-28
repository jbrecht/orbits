// Builds the Orbit Glyphs font in src/app/fonts/: the ten body symbols, the
// four arrow keys and the minus key, in two weights. In each, the symbols are
// scaled to one ink height and drawn at one stroke width matched to Inter's
// stem, so they read as one set beside the text they sit in. The keys are
// matched to JetBrains Mono's: the arrows to its ↑, and − to its +.
//
//   node scripts/build-glyphs.mjs
//
// It fetches outlines from Google Fonts: Noto Sans Symbols for the symbols and
// arrows, and Inter and JetBrains Mono to measure. Noto is under the SIL Open
// Font License 1.1, as is the font this writes (see src/app/fonts/OFL.txt).
// src/app/layout.tsx loads it ahead of Inter and JetBrains Mono, limited by
// unicode-range to exactly these characters.
import { writeFileSync } from "node:fs";
import opentype from "opentype.js";
import { between, bounds, circle, placed, polygons, rectangle, strokeWidth } from "./glyph-geometry.mjs";

const OUT_DIR = "src/app/fonts";

// One font file per weight range; layout.tsx declares the same ranges. The
// symbols match Inter at `text`, the weight of the text around them (the
// help at 400, the labels at 600). The − key matches JetBrains Mono's + at
// `keys`, the weight of the key caps around it (the help's are at 500).
const INSTANCES = [
  { file: "orbit-glyphs-regular.otf", style: "Regular", weightClass: 400, text: 400, keys: 500 },
  { file: "orbit-glyphs-semibold.otf", style: "SemiBold", weightClass: 600, text: 600, keys: 600 },
];

const EM = 1000;
// Inter's cap height, 1490 of 2048 units. Glyphs are centred on its middle so
// they sit level with capitals.
const MIDLINE = 728 / 2;
// Every body symbol's ink is scaled to this height, a touch over cap height.
const SYMBOL_HEIGHT = 760;
const SYMBOL_SIDE_BEARING = 60;
// A monoline symbol with Inter's full stem looks far heavier than the word
// beside it, since its curves fill more of its box than a letter's do. This
// share of the stem was set by eye, at 400 and 600 alike.
const SYMBOL_STROKE_PER_STEM = 0.56;
// Every arrow is scaled so its length is this, and gets the same advance, so
// the four key caps come out the same width.
const ARROW_LENGTH = 700;
const ARROW_ADVANCE = 820;
// ☉ is a ring and a dot, drawn here so its stroke can match the rest:
// Noto Sans Symbols has no ☉, and Noto Sans Math's comes in one weight only. The dot's diameter is a fifth of the
// ring's, as in Noto Sans Math.
const SUN_DOT = 0.2;

const SYMBOLS = "⊕☽☿♀♂♃♄♅♆";
const ARROWS = "←→↑↓";
// Noto Sans Symbols has no ⊕; its alchemical 🜨 is the same circled cross.
const SOURCE = { "⊕": "🜨" };
// Noto Sans Symbols is variable, but Google Fonts serves only whole hundreds,
// so each glyph is interpolated between the two instances around its target,
// which share every point.
const NOTO_WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900];

async function fetchFont(family, weight, chars) {
  const query = `family=${family.replaceAll(" ", "+")}:wght@${weight}&text=${encodeURIComponent(chars)}`;
  // Without a browser user agent, Google Fonts serves TrueType.
  const css = await (await fetch(`https://fonts.googleapis.com/css2?${query}`)).text();
  const url = css.match(/url\((https:[^)]+)\)/)?.[1];
  if (!url) throw new Error(`No font in Google Fonts' answer for ${family} ${weight}:\n${css}`);
  return opentype.parse(await (await fetch(url)).arrayBuffer());
}

function commandsFor(font, char) {
  const glyph = font.charToGlyph(char);
  if (!glyph.unicode) throw new Error(`${font.names.fontFamily?.en} has no glyph for ${char}`);
  return glyph.path.commands;
}

/** How much a glyph's outline is scaled by, and the advance it gets. */
function fit(char, commands) {
  const box = bounds(commands);
  const width = box.x2 - box.x1;
  const height = box.y2 - box.y1;
  if (ARROWS.includes(char)) return { scale: ARROW_LENGTH / Math.max(width, height), advanceWidth: ARROW_ADVANCE };
  const scale = SYMBOL_HEIGHT / height;
  return { scale, advanceWidth: Math.round(width * scale + 2 * SYMBOL_SIDE_BEARING) };
}

/** The Noto outline for `char`, at the weight whose stroke, once scaled, is `target`. */
function matched(char, instances, target) {
  // The stroke each instance would have once scaled; it grows with weight.
  const strokes = instances.map((c) => strokeWidth(c) * fit(char, c).scale);
  if (target < strokes[0] || target > strokes.at(-1)) {
    throw new Error(`${char} can't reach a stroke of ${target.toFixed(1)}: Noto spans ${strokes[0].toFixed(1)} to ${strokes.at(-1).toFixed(1)}`);
  }
  let i = 0;
  while (strokes[i + 1] < target) i++;
  const t = strokes[i + 1] === strokes[i] ? 0 : (target - strokes[i]) / (strokes[i + 1] - strokes[i]);
  return between(instances[i], instances[i + 1], t);
}

const noto = await Promise.all(
  NOTO_WEIGHTS.map((w) => fetchFont("Noto Sans Symbols", w, [...SYMBOLS, ...ARROWS].map((c) => SOURCE[c] ?? c).join(""))),
);
const notoOutlines = (char) => noto.map((font) => commandsFor(font, SOURCE[char] ?? char));

for (const instance of INSTANCES) {
  const inter = await fetchFont("Inter", instance.text, "I");
  const interI = bounds(commandsFor(inter, "I"));
  const stem = ((interI.x2 - interI.x1) * EM) / inter.unitsPerEm;
  const symbolStroke = stem * SYMBOL_STROKE_PER_STEM;

  const mono = await fetchFont("JetBrains Mono", instance.keys, "+↑");
  if (mono.unitsPerEm !== EM) throw new Error(`JetBrains Mono has ${mono.unitsPerEm} units per em, not ${EM}`);
  const plus = commandsFor(mono, "+");
  // The arrows take the stroke of JetBrains Mono's own ↑, which its latin
  // subset carries (its ← and → were never served, which is why they fell
  // back). That ↑ is the same at every weight, so the arrows are too.
  const keyStroke = strokeWidth(commandsFor(mono, "↑"));

  const glyphs = [new opentype.Glyph({ name: ".notdef", unicode: 0, advanceWidth: 500, path: new opentype.Path() })];
  const add = (char, advanceWidth, commands) => {
    const code = char.codePointAt(0);
    const path = new opentype.Path();
    path.commands = commands;
    glyphs.push(new opentype.Glyph({ name: `uni${code.toString(16).toUpperCase()}`, unicode: code, advanceWidth, path }));
    console.log(`  ${char}  stroke ${strokeWidth(commands).toFixed(1)}`);
  };
  console.log(`${instance.file}: symbols at ${symbolStroke.toFixed(1)}, keys at ${keyStroke.toFixed(1)}`);

  {
    const r = SYMBOL_HEIGHT / 2;
    const advanceWidth = SYMBOL_HEIGHT + 2 * SYMBOL_SIDE_BEARING;
    const cx = advanceWidth / 2;
    add("☉", advanceWidth, [
      ...circle(cx, MIDLINE, r, true),
      ...circle(cx, MIDLINE, r - symbolStroke, false),
      ...circle(cx, MIDLINE, r * SUN_DOT, true),
    ]);
  }
  for (const char of [...SYMBOLS, ...ARROWS]) {
    const target = ARROWS.includes(char) ? keyStroke : symbolStroke;
    const commands = matched(char, notoOutlines(char), target);
    const { scale, advanceWidth } = fit(char, commands);
    add(char, advanceWidth, placed(commands, scale, advanceWidth / 2, MIDLINE));
  }
  {
    // The horizontal bar of JetBrains Mono's +, so − matches the + key beside
    // it: as long as the + is wide, and as thick as a cut through the bar.
    const box = bounds(plus);
    const cut = box.x1 + (box.x2 - box.x1) / 8;
    const ys = polygons(plus).flatMap((poly) =>
      poly.flatMap((p, j) => {
        const q = poly[(j + 1) % poly.length];
        return p.x <= cut !== q.x <= cut ? [p.y + ((cut - p.x) / (q.x - p.x)) * (q.y - p.y)] : [];
      }),
    );
    if (ys.length !== 2) throw new Error(`Expected one bar at the left of JetBrains Mono's +, found ${ys.length / 2}`);
    const [bottom, top] = ys.sort((a, b) => a - b).map(Math.round);
    add("−", mono.charToGlyph("+").advanceWidth, rectangle(box.x1, bottom, box.x2, top));
  }

  const font = new opentype.Font({
    familyName: "Orbit Glyphs",
    styleName: instance.style,
    weightClass: instance.weightClass,
    unitsPerEm: EM,
    // Inter's (1984 and 494 of 2048), should a browser ever measure a line by
    // this font. It never does here: unicode-range leaves out the space, so
    // Inter or JetBrains Mono stays the first available font.
    ascender: 969,
    descender: -241,
    tables: { os2: { usWinAscent: 969, usWinDescent: 241 } },
    copyright: "Outlines from Noto Sans Symbols, Copyright 2022 The Noto Project Authors",
    license: "SIL Open Font License 1.1",
    licenseURL: "https://openfontlicense.org",
    glyphs,
  });
  writeFileSync(`${OUT_DIR}/${instance.file}`, Buffer.from(font.toArrayBuffer()));
}
