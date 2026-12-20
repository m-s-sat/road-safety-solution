import { describe, expect, it } from 'vitest';
import { CrashRule, touchingPairs, type CameraAlert } from './crash-rule';
import { SimTraffic } from './sim-traffic';
import { Track, Tracker } from './tracker';
import type { Box } from './types';

/** Drive the simulated camera frame by frame (60 fps, detections at 10 per second). */
function watch(seed: number, seconds: number, stageAt?: number): (CameraAlert & { t: number }) | null {
  const sim = new SimTraffic(seed);
  const tracker = new Tracker();
  const rule = new CrashRule();
  const dt = 1 / 60;
  let t = 0;
  let nextDetect = 0;
  let staged = false;
  while (t < seconds) {
    if (stageAt != null && !staged && t >= stageAt) {
      sim.stageCrash();
      staged = true;
    }
    sim.step(dt);
    t += dt;
    if (t >= nextDetect) {
      nextDetect += 0.1;
      const alert = rule.update(tracker.update(sim.detections(), t), t);
      if (alert) return { ...alert, t };
    }
  }
  return null;
}

describe('crash rule on the simulated camera', () => {
  it.each([
    [1, 5],
    [2, 9],
    [3, 14],
    [5, 6.5],
    [7, 5],
    [11, 20],
    [13, 31],
    [42, 5],
    [77, 12.3],
    [123, 44],
  ])('alerts within seconds of a staged crash (seed %i, staged at %f s)', (seed, at) => {
    const alert = watch(seed, at + 20, at);
    expect(alert).not.toBeNull();
    expect(alert!.t - at).toBeLessThan(8); // contact + 3 s still + margin
    expect(alert!.score).toBeGreaterThan(0.5);
  });

  it('alerts when Stage is pressed right after "Clear the road"', () => {
    // Clearing re-deals the cars; a staged pair used to start already touching (wrong edge
    // checked), so the hit landed before the tracker had any speed and no alert ever came.
    const missed: string[] = [];
    for (let seed = 1; seed <= 60; seed++) {
      for (const before of [3, 7.3, 12.9]) {
        for (const delay of [0, 0.05]) {
          const sim = new SimTraffic(seed);
          const tracker = new Tracker();
          const rule = new CrashRule();
          const dt = 1 / 60;
          let t = 0;
          let nextDetect = 0;
          let alert: CameraAlert | null = null;
          const run = (until: number) => {
            while (t < until && !alert) {
              sim.step(dt);
              t += dt;
              if (t >= nextDetect) {
                nextDetect += 0.1;
                alert = rule.update(tracker.update(sim.detections(), t), t);
              }
            }
          };
          run(before);
          tracker.reset(); // what "Clear the road" does
          rule.reset();
          sim.reset();
          alert = null;
          run(before + delay);
          const at = t;
          // like the screen: if there is no clean spot this instant, try again every 0.25 s
          while (!sim.stageCrash() && !sim.crashed && t < at + 5) run(t + 0.25);
          run(at + 15);
          if (!alert) missed.push(`seed ${seed}, ${before} s, +${delay} s`);
        }
      }
    }
    expect(missed).toEqual([]);
  });

  it.each([1, 7, 42, 99, 123, 2024])('stays quiet in normal traffic for five minutes (seed %i)', (seed) => {
    expect(watch(seed, 300)).toBeNull();
  });
});

describe('touchingPairs (sweep and prune)', () => {
  it('finds the same pairs as checking every pair', () => {
    let s = 3;
    const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    for (let round = 0; round < 50; round++) {
      const tracks = Array.from({ length: 25 }, (_, i) => {
        const b: Box = { x: rand() * 900, y: rand() * 500, w: 40 + rand() * 120, h: 30 + rand() * 60, label: 'car', score: 0.9 };
        return new Track(i + 1, b, 0);
      });
      const pad = 0.04;
      const fast = touchingPairs(tracks, pad)
        .map(([a, b]) => [Math.min(a.id, b.id), Math.max(a.id, b.id)].join('-'))
        .sort();
      const slow: string[] = [];
      for (let i = 0; i < tracks.length; i++)
        for (let j = i + 1; j < tracks.length; j++) {
          const a = tracks[i];
          const b = tracks[j];
          const pa = a.size * pad;
          const pb = b.size * pad;
          const touch =
            a.box.x - pa <= b.box.x + b.box.w + pb &&
            b.box.x - pb <= a.box.x + a.box.w + pa &&
            a.box.y - pa <= b.box.y + b.box.h + pb &&
            b.box.y - pb <= a.box.y + a.box.h + pa;
          if (touch) slow.push(`${a.id}-${b.id}`);
        }
      expect(fast).toEqual(slow.sort());
    }
  });
});

describe('Tracker', () => {
  it('keeps one id for a moving car and measures its speed', () => {
    const tr = new Tracker();
    let ids = new Set<number>();
    for (let i = 0; i <= 20; i++) {
      const t = i * 0.1;
      const tracks = tr.update([{ x: 100 + 30 * i, y: 200, w: 120, h: 50, label: 'car', score: 0.9 }], t);
      ids = new Set([...ids, ...tracks.map((x) => x.id)]);
    }
    expect(ids.size).toBe(1);
    // 300 px/s over a box of size sqrt(120*50) ≈ 77 px is about 3.9 sizes per second
    expect(tr.tracks[0].speed).toBeGreaterThan(3.5);
    expect(tr.tracks[0].speed).toBeLessThan(4.3);
  });

  it('drops a track after a second without a match', () => {
    const tr = new Tracker();
    tr.update([{ x: 0, y: 0, w: 50, h: 50, label: 'car', score: 0.9 }], 0);
    expect(tr.update([], 0.5)).toHaveLength(1);
    expect(tr.update([], 1.6)).toHaveLength(0);
  });
});
