import { phaseAfter, playbackAt, type Drawn, type Playback, type PlaybackInputs } from "./physics";

/**
 * Playback, a frame at a time, for `OrbitScene.frame`: moves the phase on at
 * the rate the orbits' width on screen allows (`playbackAt`), and tells the
 * page which body it's slowed for, only when that changes. The intro plays on
 * its own clock with the page's view held back, so during it nothing moves
 * and nothing is told; the first frame after it catches up.
 */
export class PlaybackStep {
  private readonly playback: Playback = { rate: 0, slowedFor: null };
  private told: string | null = null;

  constructor(private readonly tell: (slowedFor: string | null) => void) {}

  /** Earth years a second as of the last frame outside the intro. */
  get rate(): number {
    return this.playback.rate;
  }

  /**
   * The phase `dtSeconds` on from `phase`, starting the span over at its end
   * (with the Sun at rest playback never starts over). `drawn` is how large
   * the scene is drawn where the bodies are.
   */
  advance(phase: number, dtSeconds: number, view: PlaybackInputs & { isPlaying: boolean }, drawn: Drawn, intro: boolean): number {
    if (intro) return phase;
    const { rate, slowedFor } = playbackAt(view, drawn, this.playback);
    if (slowedFor !== this.told) {
      this.told = slowedFor;
      this.tell(slowedFor);
    }
    return view.isPlaying ? phaseAfter(phase, dtSeconds * rate, view) : phase;
  }
}
