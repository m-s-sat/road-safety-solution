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

// page shell (same look on /control, /planning and /cameras)
// stagger: the page's sections arrive one after another
const page = 'stagger mx-auto grid max-w-[1480px] grid-cols-1 gap-[18px] px-3.5 pt-4 pb-10 md:px-6 md:pt-[22px] md:pb-12';
// the time-of-day switch may not widen the page on a phone: it scrolls inside itself instead
const head = 'flex flex-wrap items-end justify-between gap-4 [&>[role=radiogroup]]:max-w-full [&>[role=radiogroup]]:overflow-x-auto';
const kicker = 'mb-1.5 font-mono text-[12px] font-semibold leading-[normal] tracking-[0.08em] uppercase';
const title = 'text-2xl md:text-[length:clamp(26px,3vw,34px)]';

// map + side cards: one column on phones, map over two card columns on tablets, map | cards from 1024 px
const grid = 'grid grid-cols-1 items-start gap-[18px] lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_400px]';
const mapCard = 'relative min-w-0 overflow-hidden rounded-card border border-line bg-panel shadow-card';
const map = 'h-[55vh] min-h-[300px] md:h-[560px] lg:h-[640px]';
// on phones the legend sits under the map; from 768 px it floats on it
const legend =
  'relative z-[500] flex flex-wrap gap-x-3.5 gap-y-1.5 border-t border-line bg-bg/82 px-3 py-2 text-[11.5px] text-muted md:absolute md:bottom-3 md:left-3 md:max-w-[calc(100%-80px)] md:rounded-card-sm md:border';
const legendItem = 'inline-flex items-center gap-1.5';
const sw = 'inline-block size-3 rounded-full';
const side = 'grid min-w-0 grid-cols-1 gap-3.5 md:grid-cols-2 lg:max-h-[640px] lg:grid-cols-1 lg:overflow-y-auto lg:pr-0.5';

const big = 'font-mono text-[36px] font-bold leading-none xs:text-[44px]';
const bigLabel = 'mt-1.5 text-[12px] text-muted';
const note = 'mt-3 text-[12.5px] leading-normal text-dim';
const table = 'w-full border-collapse text-[13.5px]';
const th = 'border-b border-line p-2 text-left text-[11.5px] font-bold tracking-[0.05em] whitespace-nowrap text-dim uppercase';
const td = 'border-b border-line/60 px-2 py-[9px]';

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
      <main className={page}>
        <header className={head}>
          <div>
            <p className={`${kicker} text-violet`}>Planning · past crashes are simulated</p>
            <h1 className={title}>Where ambulances should wait</h1>
          </div>
          <Segmented label="Time of day" value={slot} options={SLOTS} onChange={setSlot} />
        </header>
        {error && <Notice tone="red">{error}</Notice>}

        <div className={grid}>
          <section className={mapCard} aria-label="Coverage map">
            <LiveMap className={map} fit={live.road ? [live.road.N[0], live.road.N[live.road.N.length - 1]] : []} fitKey={String(live.ready)}>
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
            <div className={legend}>
              <span className={legendItem}>
                <i className={sw} style={{ background: 'rgba(255,90,106,.5)' }} /> Hotspot (size = share of crashes)
              </span>
              <span className={legendItem}>
                <i className={sw} style={{ border: '2px dashed var(--amber)' }} /> Suggested waiting point
              </span>
            </div>
          </section>

          <div className={side}>
            <Card title={`Highway reached within ${plan?.limit_min ?? 10} min`}>
              <div className="flex items-center gap-3 xs:gap-[18px]">
                <div>
                  <div className={`${big} text-muted`}>{plan ? `${plan.coverage_before}%` : '–'}</div>
                  <div className={bigLabel}>ambulances at base</div>
                </div>
                <div className="text-[26px] text-dim">→</div>
                <div>
                  <div className={`${big} text-green`}>{plan ? `${plan.coverage_after}%` : '–'}</div>
                  <div className={bigLabel}>with the moves below</div>
                </div>
              </div>
              <p className={note}>Share of this slot&apos;s crash hotspots an ambulance can reach in time. Greedy maximum coverage, worked out on the road graph.</p>
            </Card>

            <Card title="Rotation for this slot">
              {plan && plan.moves.length === 0 && <p className="muted">No move improves coverage for this slot.</p>}
              <div className="grid gap-1.5">
                {plan?.moves.map((m) => (
                  <div
                    key={m.ambulance_id}
                    className="grid grid-cols-[70px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-[10px] border border-line bg-bg-2 px-2.5 py-[9px] text-[13.5px]"
                  >
                    <span className="mono font-bold text-cyan">{m.ambulance_id}</span>
                    <span>
                      wait at <b>{m.to}</b> · km {m.to_km}
                    </span>
                    <Pill tone="green">+{m.gain_pct}%</Pill>
                  </div>
                ))}
              </div>
              <p className={note}>Rule: {plan?.rule ?? 'An ambulance moves only if its home area can still be reached within 10 min.'}</p>
            </Card>

            <Card title="Median emergency gates" className="md:col-span-2 lg:col-span-1">
              <table className={table}>
                <thead>
                  <tr>
                    <th className={th}>Gate</th>
                    <th className={th}>km</th>
                    <th className={th}>Saves</th>
                    <th className={th}>Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {live.gates.map((g) => (
                    <tr key={g.id}>
                      <td className={`${td} mono`}>{g.id}</td>
                      <td className={`${td} mono`}>{g.km}</td>
                      <td className={td}>{mins(g.saves_s)} per crossing</td>
                      <td className={`${td} muted`}>{g.cost ?? 'from state SoR'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        </div>

        <Card title="Hospital record · who answers honestly" action={<Pill tone="violet">simulated history</Pill>}>
          {/* scrolls sideways inside the card on small screens */}
          <div className="overflow-x-auto">
            <table className={table}>
              <thead>
                <tr>
                  <th className={th}>Hospital</th>
                  <th className={th}>Truth score</th>
                  <th className={th}>Asked</th>
                  <th className={th}>Yes</th>
                  <th className={th}>No reply</th>
                  <th className={th}>Said full with beds free</th>
                  <th className={th}>Avg reply</th>
                </tr>
              </thead>
              <tbody>
                {hospitals.map((h) => (
                  <tr key={h.id}>
                    <td className={`${td} min-w-[160px]`}>{h.name}</td>
                    <td className={td}>
                      <Pill tone={h.truth == null ? 'muted' : h.truth >= 75 ? 'green' : h.truth >= 50 ? 'amber' : 'red'}>{h.truth ?? '–'}</Pill>
                    </td>
                    <td className={`${td} mono`}>{h.record.asked}</td>
                    <td className={`${td} mono`}>{h.record.yes}</td>
                    <td className={`${td} mono`}>{h.record.expired}</td>
                    <td className={`${td} mono`}>{h.record.full_but_free}</td>
                    <td className={`${td} mono whitespace-nowrap`}>{h.record.avg_reply_s != null ? `${h.record.avg_reply_s} s` : '–'}</td>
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
