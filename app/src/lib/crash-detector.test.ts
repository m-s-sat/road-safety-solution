import { describe, expect, it } from 'vitest';
import { CrashDetector, type Why } from './crash-detector';

/** A detector with a clock: `g(…)` feeds one sample per 16 ms, like a phone's motion sensor. */
function rig() {
  const fired: Why[] = [];
  const d = new CrashDetector((w) => fired.push(w));
  let t = 0;
  const g = (value: number, samples = 1) => {
    for (let i = 0; i < samples; i++) {
      t += 16;
      d.motion(0, 0, 9.81 * value, t);
    }
  };
  return { d, fired, g };
}

const SECOND = 1000 / 16; // samples per second

describe('CrashDetector', () => {
  it('fires after moving, a hard hit and 8 s of stillness', () => {
    const { d, fired, g } = rig();
    d.speed(50);
    g(7.5);
    g(1, 9 * SECOND);
    expect(fired).toHaveLength(1);
    expect(fired[0]).toMatchObject({ speedKmh: 50, peakG: 7.5 });
    expect(d.stage).toBe('triggered');
  });

  it('stays quiet when standing still (step 1 needs vehicle speed)', () => {
    const { d, fired, g } = rig();
    g(9);
    g(1, 10 * SECOND);
    expect(fired).toHaveLength(0);
    expect(d.stage).toBe('idle');
  });

  it('gives up 15 s after a pothole if the phone never went still', () => {
    const { d, fired, g } = rig();
    d.speed(40);
    g(6.5);
    g(1);
    expect(d.stage).toBe('still-check');
    // riding on: the phone shakes, so it never counts as still
    for (let i = 0; i < 20 * SECOND; i++) g(i % 2 ? 1.3 : 0.7);
    expect(d.stage).toBe('moving');
    // a smooth stretch later must not fire a false "Are you OK?"
    g(1.02, 10 * SECOND);
    expect(fired).toHaveLength(0);
  });

  it('leaves the stillness check when GPS shows the rider going on', () => {
    const { d, fired, g } = rig();
    d.speed(40);
    g(6.5);
    g(1);
    expect(d.stage).toBe('still-check');
    d.speed(35);
    expect(d.stage).toBe('moving');
    g(1, 10 * SECOND);
    expect(fired).toHaveLength(0);
  });

  it('the demo crash fires and does not leave its pretend speed behind', () => {
    const { d, fired } = rig();
    d.simulate(62);
    expect(fired).toHaveLength(1);
    expect(fired[0].speedKmh).toBe(62);
    expect(d.speedKmh).toBe(0);
    d.reset();
    expect(d.stage).toBe('idle'); // a dropped phone now stops at step 1
  });
});
