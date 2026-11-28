// Outline geometry shared by scripts/build-glyphs.mjs and the glyph font's test.
// Paths are opentype.js path commands in font units, y up.
import opentype from "opentype.js";

/** The outline as closed polygons, its curves cut into short lines. */
export function polygons(commands) {
  const out = [];
  let poly, prev;
  for (const c of commands) {
    if (c.type === "M") out.push((poly = [(prev = { x: c.x, y: c.y })]));
    else if (c.type === "L") poly.push((prev = { x: c.x, y: c.y }));
    else if (c.type === "Q" || c.type === "C") {
      const p0 = prev;
      for (let i = 1; i <= 16; i++) {
        const t = i / 16;
        const u = 1 - t;
        poly.push(
          (prev =
            c.type === "Q"
              ? { x: u * u * p0.x + 2 * u * t * c.x1 + t * t * c.x, y: u * u * p0.y + 2 * u * t * c.y1 + t * t * c.y }
              : {
                  x: u * u * u * p0.x + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
                  y: u * u * u * p0.y + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y,
                }),
        );
      }
    }
  }
  return out;
}

/**
 * Squared distance transform of one line (Felzenszwalb & Huttenlocher), where
 * Infinity marks ink. Only finite samples enter the envelope: arithmetic on
 * an infinite or huge one would swamp the q² terms.
 */
function edt1d(f) {
  const n = f.length;
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  let k = -1;
  for (let q = 0; q < n; q++) {
    if (f[q] === Infinity) continue;
    if (k < 0) {
      k = 0;
      v[0] = q;
      z[0] = -Infinity;
      z[1] = Infinity;
      continue;
    }
    let s;
    for (;;) {
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      if (s > z[k]) break;
      k--;
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  if (k < 0) return d.fill(Infinity);
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) ** 2 + f[v[k]];
  }
  return d;
}

/**
 * The outline's typical stroke width, in font units. It fills the outline on
 * a fine grid (nonzero winding, as a renderer does, so overlapping contours
 * count once), finds each ink pixel's distance to the nearest blank one, and
 * takes the distances along the strokes' centrelines, where they peak. Their
 * median is half the stroke: a dot or a junction adds only a few larger peaks.
 * It's good to a pixel: an even number of pixels across reads one short.
 */
export function strokeWidth(commands, unitsPerPixel = 1) {
  const polys = polygons(commands);
  const xs = polys.flat().map((p) => p.x);
  const ys = polys.flat().map((p) => p.y);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  // A blank pixel all round, so every ink pixel has one to measure to.
  const w = Math.ceil((Math.max(...xs) - x0) / unitsPerPixel) + 3;
  const h = Math.ceil((Math.max(...ys) - y0) / unitsPerPixel) + 3;
  const f = new Float64Array(w * h);
  for (let r = 1; r < h - 1; r++) {
    const y = y0 + (r - 0.5) * unitsPerPixel;
    const crossings = [];
    for (const poly of polys) {
      for (let j = 0; j < poly.length; j++) {
        const p = poly[j];
        const q = poly[(j + 1) % poly.length];
        if (p.y <= y !== q.y <= y) {
          crossings.push({ x: p.x + ((y - p.y) / (q.y - p.y)) * (q.x - p.x), dir: q.y > p.y ? 1 : -1 });
        }
      }
    }
    crossings.sort((a, b) => a.x - b.x);
    let winding = 0;
    for (let i = 0; i < crossings.length; i++) {
      winding += crossings[i].dir;
      if (winding === 0 || i + 1 === crossings.length) continue;
      const from = Math.ceil((crossings[i].x - x0) / unitsPerPixel + 0.5);
      const to = Math.floor((crossings[i + 1].x - x0) / unitsPerPixel + 0.5);
      for (let c = Math.max(from, 1); c <= Math.min(to, w - 2); c++) f[r * w + c] = Infinity;
    }
  }
  const column = new Float64Array(h);
  for (let c = 0; c < w; c++) {
    for (let r = 0; r < h; r++) column[r] = f[r * w + c];
    const d = edt1d(column);
    for (let r = 0; r < h; r++) f[r * w + c] = d[r];
  }
  for (let r = 0; r < h; r++) f.set(edt1d(f.subarray(r * w, (r + 1) * w)), r * w);

  const peaks = [];
  for (let r = 1; r < h - 1; r++) {
    for (let c = 1; c < w - 1; c++) {
      const d = f[r * w + c];
      if (d === 0) continue;
      let peak = true;
      for (let dr = -1; dr <= 1 && peak; dr++) {
        for (let dc = -1; dc <= 1; dc++) if (f[(r + dr) * w + c + dc] > d) peak = false;
      }
      if (peak) peaks.push(Math.sqrt(d));
    }
  }
  peaks.sort((a, b) => a - b);
  // A pixel's centre is half a pixel inside the edge it's measured to.
  return (2 * peaks[peaks.length >> 1] - 1) * unitsPerPixel;
}

/** A path between two instances of one variable font's glyph, `t` of the way from `a` to `b`. */
export function between(a, b, t) {
  const same = a.length === b.length && a.every((c, i) => c.type === b[i].type);
  if (!same) throw new Error("The two instances don't match point for point");
  return a.map((c, i) => {
    const out = { ...c };
    for (const k of ["x", "y", "x1", "y1", "x2", "y2"]) if (k in c) out[k] = c[k] + (b[i][k] - c[k]) * t;
    return out;
  });
}

/** The ink box of a path. */
export function bounds(commands) {
  const path = new opentype.Path();
  path.commands = commands;
  return path.getBoundingBox();
}

/** The path scaled by `scale` about its ink centre, then moved so that centre is at (cx, cy). */
export function placed(commands, scale, cx, cy) {
  const box = bounds(commands);
  const ox = (box.x1 + box.x2) / 2;
  const oy = (box.y1 + box.y2) / 2;
  return commands.map((c) => {
    const out = { type: c.type };
    for (const [kx, ky] of [["x", "y"], ["x1", "y1"], ["x2", "y2"]]) {
      if (kx in c) {
        out[kx] = Math.round((c[kx] - ox) * scale + cx);
        out[ky] = Math.round((c[ky] - oy) * scale + cy);
      }
    }
    return out;
  });
}

/** A circle of radius r about (cx, cy), drawn clockwise or not; a hole runs opposite to its outline. */
export function circle(cx, cy, r, clockwise) {
  const k = 0.5523 * r;
  const s = clockwise ? -1 : 1;
  const round = (c) => Object.fromEntries(Object.entries(c).map(([key, v]) => [key, typeof v === "number" ? Math.round(v) : v]));
  return [
    { type: "M", x: cx + r, y: cy },
    { type: "C", x1: cx + r, y1: cy + s * k, x2: cx + k, y2: cy + s * r, x: cx, y: cy + s * r },
    { type: "C", x1: cx - k, y1: cy + s * r, x2: cx - r, y2: cy + s * k, x: cx - r, y: cy },
    { type: "C", x1: cx - r, y1: cy - s * k, x2: cx - k, y2: cy - s * r, x: cx, y: cy - s * r },
    { type: "C", x1: cx + k, y1: cy - s * r, x2: cx + r, y2: cy - s * k, x: cx + r, y: cy },
    { type: "Z" },
  ].map(round);
}

/** An axis-aligned rectangle, drawn clockwise. */
export function rectangle(x1, y1, x2, y2) {
  return [
    { type: "M", x: x1, y: y1 },
    { type: "L", x: x1, y: y2 },
    { type: "L", x: x2, y: y2 },
    { type: "L", x: x2, y: y1 },
    { type: "Z" },
  ];
}
