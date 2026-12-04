/** How long a new count must stand before it's reported, so two changes close together don't flicker. */
export const COUNT_STEADY_SECONDS = 0.5;

/** A count as it's reported: each change only once it has stood `COUNT_STEADY_SECONDS`, unless asked for at once. */
export class SteadyCount {
  private reported = NaN;
  private pending = NaN;
  private pendingFor = 0;

  /** The count to report `dt` seconds after the last call, now that it's `count`; `atOnce` reports it without waiting. */
  update(count: number, dt: number, atOnce = false): number {
    if (count !== this.pending) {
      this.pending = count;
      this.pendingFor = 0;
    } else {
      this.pendingFor += dt;
    }
    if (atOnce || Number.isNaN(this.reported) || this.pendingFor >= COUNT_STEADY_SECONDS) this.reported = count;
    return this.reported;
  }
}
