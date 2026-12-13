'use client';

import { useEffect, useMemo, useState } from 'react';
import { Navbar } from '@/components/layout/Navbar';
import { LiveMap } from '@/components/map/LiveMap';
import { AmbulanceLayer, GateLayer, HotspotLayer, RoadLayer } from '@/components/map/layers';
import { Line, Marker } from '@/components/map/primitives';
import { Card, Notice, Pill, Segmented } from '@/components/ui';
import { api } from '@/lib/api';
import { mins } from '@/lib/format';
import { useLive } from '@/lib/live-store';
import type { Planning, Slot } from '@/lib/types';
import s from '../control/control.module.css';
import p from './planning.module.css';

const SLOTS: { value: Slot; label: string }[] = [
  { value: 'night', label: 'Night' },
  { value: 'morning', label: 'Morning' },
  { value: 'day', label: 'Afternoon' },
  { value: 'eve', label: '6–12 pm · peak' },
];

export function PlanningScreen() {
  const live = useLive();
  const [slot, setSlot] = useState<Slot>('eve');
  const [plan, setPlan] = useState<Planning | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    setError(null);
    api
      .planning(slot)
      .then((r) => !stale && setPlan(r))
      .catch((e: unknown) => !stale && setError(e instanceof Error ? e.message : 'Could not load the plan'));
    return () => {
      stale = true;
    };
  }, [slot, live.ready]);

  const ambulances = useMemo(() => Object.values(live.ambulances), [live.ambulances]);
  const hospitals = useMemo(
    () => Object.values(live.hospitals).sort((a, b) => (b.truth ?? -1) - (a.truth ?? -1)),
    [live.hospitals],
  );

  return (
    <>
      <Navbar />
      <main className={s.page}>
        <header className={s.head}>
          <div>
            <p className={s.kicker} style={{ color: 'var(--violet)' }}>
              Planning · past crashes are simulated
            </p>
            <h1>Where ambulances should wait</h1>
          </div>
          <Segmented label="Time of day" value={slot} options={SLOTS} onChange={setSlot} />
        </header>
        {error && <Notice tone="red">{error}</Notice>}

        <div className={s.grid}>
          <section className={s.mapCard} aria-label="Coverage map">
            <LiveMap className={s.map} fit={live.road ? [live.road.N[0], live.road.N[live.road.N.length - 1]] : []} fitKey={String(live.ready)}>
              <RoadLayer road={live.road} />
              <HotspotLayer hotspots={plan?.hotspots ?? []} />
              <GateLayer gates={live.gates} />
              <AmbulanceLayer ambulances={ambulances} routes={false} />
              {plan?.moves.map((m) => (
                <Line key={`m-${m.ambulance_id}`} points={[m.from_pos, m.to_pos]} color="#ffb020" weight={3} dash="6 8" glow />
              ))}
              {plan?.moves.map((m) => (
                <Marker key={`p-${m.ambulance_id}`} pos={m.to_pos} html='<div class="gh-post"></div>' tip={`${m.ambulance_id} waits here (${m.to})`} />
              ))}
            </LiveMap>
            <div className={s.legend}>
              <span>
                <i className={s.sw} style={{ background: 'rgba(255,90,106,.5)' }} /> Hotspot (size = share of crashes)
              </span>
              <span>
                <i className={s.sw} style={{ border: '2px dashed var(--amber)' }} /> Suggested waiting point
              </span>
            </div>
          </section>

          <div className={s.side}>
            <Card title={`Highway reached within ${plan?.limit_min ?? 10} min`}>
              <div className={p.cover}>
                <div>
                  <div className={p.big} style={{ color: 'var(--muted)' }}>
                    {plan ? `${plan.coverage_before}%` : '–'}
                  </div>
                  <div className={p.label}>ambulances at base</div>
                </div>
                <div className={p.arrow}>→</div>
                <div>
                  <div className={p.big} style={{ color: 'var(--green)' }}>
                    {plan ? `${plan.coverage_after}%` : '–'}
                  </div>
                  <div className={p.label}>with the moves below</div>
                </div>
              </div>
              <p className={p.note}>Share of this slot&apos;s crash hotspots an ambulance can reach in time. Greedy maximum coverage, worked out on the road graph.</p>
            </Card>

            <Card title="Rotation for this slot">
              {plan && plan.moves.length === 0 && <p className="muted">No move improves coverage for this slot.</p>}
              <div className={p.moves}>
                {plan?.moves.map((m) => (
                  <div key={m.ambulance_id} className={p.move}>
                    <span className="mono" style={{ color: 'var(--cyan)', fontWeight: 700 }}>
                      {m.ambulance_id}
                    </span>
                    <span>
                      wait at <b>{m.to}</b> · km {m.to_km}
                    </span>
                    <Pill tone="green">+{m.gain_pct}%</Pill>
                  </div>
                ))}
              </div>
              <p className={p.note}>Rule: {plan?.rule ?? 'An ambulance moves only if its home area can still be reached within 10 min.'}</p>
            </Card>

            <Card title="Median emergency gates">
              <table className={p.table}>
                <thead>
                  <tr>
                    <th>Gate</th>
                    <th>km</th>
                    <th>Saves</th>
                    <th>Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {live.gates.map((g) => (
                    <tr key={g.id}>
                      <td className="mono">{g.id}</td>
                      <td className="mono">{g.km}</td>
                      <td>{mins(g.saves_s)} per crossing</td>
                      <td className="muted">{g.cost ?? 'from state SoR'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        </div>

        <Card title="Hospital record · who answers honestly" action={<Pill tone="violet">simulated history</Pill>}>
          <div style={{ overflowX: 'auto' }}>
            <table className={p.table}>
              <thead>
                <tr>
                  <th>Hospital</th>
                  <th>Truth score</th>
                  <th>Asked</th>
                  <th>Yes</th>
                  <th>No reply</th>
                  <th>Said full with beds free</th>
                  <th>Avg reply</th>
                </tr>
              </thead>
              <tbody>
                {hospitals.map((h) => (
                  <tr key={h.id}>
                    <td>{h.name}</td>
                    <td>
                      <Pill tone={h.truth == null ? 'muted' : h.truth >= 75 ? 'green' : h.truth >= 50 ? 'amber' : 'red'}>{h.truth ?? '–'}</Pill>
                    </td>
                    <td className="mono">{h.record.asked}</td>
                    <td className="mono">{h.record.yes}</td>
                    <td className="mono">{h.record.expired}</td>
                    <td className="mono">{h.record.full_but_free}</td>
                    <td className="mono">{h.record.avg_reply_s != null ? `${h.record.avg_reply_s} s` : '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </main>
    </>
  );
}
