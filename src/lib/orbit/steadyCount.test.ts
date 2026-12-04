import { describe, expect, it } from "vitest";
import { COUNT_STEADY_SECONDS, SteadyCount } from "./steadyCount";

const DT = COUNT_STEADY_SECONDS / 4;

describe("SteadyCount", () => {
  it("reports the first count at once, and a new one only once it has stood COUNT_STEADY_SECONDS", () => {
    const steady = new SteadyCount();
    expect(steady.update(3, DT)).toBe(3);
    expect(steady.update(2, DT)).toBe(3);
    for (let k = 1; k < 4; k++) expect(steady.update(2, DT)).toBe(3);
    expect(steady.update(2, DT)).toBe(2);
  });

  it("doesn't report a count that comes and goes sooner, nor ones that keep changing", () => {
    const steady = new SteadyCount();
    steady.update(3, DT);
    // 3, then 2 for a moment, then 1, then 3 again: only what stands is told.
    for (const count of [2, 2, 1, 1, 3, 3, 2, 3]) expect(steady.update(count, DT)).toBe(3);
    // Nor do moments at 2 add up: each time it changes, the wait starts over.
    for (const count of [2, 2, 2, 1, 1, 1, 2, 2, 2, 1, 1, 1]) expect(steady.update(count, DT)).toBe(3);
  });

  it("reports at once when asked to, as when paused or after a jump", () => {
    const steady = new SteadyCount();
    steady.update(3, DT);
    expect(steady.update(1, DT, true)).toBe(1);
    expect(steady.update(4, DT, true)).toBe(4);
    expect(steady.update(2, DT)).toBe(4);
  });
});
