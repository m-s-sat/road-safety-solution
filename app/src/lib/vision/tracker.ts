import { VEHICLES, iou, type Box } from './types';

interface Sample {
  t: number;
  cx: number;
  cy: number;
  speed: number;
}

const HISTORY = 48; // samples kept per track (ring buffer)

export class Track {
  readonly id: number;
  box: Box;
  label: string;
  hits = 1;
  lastSeen: number;
  /** Speed in box sizes per second, so it means the same near and far from the camera. */
  speed = 0;
  private readonly hist: Sample[] = [];
  private head = 0;

  constructor(id: number, box: Box, t: number) {
    this.id = id;
    this.box = box;
    this.label = box.label;
    this.lastSeen = t;
    this.push(t, 0);
  }

  get vehicle(): boolean {
    return VEHICLES.has(this.label);
  }

  get size(): number {
    return Math.sqrt(this.box.w * this.box.h);
  }

  update(box: Box, t: number): void {
    this.box = box;
    if (VEHICLES.has(box.label)) this.label = box.label;
    this.hits++;
    this.lastSeen = t;
    // speed over the last ~0.5 s, which smooths out box jitter
    // (or the newest sample when the frame rate is low)
    let ref: Sample | null = null;
    let newest: Sample | null = null;
    for (const s of this.samples()) {
      if (t - s.t <= 0.5) ref = ref ?? s;
      newest = s;
    }
    ref = ref ?? newest;
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    this.speed = ref && t > ref.t ? Math.hypot(cx - ref.cx, cy - ref.cy) / (t - ref.t) / Math.max(1, this.size) : this.speed;
    this.push(t, this.speed);
  }

  /** Highest speed in the last `window` seconds. */
  peak(t: number, window = 1.5): number {
    let p = 0;
    for (const s of this.samples()) if (t - s.t <= window) p = Math.max(p, s.speed);
    return p;
  }

  private push(t: number, speed: number) {
    const s = { t, cx: this.box.x + this.box.w / 2, cy: this.box.y + this.box.h / 2, speed };
    if (this.hist.length < HISTORY) this.hist.push(s);
    else this.hist[this.head] = s;
    this.head = (this.head + 1) % HISTORY;
  }

  /** Oldest to newest. */
  private *samples(): Generator<Sample> {
    const n = this.hist.length;
    const start = n < HISTORY ? 0 : this.head;
    for (let i = 0; i < n; i++) yield this.hist[(start + i) % n];
  }
}

/**
 * Gives each object a stable id across frames. Greedy IoU matching: all (track, box) pairs
 * above the threshold, best first, each used once. O(T·B log(T·B)) per frame, and T and B are
 * small (a camera sees a few dozen objects at most).
 */
export class Tracker {
  tracks: Track[] = [];
  private nextId = 1;

  constructor(
    private readonly minIou = 0.15,
    private readonly keepS = 1.0,
  ) {}

  reset(): void {
    this.tracks = [];
    this.nextId = 1;
  }

  update(boxes: Box[], t: number): Track[] {
    const pairs: [number, number, number][] = [];
    this.tracks.forEach((tr, i) =>
      boxes.forEach((b, j) => {
        const v = iou(tr.box, b);
        if (v >= this.minIou) pairs.push([v, i, j]);
      }),
    );
    pairs.sort((a, b) => b[0] - a[0]);
    const usedT = new Set<number>();
    const usedB = new Set<number>();
    for (const [, i, j] of pairs) {
      if (usedT.has(i) || usedB.has(j)) continue;
      usedT.add(i);
      usedB.add(j);
      this.tracks[i].update(boxes[j], t);
    }
    boxes.forEach((b, j) => !usedB.has(j) && this.tracks.push(new Track(this.nextId++, b, t)));
    // a missed detection or two is normal; drop a track only after keepS without a match
    this.tracks = this.tracks.filter((tr) => t - tr.lastSeen <= this.keepS);
    return this.tracks;
  }
}
