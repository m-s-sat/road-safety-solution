'use client';

import { useState } from 'react';
import { Button, Card, Notice, Pill, Segmented, SimBadge } from '@/components/ui';
import { api } from '@/lib/api';
import { clock } from '@/lib/format';
import type { Direction, Traffic } from '@/lib/types';

const SLOT_LABEL: Record<string, string> = { night: 'night', morning: 'morning', day: 'daytime', eve: 'evening' };
const STRETCH_LABEL: Record<string, string> = { town: 'Town', open: 'Open highway', local: 'Side roads' };

const field = 'grid gap-1 text-[12.5px] text-muted';
const input =
  'min-h-10 w-full rounded-[10px] border border-line bg-bg-2 px-3 py-2 font-mono text-[14px] text-text outline-none focus:border-cyan';

/** Drive times count traffic and roadworks. The operator marks a stretch slow or closed here;
 *  every route changes at once, and an ambulance already driving into a closed stretch is
 *  re-routed onto the other carriageway. */
export function RoadworksCard({ traffic, kmRange }: { traffic: Traffic | null; kmRange: [number, number] | null }) {
  const [side, setSide] = useState<Direction>('N');
  const [kind, setKind] = useState<'closed' | 'slow'>('closed');
  const [from, setFrom] = useState('342');
  const [to, setTo] = useState('344');
  const [minutes, setMinutes] = useState<'30' | '60' | '120'>('60');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function mark() {
    setBusy(true);
    setError(null);
    try {
      await api.addRoadworks({ side, from_km: Number(from), to_km: Number(to), kind, minutes: Number(minutes) });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the server');
    } finally {
      setBusy(false);
    }
  }

  async function clear(id: string) {
    setError(null);
    try {
      await api.clearRoadworks(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the server');
    }
  }

  const factors = traffic ? Object.entries(traffic.factors).filter(([k]) => k in STRETCH_LABEL) : [];
  const [lo, hi] = kmRange ?? [0, 2000];

  return (
    <Card title="Roadworks and traffic">
      <div className="grid gap-3.5">
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span>
            Traffic now: <b>{traffic?.slot ? SLOT_LABEL[traffic.slot] : '…'}</b>
          </span>
          {factors.map(([k, f]) => (
            <Pill key={k} tone={f >= 1.5 ? 'red' : f > 1.05 ? 'amber' : 'muted'}>
              {STRETCH_LABEL[k]} ×{f.toFixed(2).replace(/0$/, '')}
            </Pill>
          ))}
          <SimBadge label="SIMULATED TRAFFIC" />
        </div>

        {traffic && traffic.roadworks.length > 0 && (
          <div className="grid gap-1.5">
            {traffic.roadworks.map((w) => (
              <div key={w.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-bg-2 px-3 py-2 text-[13px]">
                <span className="min-w-0">
                  <Pill tone={w.kind === 'closed' ? 'red' : 'amber'}>{w.kind === 'closed' ? 'Closed' : 'Slow'}</Pill>{' '}
                  <b>{w.side === 'N' ? 'Northbound' : 'Southbound'}</b> km {w.from_km}–{w.to_km}
                  <span className="muted"> · until {clock(w.until)}{w.sim ? ' · simulated' : ''}</span>
                </span>
                <Button onClick={() => clear(w.id)}>Clear</Button>
              </div>
            ))}
          </div>
        )}

        <div className="grid gap-2.5">
          <div className="flex flex-wrap gap-2">
            <Segmented label="Side" value={side} onChange={setSide} options={[{ value: 'N', label: 'Northbound (N)' }, { value: 'S', label: 'Southbound (S)' }]} />
            <Segmented label="Kind" value={kind} onChange={setKind} options={[{ value: 'closed', label: 'Closed' }, { value: 'slow', label: 'Slow (one lane)' }]} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <label className={field}>
              From km
              <input className={input} type="number" inputMode="decimal" step="0.5" min={lo} max={hi} value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className={field}>
              To km
              <input className={input} type="number" inputMode="decimal" step="0.5" min={lo} max={hi} value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <div className={field}>
              For
              <Segmented label="How long" value={minutes} onChange={setMinutes} options={[{ value: '30', label: '30 m' }, { value: '60', label: '1 h' }, { value: '120', label: '2 h' }]} />
            </div>
          </div>
          <p className="muted text-[12.5px]">
            {kind === 'closed'
              ? 'Closed: traffic, ambulances included, is diverted onto the other carriageway, both ways, with crossovers at the ends.'
              : 'Slow: one lane open, so that stretch takes twice as long.'}{' '}
            Every route changes at once.
          </p>
          <div>
            <Button variant="primary" onClick={mark} disabled={busy || !from || !to}>
              Mark roadworks
            </Button>
          </div>
          {error && <Notice tone="red">{error}</Notice>}
        </div>
      </div>
    </Card>
  );
}
