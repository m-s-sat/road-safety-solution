'use client';

import { useSyncExternalStore } from 'react';
import { config } from './config';
import { withSession } from './session';
import type { Ambulance, Autopilot, Camera, Case, DeadZone, Gate, Hospital, LatLon, LiveMsg, Report, Rules, Snapshot, Traffic } from './types';

export type ConnStatus = 'connecting' | 'live' | 'offline';

export interface LiveState {
  status: ConnStatus;
  ready: boolean;
  /** server clock minus this device's clock, in seconds */
  offset: number;
  sim: boolean;
  road: Snapshot['road'] | null;
  kmRange: [number, number] | null;
  gates: Gate[];
  deadZones: DeadZone[];
  cameras: Camera[];
  rules: Rules | null;
  /** time slot, simulated traffic factors and roadworks */
  traffic: Traffic | null;
  autopilot: Autopilot | null;
  manual: Snapshot['manual'];
  simPhones: LatLon[];
  ambulances: Record<string, Ambulance>;
  hospitals: Record<string, Hospital>;
  cases: Record<string, Case>;
  reports: Report[];
}

const EMPTY: LiveState = {
  status: 'connecting',
  ready: false,
  offset: 0,
  sim: true,
  road: null,
  kmRange: null,
  gates: [],
  deadZones: [],
  cameras: [],
  rules: null,
  traffic: null,
  autopilot: null,
  manual: { ambulance: 'AMB-12', hospital: 'H-MCH' },
  simPhones: [],
  ambulances: {},
  hospitals: {},
  cases: {},
  reports: [],
};

function byId<T extends { id: string }>(items: T[]): Record<string, T> {
  const out: Record<string, T> = {};
  for (const it of items) out[it.id] = it;
  return out;
}

/**
 * One WebSocket shared by every component on the page.
 *
 * - Messages are buffered and applied once per animation frame, so ten ambulance moves
 *   in one frame cost one render. Where frames stop (a hidden tab) a 0.5 s timer applies
 *   them instead, so the buffer never grows while nobody looks.
 * - Every entity carries a version (v); an older update never overwrites a newer one.
 * - If the socket drops, it reconnects with exponential backoff and jitter (1 s to 30 s)
 *   and gets a fresh snapshot.
 */
class LiveStore {
  private state: LiveState = EMPTY;
  private listeners = new Set<() => void>();
  private ws: WebSocket | null = null;
  private retries = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private queue: LiveMsg[] = [];
  /** server clock minus ours, measured when a message arrives (not when it is drawn) */
  private offset = 0;
  /** cancels the flush that is waiting, if any */
  private frame: (() => void) | null = null;
  private users = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.users++ === 0) this.open();
    return () => {
      this.listeners.delete(listener);
      if (--this.users === 0) this.close();
    };
  };

  getSnapshot = (): LiveState => this.state;
  getServerSnapshot = (): LiveState => EMPTY;

  private emit(next: LiveState) {
    this.state = next;
    this.listeners.forEach((l) => l());
  }

  private open() {
    clearTimeout(this.retryTimer);
    if (this.state.status !== 'connecting') this.emit({ ...this.state, status: 'connecting' });
    let ws: WebSocket;
    try {
      ws = new WebSocket(withSession(config.wsUrl)); // this browser's own demo world
    } catch {
      // a bad address (say ws:// from an https page) throws here, and no close event follows
      this.emit({ ...this.state, status: 'offline' });
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data as string) as LiveMsg;
        this.offset = msg.now - Date.now() / 1000;
        this.queue.push(msg);
      } catch {
        return;
      }
      // the server answers: back off from the start next time (a socket that opens and is
      // dropped at once keeps backing off)
      this.retries = 0;
      this.scheduleFlush();
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      // a flush still waiting would mark the store live again after this
      this.cancelFlush();
      this.emit({ ...this.state, status: 'offline' });
      if (this.users > 0) this.scheduleRetry();
    };
  }

  private close() {
    clearTimeout(this.retryTimer);
    this.cancelFlush();
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }

  private scheduleFlush() {
    if (this.frame) return;
    // Next animation frame, with a 0.5 s timer as well: frames stop in a hidden tab, and also
    // in some views that still report visible (a background tab in an embedded browser was
    // seen doing this), where the screen would otherwise sit on "Connecting…" while the
    // buffer grows. Whichever comes first flushes and cancels the other.
    const raf = typeof document !== 'undefined' && document.hidden ? 0 : requestAnimationFrame(this.flush);
    const timer = setTimeout(this.flush, 500);
    this.frame = () => {
      if (raf) cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }

  private cancelFlush() {
    this.frame?.();
    this.frame = null;
    this.queue = [];
  }

  private scheduleRetry() {
    // Until the first snapshot arrives the screens are locked (ConnectionGate) while the
    // hosted server wakes up, so keep trying every few seconds instead of backing off to 30 s:
    // the page then opens within seconds of the server answering.
    const max = this.state.ready ? 30_000 : 5_000;
    const cap = Math.min(max, 1000 * 2 ** this.retries++);
    this.retryTimer = setTimeout(() => this.open(), cap / 2 + Math.random() * (cap / 2));
  }

  private flush = () => {
    this.frame?.(); // the frame or the timer, whichever did not run this
    this.frame = null;
    const msgs = this.queue;
    this.queue = [];
    if (!msgs.length) return;
    let s = this.state;
    let { ambulances, hospitals, cases, reports } = s;
    // copy each map at most once per frame
    let ownA = false;
    let ownH = false;
    let ownC = false;
    const offset = this.offset;
    for (const m of msgs) {
      switch (m.kind) {
        case 'snapshot': {
          const d = m.data;
          ambulances = byId(d.ambulances);
          hospitals = byId(d.hospitals);
          cases = byId(d.cases);
          reports = d.reports;
          ownA = ownH = ownC = true;
          s = { ...s, status: 'live', ready: true, sim: d.sim, road: d.road, kmRange: d.km_range, gates: d.gates, deadZones: d.dead_zones, cameras: d.cameras ?? [], rules: d.rules, traffic: d.traffic ?? null, autopilot: d.autopilot ?? null, manual: d.manual ?? s.manual, simPhones: d.sim_phones ?? [] };
          break;
        }
        case 'ambulance':
          if ((ambulances[m.data.id]?.v ?? -1) <= m.data.v) {
            if (!ownA) (ambulances = { ...ambulances }), (ownA = true);
            ambulances[m.data.id] = m.data;
          }
          break;
        case 'hospital':
          if ((hospitals[m.data.id]?.v ?? -1) <= m.data.v) {
            if (!ownH) (hospitals = { ...hospitals }), (ownH = true);
            hospitals[m.data.id] = m.data;
          }
          break;
        case 'case':
          if ((cases[m.data.id]?.v ?? -1) <= m.data.v) {
            if (!ownC) (cases = { ...cases }), (ownC = true);
            cases[m.data.id] = m.data;
          }
          break;
        case 'report':
          reports = [m.data, ...reports].slice(0, 20);
          break;
        case 'sim':
          s = { ...s, autopilot: m.data };
          break;
        case 'traffic':
          s = { ...s, traffic: m.data };
          break;
      }
    }
    this.emit({ ...s, status: 'live', offset, ambulances, hospitals, cases, reports });
  };
}

export const liveStore = new LiveStore();

export function useLive(): LiveState {
  return useSyncExternalStore(liveStore.subscribe, liveStore.getSnapshot, liveStore.getServerSnapshot);
}
