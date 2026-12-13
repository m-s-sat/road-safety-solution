import type { Track } from './tracker';
import { iou } from './types';

export type RuleStage = 'watching' | 'contact' | 'still-check' | 'alert';

export interface RuleOptions {
  /** box sizes per second that count as "moving" */
  moving: number;
  /** box sizes per second that count as "stopped" */
  still: number;
  /** both must stay stopped, and touching, this long after contact */
  stillS: number;
  /** after contact, vehicles may slide for this long before they must stop */
  graceS: number;
  /** boxes are grown by this share of their size before checking contact */
  pad: number;
}

export const RULE_DEFAULTS: RuleOptions = { moving: 0.8, still: 0.2, stillS: 3, graceS: 1.5, pad: 0.04 };

export interface CameraAlert {
  a: number;
  b: number;
  score: number;
  peak: number;
  overlap: number;
  at: number;
}

interface Candidate {
  a: number;
  b: number;
  since: number;
  stillSince: number | null;
  peak: number;
  overlap: number;
}

const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/**
 * Vehicles touching each other, found with sweep and prune: sort boxes by left edge, then
 * compare a box only with boxes whose x-range is still open. O(n log n + k) instead of O(n²).
 */
export function touchingPairs(tracks: Track[], pad: number): [Track, Track][] {
  const items = tracks.map((t) => {
    const p = t.size * pad;
    return { t, x1: t.box.x - p, x2: t.box.x + t.box.w + p, y1: t.box.y - p, y2: t.box.y + t.box.h + p };
  });
  items.sort((a, b) => a.x1 - b.x1);
  const out: [Track, Track][] = [];
  const open: typeof items = [];
  for (const it of items) {
    for (let k = open.length - 1; k >= 0; k--) if (open[k].x2 < it.x1) open.splice(k, 1);
    for (const o of open) if (o.y1 <= it.y2 && it.y1 <= o.y2) out.push([o.t, it.t]);
    open.push(it);
  }
  return out;
}

/**
 * The crash rule on top of the detector: two vehicles touch while at least one was moving
 * fast, and then both stay stopped and touching. Overtaking (they move on) and slow queues
 * (nobody was fast at contact) do not count. Every touching pair is followed on its own, so a
 * car brushing past the queue cannot hide the real crash. A person confirms every alert.
 */
export class CrashRule {
  private cands = new Map<string, Candidate>();
  private fired: CameraAlert | null = null;

  constructor(readonly opts: RuleOptions = RULE_DEFAULTS) {}

  reset(): void {
    this.cands.clear();
    this.fired = null;
  }

  get stage(): RuleStage {
    if (this.fired) return 'alert';
    let stage: RuleStage = 'watching';
    for (const c of this.cands.values()) {
      if (c.stillSince != null) return 'still-check';
      stage = 'contact';
    }
    return stage;
  }

  /** The alert pair, or the pair closest to an alert. */
  get pair(): [number, number] | null {
    if (this.fired) return [this.fired.a, this.fired.b];
    let best: Candidate | null = null;
    for (const c of this.cands.values()) if (!best || (c.stillSince ?? Infinity) < (best.stillSince ?? Infinity)) best = c;
    return best ? [best.a, best.b] : null;
  }

  /** Every track in a pair being watched, for drawing. */
  get involved(): Set<number> {
    const ids = new Set<number>();
    if (this.fired) ids.add(this.fired.a).add(this.fired.b);
    for (const c of this.cands.values()) ids.add(c.a).add(c.b);
    return ids;
  }

  update(tracks: Track[], t: number): CameraAlert | null {
    if (this.fired) return null;
    const o = this.opts;
    const vehicles = tracks.filter((tr) => tr.vehicle && tr.hits >= 3);
    const byId = new Map(vehicles.map((v) => [v.id, v]));
    const touching = new Set<string>();

    for (const [a, b] of touchingPairs(vehicles, o.pad)) {
      const k = key(a.id, b.id);
      touching.add(k);
      if (this.cands.has(k)) continue;
      const peak = Math.max(a.peak(t), b.peak(t));
      if (peak >= o.moving) this.cands.set(k, { a: a.id, b: b.id, since: t, stillSince: null, peak, overlap: iou(a.box, b.box) });
    }

    for (const [k, c] of this.cands) {
      const a = byId.get(c.a);
      const b = byId.get(c.b);
      if (!a || !b) {
        this.cands.delete(k); // lost one of them
        continue;
      }
      const inContact = touching.has(k);
      if (inContact) c.overlap = Math.max(c.overlap, iou(a.box, b.box));
      const stopped = a.speed <= o.still && b.speed <= o.still;
      const late = t - c.since > o.graceS;
      if (late && (!inContact || a.speed > o.moving || b.speed > o.moving)) {
        this.cands.delete(k); // they moved on: overtaking, not a crash
        continue;
      }
      if (!stopped || !inContact) {
        c.stillSince = null;
        continue;
      }
      c.stillSince ??= t;
      if (t - c.stillSince < o.stillS) continue;

      // a rule score for ranking alerts, not a probability
      const score = 0.4 + 0.35 * Math.min(1, c.peak / (2.5 * o.moving)) + 0.25 * Math.min(1, c.overlap / 0.2);
      this.fired = { a: c.a, b: c.b, score: Math.round(score * 100) / 100, peak: c.peak, overlap: c.overlap, at: t };
      this.cands.clear();
      return this.fired;
    }
    return null;
  }
}
