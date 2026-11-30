/** The model's year, Earth's orbital period. */
export const SIDEREAL_YEAR_DAYS = 365.25636;
/** AU travelled in one sidereal year at 1 km/s (~0.210945). */
export const AU_PER_YR_PER_KMS = (SIDEREAL_YEAR_DAYS * 86400) / 149597870.7;
export const ORBIT_RADIUS_AU = 1.0;
export const CIRCUMFERENCE_AU = 2 * Math.PI * ORBIT_RADIUS_AU;

/**
 * One scale for every direction, so the helices' shape on screen is true.
 * Never scale one axis on its own.
 */
export const WORLD_UNITS_PER_AU = 3.0;
export const auToUnits = (au: number): number => au * WORLD_UNITS_PER_AU;
export const RADIUS_UNITS = auToUnits(ORBIT_RADIUS_AU);

export const MOON_PERIOD_YR = 27.321661 / SIDEREAL_YEAR_DAYS;
/**
 * The true Earth–Moon distance (~0.0077 world units) is smaller than Earth's
 * sphere, so the Moon orbits at this made-up radius to stay visible.
 */
export const MOON_VISUAL_RADIUS_UNITS = 0.95;

/** The Sun's speed around the galactic centre (~251 km/s), in AU per Earth year. */
export const GALACTIC_PITCH_AU = 52.95;

export const PITCH_RANGE = { min: 0, max: 60, step: 0.05 } as const;
export const SPAN_RANGE = { min: 1, max: 100, step: 0.5 } as const;

/** At 1× one sweep of the visible helix takes this long, unless that would turn a body faster than `MAX_ORBITS_PER_SECOND`. */
export const SWEEP_SECONDS = 10;
/** Faster than this (under 20 frames an orbit at 60 fps), a body jumps rather than moves; nearer half the frame rate it seems to turn backwards. */
export const MAX_ORBITS_PER_SECOND = 3;
/** With the Sun at rest there's no helix to sweep: at 1× playback runs at this fixed rate (Earth goes round in 5 s). */
export const REST_YEARS_PER_SECOND = 0.2;
