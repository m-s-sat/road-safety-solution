'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Segmented } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useNow } from '@/lib/hooks';
import { useLive } from '@/lib/live-store';
import type { Case } from '@/lib/types';
import s from './sim.module.css';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** "LIVE TEST" or "SIMULATED": every case says which it is, everywhere. */
export function CaseKind({ c, small }: { c: Pick<Case, 'sim'>; small?: boolean }) {
  return c.sim ? (
    <span className={cx(s.kind, s.kindSim, small && s.kindSm)} title="Made by the simulator, which plays every role">
      ◆ SIMULATED
    </span>
  ) : (
    <span className={cx(s.kind, s.kindLive, small && s.kindSm)} title="Started by a person; the team plays AMB-12 and the hospital desk">
      ● LIVE TEST
    </span>
  );
}

function useNextIn() {
  const live = useLive();
  const now = useNow(1000) + live.offset;
  const ap = live.autopilot;
  const open = Object.values(live.cases).filter((c) => c.status !== 'closed').length;
  if (!ap?.on || ap.next_at == null) return { ap, text: null as string | null };
  const full = open >= ap.max_open;
  const left = Math.max(0, Math.round(ap.next_at - now));
  return { ap, text: full ? `${open} open · waiting` : `next crash ${left}s` };
}

/** Compact autopilot switch for the navbar. */
export function AutopilotPill() {
  const { ap, text } = useNextIn();
  const [busy, setBusy] = useState(false);
  if (!ap) return null;
  const toggle = async () => {
    setBusy(true);
    await api.autopilot({ on: !ap.on }).catch(() => undefined);
    setBusy(false);
  };
  return (
    <button
      type="button"
      className={cx(s.pill, ap.on && s.pillOn)}
      onClick={toggle}
      disabled={busy}
      title={ap.on ? 'Autopilot is running the whole story. Click to stop.' : 'Run the whole story by itself: crashes, ambulances, hospitals, people'}
    >
      <span className={s.pillDot} aria-hidden />
      {ap.on ? <>Autopilot · {text}</> : <>▶ Autopilot</>}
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
      setError(e instanceof ApiError ? e.message : 'Server not reachable');
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className={s.liveBtnWrap}>
      <Button variant="green" size={size} onClick={start} disabled={busy || live.status !== 'live'} title="A real case: you play the driver phone and the hospital desk">
        ● Start a live test case
      </Button>
      {error && <small className={s.err}>{error}</small>}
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
      setError(e instanceof ApiError ? e.message : 'Server not reachable');
    } finally {
      setBusy(false);
    }
  };

  if (!ap) {
    return (
      <div className={s.bar}>
        <span className="muted">Simulation is switched off on the server (SIM_ENABLED=false). Live test cases still work.</span>
        <LiveTestButton onStarted={onCase} />
      </div>
    );
  }

  return (
    <div className={cx(s.bar, ap.on && s.barOn)}>
      <div className={s.barMain}>
        <Button variant={ap.on ? 'danger' : 'primary'} size="lg" disabled={busy || live.status !== 'live'} onClick={() => run(() => api.autopilot({ on: !ap.on }))}>
          {ap.on ? '■ Stop autopilot' : '▶ Start autopilot'}
        </Button>
        <div className={s.barText}>
          <strong>{ap.on ? 'Autopilot is running the whole story' : 'Autopilot is off'}</strong>
          <span>
            {ap.on
              ? `${text} · ${ap.made} made so far · the simulator plays every driver, hospital and person nearby`
              : 'Press start: a simulated crash every few seconds, and every role answers by itself.'}
          </span>
        </div>
      </div>
      <div className={s.barOpts}>
        <label className={s.opt}>
          <span>New crash every</span>
          <Segmented label="New crash every" value={String(ap.every_s) as '30'} options={EVERY} onChange={(v) => run(() => api.autopilot({ every_s: Number(v) }))} />
        </label>
        <label className={s.opt}>
          <span>Speed (vehicles, helpers)</span>
          <Segmented label="Simulation speed" value={String(ap.speed) as '4'} options={SPEED} onChange={(v) => run(() => api.autopilot({ speed: Number(v) }))} />
        </label>
      </div>
      <div className={s.barActions}>
        <Button variant="ghost" disabled={busy || live.status !== 'live'} onClick={() => run(api.simulateCrash)}>
          ⚡ One simulated crash
        </Button>
        <LiveTestButton onStarted={onCase} />
      </div>
      {error && <small className={s.err}>{error}</small>}
    </div>
  );
}
