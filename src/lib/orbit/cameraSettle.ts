/** How long the camera must have held still for what's ahead on screen to be told. */
export const CAMERA_SETTLE_SECONDS = 0.3;

/**
 * Tells whether the camera has held still: its world and projection matrices
 * and the canvas's size unchanged for `CAMERA_SETTLE_SECONDS`. A drag or a
 * trackpad zoom leaves frames with no movement in them, so one unchanged frame
 * isn't still.
 */
export class CameraSettle {
  private readonly seen = new Float64Array(34);
  private stillFor = 0;

  /**
   * Whether the camera is still, `dt` seconds after the last call. With
   * `placed`, the camera is where it's staying after a jump this frame (a fit,
   * or a new Sun speed, sky or date), and counts as still at once: if it
   * moved, it isn't on its way anywhere.
   */
  update(world: ArrayLike<number>, projection: ArrayLike<number>, width: number, height: number, dt: number, placed = false): boolean {
    const seen = this.seen;
    let moved = seen[32] !== width || seen[33] !== height;
    for (let k = 0; k < 16; k++) {
      if (seen[k] !== world[k] || seen[16 + k] !== projection[k]) moved = true;
      seen[k] = world[k];
      seen[16 + k] = projection[k];
    }
    seen[32] = width;
    seen[33] = height;
    this.stillFor = placed ? CAMERA_SETTLE_SECONDS : moved ? 0 : this.stillFor + dt;
    return this.stillFor >= CAMERA_SETTLE_SECONDS;
  }
}
