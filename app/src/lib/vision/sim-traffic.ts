import type { Box } from './types';

/**
 * A simulated CCTV view of one carriageway: three lanes, traffic left to right, drawn on a
 * canvas. Its "detections" are the simulator's own car positions with a little jitter, so the
 * tracker and crash rule can be shown without a camera. The real model does not run on it
 * (it would not recognise drawn cars), and the screen says so.
 */

export const SIM_W = 960;
export const SIM_H = 540;

const LANES = [235, 330, 425]; // lane centre lines (y)
const ROAD_TOP = 185;
const ROAD_BOTTOM = 475;
/** a staged crash: the cars start at least this far apart, and the rear one at most MAX_GAP back */
const MIN_GAP = 60;
const MAX_GAP = 380;
const COLORS = ['#d9dee8', '#8fa3c7', '#c0392b', '#2c3e50', '#f1c40f', '#7f8c8d', '#ecf0f1', '#16a085', '#34495e'];

type Mode = 'drive' | 'brake' | 'ram' | 'crashed';

interface Car {
  id: number;
  x: number; // left edge
  y: number; // centre
  ty: number; // target centre (lane changes)
  w: number;
  h: number;
  v: number; // px/s
  cruise: number;
  color: string;
  truck: boolean;
  mode: Mode;
  tilt: number;
}

export class SimTraffic {
  private cars: Car[] = [];
  private nextId = 1;
  private spawnIn = 0;
  private time = 0;
  private rand: () => number;

  constructor(seed = 7) {
    let s = seed >>> 0;
    this.rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    // start with traffic already on the road
    for (let i = 0; i < 7; i++) this.spawn(80 + this.rand() * 760);
  }

  get crashed(): boolean {
    return this.cars.some((c) => c.mode === 'crashed' || c.mode === 'ram' || c.mode === 'brake');
  }

  reset(): void {
    this.cars = [];
    for (let i = 0; i < 7; i++) this.spawn(80 + this.rand() * 760);
  }

  /**
   * Stage a rear-end crash in the middle lane: the front car stops hard, the next one hits it.
   *
   * x is a car's left edge and traffic moves to the right, so the car behind is the one whose
   * right edge (x + w) is left of the front car's x. The two must start apart: if they already
   * touch, the hit lands before the tracker has measured any speed, the rule never sees "fast,
   * then stopped", and no alert comes (Stage then stays locked until the road is cleared).
   * False if there is no clean spot right now (rare); pressing again a moment later works.
   */
  stageCrash(): boolean {
    if (this.crashed) return false;
    const lane = LANES[1];
    // anything on or moving into or out of the middle lane
    const band = this.cars.filter((c) => Math.abs(c.y - lane) < 45 || Math.abs(c.ty - lane) < 45).sort((a, b) => a.x - b.x);
    const steady = (c: Car) => c.mode === 'drive' && c.ty === lane && Math.abs(c.y - lane) < 2;
    // nothing touching [x, x + w], and nothing in the MIN_GAP px behind it (the car that rams must start apart)
    const roomy = (x: number, w: number, me?: Car) => !band.some((o) => o !== me && o.x < x + w && o.x + o.w > x - MIN_GAP);

    let front = band.find((c) => steady(c) && c.x > 320 && c.x < 640 && roomy(c.x, c.w, c));
    if (!front) {
      const car = this.make(0, lane);
      for (let x = 400; x <= 600 && !front; x += 10) {
        if (roomy(x, car.w)) {
          car.x = x;
          front = car;
        }
      }
      if (!front) return false;
      this.cars.push(front);
    }

    // the nearest car behind it (nothing sits in between: the front has a clear margin)
    const behind = band.filter((c) => c !== front && c.x + c.w < front.x).pop();
    let back: Car | undefined;
    if (behind && steady(behind) && front.x - (behind.x + behind.w) <= MAX_GAP) back = behind;
    else if (!behind || front.x - (behind.x + behind.w) > MAX_GAP) {
      back = this.make(0, lane);
      back.x = front.x - 330; // right edge at least 140 px behind the front car, and clear of `behind`
      this.cars.push(back);
    } else {
      // the car right behind is changing lanes or braking: the ram would pass through it
      if (!band.includes(front)) this.cars.pop(); // take back the front car made just now (never drawn)
      return false;
    }
    front.mode = 'brake';
    back.mode = 'ram';
    back.v = Math.max(back.v, 300);
    return true;
  }

  step(dt: number): void {
    this.time += dt;
    this.spawnIn -= dt;
    if (this.spawnIn <= 0) {
      this.spawn(-170);
      this.spawnIn = 0.9 + this.rand() * 1.1;
    }
    const blocked = this.cars.filter((c) => c.mode === 'crashed' || c.mode === 'brake');
    for (const c of this.cars) {
      if (c.mode === 'brake') {
        c.v = Math.max(0, c.v - 900 * dt); // a hard stop, under half a second
      } else if (c.mode === 'ram') {
        const target = this.cars.find((o) => o.mode === 'brake' || (o.mode === 'crashed' && o !== c && Math.abs(o.y - c.y) < 20));
        if (target && c.x + c.w >= target.x - 2) {
          c.mode = 'crashed';
          target.mode = 'crashed';
          target.x += 14; // pushed forward by the hit ...
          c.x = target.x - c.w + 8; // ... and the crumpled front stays in contact
          target.tilt = 0.06;
          c.tilt = -0.08;
          c.v = 0;
          target.v = 0;
        }
      } else if (c.mode === 'drive') {
        this.drive(c, blocked, dt);
      }
      c.x += c.v * dt;
      c.y += Math.sign(c.ty - c.y) * Math.min(Math.abs(c.ty - c.y), 110 * dt);
    }
    this.cars = this.cars.filter((c) => c.x < SIM_W + 200);
  }

  detections(): Box[] {
    const j = () => (this.rand() - 0.5) * 3;
    return this.cars
      .filter((c) => c.x + c.w > 0 && c.x < SIM_W)
      .map((c) => ({
        x: c.x + j(),
        y: c.y - c.h / 2 + j(),
        w: c.w + j(),
        h: c.h + j(),
        label: c.truck ? 'truck' : 'car',
        score: 0.86 + this.rand() * 0.12,
      }));
  }

  draw(ctx: CanvasRenderingContext2D, caption: string): void {
    // verge and road
    ctx.fillStyle = '#1b2a1f';
    ctx.fillRect(0, 0, SIM_W, SIM_H);
    ctx.fillStyle = '#2a2f37';
    ctx.fillRect(0, ROAD_TOP, SIM_W, ROAD_BOTTOM - ROAD_TOP);
    ctx.fillStyle = '#3a4048';
    ctx.fillRect(0, ROAD_TOP - 26, SIM_W, 26); // median
    ctx.fillStyle = '#c9a227';
    ctx.fillRect(0, ROAD_TOP - 3, SIM_W, 3);
    ctx.fillStyle = '#e6e6e6';
    ctx.fillRect(0, ROAD_BOTTOM, SIM_W, 3);
    ctx.fillStyle = 'rgba(230,230,230,.75)';
    for (const y of [(LANES[0] + LANES[1]) / 2, (LANES[1] + LANES[2]) / 2]) {
      for (let x = 0; x < SIM_W; x += 60) ctx.fillRect(x, y - 2, 30, 4);
    }
    // cars
    for (const c of this.cars) this.drawCar(ctx, c);
    // camera look
    const g = ctx.createRadialGradient(SIM_W / 2, SIM_H / 2, SIM_H * 0.3, SIM_W / 2, SIM_H / 2, SIM_W * 0.7);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, SIM_W, SIM_H);
    ctx.fillStyle = 'rgba(255,255,255,.035)';
    for (let y = 0; y < SIM_H; y += 3) ctx.fillRect(0, y, SIM_W, 1);
    ctx.font = '600 18px ui-monospace, monospace';
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fillText(caption, 18, 32);
    ctx.fillText(new Date().toLocaleTimeString(), SIM_W - 130, 32);
    ctx.fillStyle = 'rgba(167,139,250,.9)';
    ctx.fillText('SIMULATED FEED', 18, SIM_H - 20);
  }

  private drive(c: Car, blocked: Car[], dt: number) {
    // a stopped crash ahead in my lane: move over to a free lane
    const ahead = blocked.find((b) => Math.abs(b.y - c.ty) < 20 && b.x > c.x && b.x - (c.x + c.w) < 300);
    if (ahead) {
      const options = LANES.filter((l) => Math.abs(l - c.ty) > 20 && Math.abs(l - c.ty) < 110 && this.laneFree(l, c));
      if (options.length) c.ty = options[0];
    }
    // keep a gap to the car in front
    const leader = this.cars
      .filter((o) => o !== c && Math.abs(o.y - c.y) < 45 && o.x > c.x)
      .sort((a, b) => a.x - b.x)[0];
    const gap = leader ? leader.x - (c.x + c.w) : Infinity;
    const want = gap < 70 ? 0 : gap < 170 ? Math.min(c.cruise, leader!.v) : c.cruise;
    c.v += Math.sign(want - c.v) * Math.min(Math.abs(want - c.v), 260 * dt);
  }

  private laneFree(lane: number, me: Car): boolean {
    return !this.cars.some((o) => o !== me && Math.abs(o.y - lane) < 45 && o.x < me.x + me.w + 140 && o.x + o.w > me.x - 140);
  }

  private make(x: number, lane: number): Car {
    const truck = this.rand() < 0.18;
    const cruise = truck ? 190 + this.rand() * 40 : 230 + this.rand() * 90;
    return {
      id: this.nextId++,
      x,
      y: lane,
      ty: lane,
      w: truck ? 190 : 110 + this.rand() * 30,
      h: truck ? 62 : 50 + this.rand() * 8,
      v: cruise,
      cruise,
      color: COLORS[Math.floor(this.rand() * COLORS.length)],
      truck,
      mode: 'drive',
      tilt: 0,
    };
  }

  private spawn(x: number) {
    const lane = LANES[Math.floor(this.rand() * LANES.length)];
    if (!this.cars.some((o) => Math.abs(o.y - lane) < 45 && Math.abs(o.x - x) < 260)) this.cars.push(this.make(x, lane));
  }

  private drawCar(ctx: CanvasRenderingContext2D, c: Car) {
    ctx.save();
    ctx.translate(c.x + c.w / 2, c.y);
    ctx.rotate(c.tilt);
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.fillRect(-c.w / 2 + 4, -c.h / 2 + 6, c.w, c.h);
    ctx.fillStyle = c.color;
    roundRect(ctx, -c.w / 2, -c.h / 2, c.w, c.h, 10);
    ctx.fill();
    ctx.fillStyle = 'rgba(20,30,45,.85)';
    if (c.truck) roundRect(ctx, c.w / 2 - 46, -c.h / 2 + 6, 36, c.h - 12, 5);
    else roundRect(ctx, -c.w * 0.18, -c.h / 2 + 6, c.w * 0.42, c.h - 12, 6);
    ctx.fill();
    ctx.fillStyle = '#fff6c2';
    ctx.fillRect(c.w / 2 - 5, -c.h / 2 + 5, 5, 8);
    ctx.fillRect(c.w / 2 - 5, c.h / 2 - 13, 5, 8);
    ctx.fillStyle = c.mode === 'crashed' || c.mode === 'brake' ? '#ff3b3b' : '#7a1d1d';
    ctx.fillRect(-c.w / 2, -c.h / 2 + 5, 4, 8);
    ctx.fillRect(-c.w / 2, c.h / 2 - 13, 4, 8);
    ctx.restore();
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
