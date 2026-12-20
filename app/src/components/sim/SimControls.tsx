'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Segmented } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { cx } from '@/lib/cx';
import { useNow } from '@/lib/hooks';
import { useLive } from '@/lib/live-store';
import type { Case } from '@/lib/types';

/* the case kind tag: dashed violet SIMULATED, solid green LIVE TEST, outlined cyan REAL */
const kind = 'inline-flex items-center gap-[5px] rounded-[7px] font-mono leading-[normal] font-bold tracking-[0.08em] whitespace-nowrap';
const kindSim = 'border border-dashed border-violet/60 bg-(--violet-soft) text-violet';
const kindLive = 'bg-green text-[#062015] shadow-[0_0_14px_rgba(52,211,153,0.45)]';
const kindReal = 'border border-cyan/60 bg-(--cyan-soft) text-cyan';
const kindSize = (small?: boolean) => (small ? 'px-1.5 py-0.5 text-[9.5px]' : 'px-[9px] py-[3px] text-[10.5px]');

const err = 'text-xs text-red';
/* the small uppercase label over a control in the simulation bar */
const optLabel = 'font-mono text-[10.5px] leading-[normal] font-semibold tracking-[0.06em] text-dim uppercase';

/**
 * Every case says which kind it is, everywhere, matching the server:
 * SIMULATED (made by the simulator), LIVE TEST (started from the dashboard; the team plays the
 * ambulance and the hospital desk) or REAL (a phone report, ride mode, a camera or an SMS).
 */
export function CaseKind({ c, small }: { c: Pick<Case, 'sim' | 'source'>; small?: boolean }) {
  if (c.sim) {
    return (
      <span className={cx(kind, kindSim, kindSize(small))} title="Made by the simulator, which plays every role">
        ◆ SIMULATED
      </span>
    );
  }
  if (c.source === 'live_test') {
    return (
      <span className={cx(kind, kindLive, kindSize(small))} title="Started from the dashboard: the team answers as the ambulance and the hospital desk">
        ● LIVE TEST
      </span>
    );
  }
  return (
    <span
      className={cx(kind, kindReal, kindSize(small))}
      title="Reported by a phone, ride mode, a camera or SMS. If the team does not answer as the ambulance or hospital within 20 s, the simulator does"
    >
      ✚ REAL
    </span>
  );
}

function useNextIn() {
  const live = useLive();
  const now = useNow(1000) + live.offset;
  const ap = live.autopilot;
  // the server holds new crashes only while this many SIMULATED cases are open; real ones do not count
  const open = Object.values(live.cases).filter((c) => c.sim && c.status !== 'closed').length;
  if (!ap?.on || ap.next_at == null) return { ap, text: null as string | null };
  const full = open >= ap.max_open;
  const left = Math.max(0, Math.round(ap.next_at - now));
  return { ap, text: full ? `${open} open · waiting` : `next crash ${left}s` };
}

/** Compact autopilot switch for the navbar. */
export function AutopilotPill() {
  const { ap, text } = useNextIn();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!ap) return null;
  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.autopilot({ on: !ap.on });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      className={cx(
        'inline-flex min-h-10 items-center gap-2 rounded-full border px-3 py-[7px] font-body text-[12.5px] leading-[normal] font-semibold whitespace-nowrap transition-colors duration-150 hover:border-amber hover:text-text lg:min-h-0',
        ap.on ? 'border-green/60 bg-(--green-soft) text-text' : 'border-line-2 bg-panel text-muted',
      )}
      onClick={toggle}
      disabled={busy}
      title={
        error
          ? `Could not switch the autopilot: ${error}`
          : ap.on
            ? 'Autopilot is running the whole story. Click to stop.'
            : 'Run the whole story by itself: crashes, ambulances, hospitals, people'
      }
    >
      <span className={cx('size-2 shrink-0 rounded-full', ap.on ? 'animate-[blink_1.2s_ease-in-out_infinite] bg-green' : 'bg-dim')} aria-hidden />
      {ap.on ? <>Autopilot · {text}</> : <>▶ Autopilot</>}
      {error && (
        <span className="text-red" aria-live="polite">
          · failed
        </span>
      )}
    </button>
  );
}

/** Starts a live test case and opens it in the live demo. */
export function LiveTestButton({ size = 'md', onStarted }: { size?: 'sm' | 'md' | 'lg'; onStarted?: (c: Case) => void }) {
  const router = useRouter();
  const live = useLive();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const c = await api.liveTest();
      if (onStarted) onStarted(c);
      else router.push(`/demo?case=${c.id}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="inline-grid gap-1">
      <Button variant="green" size={size} onClick={start} disabled={busy || live.status !== 'live'} title="A real case: you play the driver phone and the hospital desk">
        ● Start a live test case
      </Button>
      {error && <small className={err}>{error}</small>}
    </span>
  );
}

const EVERY = [
  { value: '30', label: '30 s' },
  { value: '45', label: '45 s' },
  { value: '90', label: '90 s' },
];
const SPEED = [
  { value: '1', label: '1×' },
  { value: '2', label: '2×' },
  { value: '4', label: '4×' },
  { value: '8', label: '8×' },
];

/* the simulation bar: stacked on phones and tablets, three columns from xl */
const bar =
  'grid grid-cols-[minmax(0,1fr)] items-center gap-x-6 gap-y-4 rounded-card border bg-panel px-3.5 py-3.5 sm:px-[18px] sm:py-4 xl:grid-cols-[minmax(280px,1.3fr)_auto_auto]';
const barOff = 'border-line bg-[linear-gradient(100deg,rgba(255,176,32,0.08),rgba(45,212,239,0.05)_60%,transparent)]';
const barOn = 'border-green/45 bg-[linear-gradient(100deg,rgba(52,211,153,0.1),rgba(45,212,239,0.05)_60%,transparent)]';

/** Full simulation controls: autopilot, how often, how fast, one crash, or a live test. */
export function SimBar({ onCase }: { onCase?: (c: Case) => void }) {
  const live = useLive();
  const { ap, text } = useNextIn();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn();
      if (r && typeof r === 'object' && 'created_at' in r) onCase?.(r as Case);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (!ap) {
    return (
      <div className={cx(bar, barOff)}>
        <span className="muted">Simulation is switched off on the server (SIM_ENABLED=false). Live test cases still work.</span>
        <LiveTestButton onStarted={onCase} />
      </div>
    );
  }

  return (
    <div className={cx(bar, ap.on ? barOn : barOff)}>
      <div className="flex min-w-0 flex-wrap items-center gap-3.5">
        <Button variant={ap.on ? 'danger' : 'primary'} size="lg" disabled={busy || live.status !== 'live'} onClick={() => run(() => api.autopilot({ on: !ap.on }))}>
          {ap.on ? '■ Stop autopilot' : '▶ Start autopilot'}
        </Button>
        <div className="grid min-w-0 flex-1 basis-[220px] gap-[3px]">
          <strong className="font-display text-base">{ap.on ? 'Autopilot is running the whole story' : 'Autopilot is off'}</strong>
          <span className="text-[12.5px] text-muted">
            {ap.on
              ? `${text} · ${ap.made} made so far · the simulator plays every driver, hospital and person nearby`
              : `Press start: a simulated crash every ${ap.every_s} s (30–90 s, your choice), and every role answers by itself.`}
          </span>
        </div>
      </div>
      <div className="flex flex-wrap gap-4">
        <label className="grid gap-[5px]">
          <span className={optLabel}>New crash every</span>
          <Segmented label="New crash every" value={String(ap.every_s) as '30'} options={EVERY} onChange={(v) => run(() => api.autopilot({ every_s: Number(v) }))} />
        </label>
        <label className="grid gap-[5px]">
          <span className={optLabel}>Speed (vehicles, helpers)</span>
          <Segmented label="Simulation speed" value={String(ap.speed) as '4'} options={SPEED} onChange={(v) => run(() => api.autopilot({ speed: Number(v) }))} />
        </label>
      </div>
      <div className="flex flex-wrap justify-start gap-2.5 xl:justify-end">
        <Button variant="ghost" disabled={busy || live.status !== 'live'} onClick={() => run(api.simulateCrash)}>
          ⚡ One simulated crash
        </Button>
        <LiveTestButton onStarted={onCase} />
      </div>
      {error && <small className={err}>{error}</small>}
    </div>
  );
}
