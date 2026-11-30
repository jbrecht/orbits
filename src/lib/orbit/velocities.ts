import { SUN_GLOW_RADIUS } from "./bodies";
import type { Vec3 } from "./cameraFit";
import { RADIUS_UNITS } from "./constants";
import { sunSpeedKms } from "./physics";
import { galactic, SOLAR_APEX_LB, toScene } from "./sky";
import { formatKms, PRESETS, type PresetId, type SkyFrameId } from "./view";

export const VELOCITY_IDS = ["lsr", "galactic", "localGroup", "cmb"] as const;
export type VelocityId = (typeof VELOCITY_IDS)[number];

export interface SunVelocity {
  id: VelocityId;
  /** What the Sun moves relative to, as its arrow's label names it. */
  name: string;
  kms: number;
  /** Galactic longitude and latitude of the direction, in degrees. */
  l: number;
  b: number;
  /** The constellation the direction lies in. */
  constellation: string;
  color: number;
  source: { title: string; url: string };
}

const presetKms = (id: PresetId) => sunSpeedKms(PRESETS.find((p) => p.id === id)!.pitchAU);

/** The Sun's velocity relative to each frame, slowest first. The two with presets take their numbers from them. */
export const SUN_VELOCITIES: readonly SunVelocity[] = [
  {
    id: "lsr",
    name: "Nearby stars",
    kms: presetKms("lsr"),
    l: SOLAR_APEX_LB.lsr[0],
    b: SOLAR_APEX_LB.lsr[1],
    constellation: "Hercules",
    color: 0xf472b6,
    // The standard solar motion of Mihalas & Binney 1981, as Frisch quotes it.
    source: { title: "Frisch 2006, after Mihalas & Binney 1981", url: "https://arxiv.org/abs/astro-ph/0601359" },
  },
  {
    id: "galactic",
    name: "Galaxy",
    kms: presetKms("galactic"),
    l: SOLAR_APEX_LB.galactic[0],
    b: SOLAR_APEX_LB.galactic[1],
    constellation: "Cygnus",
    color: 0x4ade80,
    // 251.5 ± 1.0 km/s along galactic rotation, from GRAVITY's distance to Sgr A* and its motion on the sky;
    // the preset's 251.0 is within that.
    source: { title: "Drimmel et al. 2023", url: "https://arxiv.org/abs/2207.12977" },
  },
  {
    id: "localGroup",
    name: "Local Group",
    kms: 306,
    l: 99,
    b: -4,
    constellation: "Lacerta",
    color: 0xa78bfa,
    source: { title: "Courteau & van den Bergh 1999", url: "https://arxiv.org/abs/astro-ph/9903298" },
  },
  {
    id: "cmb",
    name: "CMB",
    kms: 369.82,
    l: 264.02,
    b: 48.25,
    constellation: "Crater",
    color: 0xbef264,
    source: { title: "Planck 2018 results I, table 3", url: "https://arxiv.org/abs/1807.06205" },
  },
];

/** An arrow's label: what the Sun moves relative to, and how fast. */
export function velocityLabel(v: SunVelocity): string {
  return `${v.name} · ${formatKms(v.kms)}`;
}

/** The CMB arrow, the longest, is drawn this long past the Sun's glow: three times Earth's orbit radius, whatever is shown. */
const LONGEST_ARROW_UNITS = 3 * RADIUS_UNITS;
const FASTEST_KMS = Math.max(...SUN_VELOCITIES.map((v) => v.kms));

/**
 * Every arrowhead is this long, whatever its arrow's speed, since length is
 * what shows speed; an arrow too short for it gets a head `MAX_HEAD_SHARE` of its length.
 */
const VELOCITY_HEAD_LENGTH = 0.6;
/** The most of its arrow a head may take up. */
const MAX_HEAD_SHARE = 0.6;
/** Room the fit leaves past each tip for its label, which sits beyond it, in world units. */
export const VELOCITY_LABEL_REACH = 0.7;

export interface VelocityArrow {
  id: VelocityId;
  /** Unit vector in scene coordinates. */
  dir: Vec3;
  /** Where the arrow leaves the Sun's glow, and its tip. */
  start: Vec3;
  tip: Vec3;
  /** Drawn length, from `start` to `tip`, in proportion to speed. */
  length: number;
  /** The arrowhead's length, which is part of `length`. */
  headLength: number;
  color: number;
}

/**
 * The Sun's velocity arrows for the sky turned to `frame`, with the Sun at rest
 * at the origin. Each starts at the edge of the Sun's glow, since the slowest
 * would otherwise lie inside the Sun, and its length past there is in proportion to its speed.
 */
export function velocityArrows(frame: SkyFrameId): VelocityArrow[] {
  return SUN_VELOCITIES.map((v) => {
    const dir = toScene(frame, galactic(v.l, v.b));
    const length = (v.kms / FASTEST_KMS) * LONGEST_ARROW_UNITS;
    const at = (r: number) => dir.map((d) => d * r) as Vec3;
    return {
      id: v.id,
      dir,
      start: at(SUN_GLOW_RADIUS),
      tip: at(SUN_GLOW_RADIUS + length),
      length,
      headLength: Math.min(VELOCITY_HEAD_LENGTH, MAX_HEAD_SHARE * length),
      color: v.color,
    };
  });
}
