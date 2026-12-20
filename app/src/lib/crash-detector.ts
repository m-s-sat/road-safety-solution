/**
 * On-phone crash detector: four checks in a row.
 *   1. moving at vehicle speed  →  2. sharp impact  →  3. model says crash  →  4. stillness
 * Only then does the phone ask "Are you OK?" for 30 seconds.
 *
 * Samples go into a fixed-size ring buffer (Float32Array), so memory stays flat however long
 * the ride is, and the model always sees the last ~2 seconds.
 */

export interface CrashModel {
  name: string;
  /** Probability of a crash, 0..1, for a window of acceleration magnitudes in g. */
  score(window: Float32Array): number;
}

/** Placeholder until the int8 ONNX model is trained: a plain peak-g rule. */
export class PeakRuleModel implements CrashModel {
  name = 'Peak-g rule (placeholder for the trained model)';
  score(window: Float32Array): number {
    let peak = 0;
    for (const v of window) if (v > peak) peak = v;
    return Math.min(1, Math.max(0, (peak - 3) / 5));
  }
}

export type Stage = 'idle' | 'moving' | 'impact' | 'still-check' | 'triggered';

export interface Why {
  speedKmh: number;
  peakG: number;
  stillS: number;
  score: number;
  model: string;
}

export interface DetectorOptions {
  minSpeedKmh: number;
  impactG: number;
  threshold: number;
  stillMs: number;
  stillBandG: number;
  /** after the impact, the phone must have gone still by then, or it was not a crash */
  giveUpMs: number;
  /** riding on at this GPS speed after the impact: not a crash */
  resumeKmh: number;
  windowSize: number;
}

export const DEFAULTS: DetectorOptions = {
  minSpeedKmh: 20,
  impactG: 4,
  threshold: 0.6,
  stillMs: 8000,
  stillBandG: 0.15,
  giveUpMs: 15000,
  resumeKmh: 10,
  windowSize: 128,
};

export class CrashDetector {
  stage: Stage = 'idle';
  speedKmh = 0;
  lastG = 1;
  peakG = 0;
  private speedAtImpact = 0;
  private score = 0;
  private stillSince = 0;
  private impactAt = 0;
  private readonly buf: Float32Array;
  private head = 0;

  constructor(
    private readonly onTrigger: (why: Why) => void,
    private readonly opts: DetectorOptions = DEFAULTS,
    readonly model: CrashModel = new PeakRuleModel(),
  ) {
    this.buf = new Float32Array(opts.windowSize).fill(1);
  }

  reset(): void {
    this.stage = this.speedKmh >= this.opts.minSpeedKmh ? 'moving' : 'idle';
    this.peakG = 0;
    this.buf.fill(1);
  }

  speed(kmh: number): void {
    this.speedKmh = kmh;
    if (this.stage === 'still-check' && kmh > this.opts.resumeKmh) this.giveUp(); // riding on: a pothole
    if (this.stage === 'idle' && kmh >= this.opts.minSpeedKmh) this.stage = 'moving';
    if (this.stage === 'moving' && kmh < this.opts.minSpeedKmh / 2) this.stage = 'idle';
  }

  /** Acceleration in m/s² including gravity, and a timestamp in ms. */
  motion(ax: number, ay: number, az: number, tMs: number): void {
    const g = Math.sqrt(ax * ax + ay * ay + az * az) / 9.81;
    this.lastG = g;
    this.buf[this.head] = g;
    this.head = (this.head + 1) % this.buf.length;

    switch (this.stage) {
      case 'moving':
        if (g >= this.opts.impactG) {
          this.stage = 'impact';
          this.peakG = g;
          this.speedAtImpact = this.speedKmh;
          this.impactAt = tMs;
        }
        break;
      case 'impact':
        this.peakG = Math.max(this.peakG, g);
        if (g < this.opts.impactG) {
          this.score = this.model.score(this.window());
          if (this.score >= this.opts.threshold) {
            this.stage = 'still-check';
            this.stillSince = tMs;
          } else {
            this.stage = 'moving'; // a pothole or a dropped phone
          }
        }
        break;
      case 'still-check':
        if (Math.abs(g - 1) > this.opts.stillBandG) this.stillSince = tMs;
        else if (tMs - this.stillSince >= this.opts.stillMs) {
          this.fire();
          break;
        }
        // never went still soon after the hit (riding on after a pothole): stop waiting, or
        // any later quiet stretch would fire a false "Are you OK?"
        if (tMs - this.impactAt > this.opts.giveUpMs) this.giveUp();
        break;
    }
  }

  /** Demo only: play a crash at the given speed without shaking a phone. */
  simulate(kmh = 62): void {
    const before = this.speedKmh;
    this.speed(kmh);
    this.stage = 'moving';
    const t = performance.now();
    this.motion(0, 0, 9.81 * 7.5, t);
    this.motion(0, 0, 9.81, t + 20);
    this.stillSince = t - this.opts.stillMs;
    this.motion(0, 0, 9.81, t + 40);
    // the pretend speed must not stay: a real knock later would then count as "moving"
    this.speedKmh = before;
  }

  private giveUp(): void {
    this.stage = this.speedKmh >= this.opts.minSpeedKmh ? 'moving' : 'idle';
    this.peakG = 0;
  }

  private fire(): void {
    this.stage = 'triggered';
    this.onTrigger({
      speedKmh: Math.round(this.speedAtImpact),
      peakG: Math.round(this.peakG * 10) / 10,
      stillS: Math.round(this.opts.stillMs / 1000),
      score: Math.round(this.score * 100) / 100,
      model: this.model.name,
    });
  }

  private window(): Float32Array {
    // oldest to newest
    const n = this.buf.length;
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = this.buf[(this.head + i) % n];
    return out;
  }
}
