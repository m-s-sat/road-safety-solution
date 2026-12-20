'use client';

import { useMemo, useState } from 'react';
import { Kpi, Kpis, PageHead } from '@/components/dash/Dash';
import * as d from '@/components/dash/styles';
import { Navbar } from '@/components/layout/Navbar';
import { LiveMap } from '@/components/map/LiveMap';
import { AmbulanceLayer, CaseLayer, HospitalLayer, RoadLayer, RoadworksLayer, RouteLine } from '@/components/map/layers';
import { PhoneFrame } from '@/components/sim/PhoneFrame';
import { CaseKind, LiveTestButton } from '@/components/sim/SimControls';
import { Button, Card, Notice, Pill } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { cx } from '@/lib/cx';
import { AMB_STATUS, clock, dist, mmss, OFFER_STATUS, type Tone } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import { useLive } from '@/lib/live-store';
import type { Ambulance, Case, LatLon, Offer } from '@/lib/types';

const ORDER: Record<Ambulance['status'], number> = { offered: 0, to_scene: 1, at_scene: 2, to_hospital: 3, available: 4 };
const TONE: Record<Ambulance['status'], Tone> = { offered: 'amber', to_scene: 'cyan', at_scene: 'red', to_hospital: 'green', available: 'muted' };

function label(a: Ambulance): string {
  if (a.status === 'available' && a.leg === 'base') return 'Returning to base';
  return AMB_STATUS[a.status];
}

/** The fleet: every ambulance, its job, its route, and its driver's phone running live. */
export function AmbulancesScreen({ initialId }: { initialId?: string }) {
  const live = useLive();
  const now = useNow(500) + live.offset;
  const [selId, setSelId] = useState<string | null>(initialId ?? null);
  const [error, setError] = useState<string | null>(null);
  const acceptS = live.rules?.ambulance_accept_s ?? 60;
  const simulate = () => {
    setError(null);
    api.simulateCrash().catch((e: unknown) => setError(errorText(e)));
  };

  const fleet = useMemo(
    () => Object.values(live.ambulances).sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.id.localeCompare(b.id)),
    [live.ambulances],
  );
  const cases = useMemo(() => Object.values(live.cases).sort((a, b) => b.created_at - a.created_at), [live.cases]);
  const open = cases.filter((c) => c.status !== 'closed');
  const hospitals = useMemo(() => Object.values(live.hospitals), [live.hospitals]);

  // every job offer ever made, newest first
  const offers = useMemo(() => {
    const all: { c: Case; o: Offer }[] = [];
    for (const c of cases) for (const o of c.offers) all.push({ c, o });
    return all.sort((a, b) => b.o.sent_at - a.o.sent_at);
  }, [cases]);
  const answered = offers.filter((x) => x.o.answered_at != null);
  const accepted = offers.filter((x) => x.o.status === 'accepted');
  const avgAnswer = answered.length ? answered.reduce((t, x) => t + (x.o.answered_at! - x.o.sent_at), 0) / answered.length : null;

  const sel = (selId && live.ambulances[selId]) || fleet.find((a) => a.status !== 'available') || live.ambulances[live.manual.ambulance] || fleet[0] || null;
  const selCase = sel?.case_id ? live.cases[sel.case_id] : null;
  const pendingFor = (a: Ambulance) => (a.status === 'offered' && a.case_id ? live.cases[a.case_id]?.offers.find((o) => o.ambulance_id === a.id && o.status === 'pending') : undefined);
  const selOffer = sel ? pendingFor(sel) : undefined;

  const fit = useMemo<LatLon[]>(() => {
    if (!sel) return live.road ? [live.road.N[0], live.road.N[live.road.N.length - 1]] : [];
    const pts: LatLon[] = [sel.pos];
    if (selCase) pts.push(selCase.pos);
    if (selCase?.hospital_id && live.hospitals[selCase.hospital_id]) pts.push(live.hospitals[selCase.hospital_id].pos);
    return pts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel?.id, selCase?.id, live.ready]);

  const count = (f: (a: Ambulance) => boolean) => fleet.filter(f).length;
  const isMine = (id: string) => id === live.manual.ambulance;

  return (
    <>
      <Navbar />
      <main className={d.page}>
        <PageHead
          tone="cyan"
          icon="ambulance"
          kicker={`Fleet · ${fleet.length} ambulances on NH16 · ${clock(now)}`}
          title="Ambulances"
          lead={
            <>
              Every ambulance, its job and its route, with its driver&apos;s phone running live on the right. The fastest free one gets {acceptS} seconds to
              accept, then the next. <b>{live.manual.ambulance}</b> is the team&apos;s: in a live test case a person answers it; on a real case the simulator
              answers for it if nobody does within 20 s.
            </>
          }
          actions={
            <>
              <Button variant="ghost" onClick={simulate} disabled={live.status !== 'live'}>
                ⚡ Simulated crash
              </Button>
              <LiveTestButton />
            </>
          }
        />
        {live.status === 'offline' && <Notice tone="red">The server is not reachable. Start it (see README). Retrying…</Notice>}
        {error && <Notice tone="red">Could not make a simulated crash: {error}</Notice>}

        <Kpis>
          <Kpi label="Free" value={count((a) => a.status === 'available')} meta={`${count((a) => a.status === 'available' && a.leg === 'base')} driving back to base`} tone="muted" />
          <Kpi label="Job offered" value={count((a) => a.status === 'offered')} meta={`${acceptS} s to accept`} tone="amber" />
          <Kpi label="To the crash" value={count((a) => a.status === 'to_scene')} tone="cyan" />
          <Kpi label="At the scene" value={count((a) => a.status === 'at_scene')} tone="red" />
          <Kpi label="To hospital" value={count((a) => a.status === 'to_hospital')} meta="bed already held" tone="green" />
          <Kpi
            label="Offers accepted"
            value={offers.length ? `${Math.round((accepted.length / offers.length) * 100)}%` : '–'}
            meta={`${accepted.length} of ${offers.length} · avg answer ${avgAnswer == null ? '–' : `${Math.round(avgAnswer)} s`}`}
            tone="blue"
          />
        </Kpis>

        <div className={d.three}>
          {/* phones: one column, as long as the fleet; tablets: 2 or 3 across; xl: its own scrolling column */}
          <section
            aria-label="Fleet"
            className={cx(d.list, d.threeFirst, 'sm:grid-cols-2 lg:grid-cols-3 xl:max-h-[640px] xl:grid-cols-1 xl:content-start xl:overflow-y-auto xl:pr-1')}
          >
            {fleet.map((a) => {
              const c = a.case_id ? live.cases[a.case_id] : null;
              const off = pendingFor(a);
              return (
                <button key={a.id} type="button" className={cx(d.item, 'tone-cyan', a.id === sel?.id ? d.itemOn : d.itemOff)} onClick={() => setSelId(a.id)}>
                  <div className={d.itemTop}>
                    <span className={d.itemId}>{a.id}</span>
                    <Pill tone={TONE[a.status]} dot pulse={a.status === 'offered'}>
                      {label(a)}
                    </Pill>
                    {isMine(a.id) ? <span className={d.tagGreen}>TEAM · LIVE TEST</span> : <span className={d.tagViolet}>SIM DRIVER</span>}
                    {a.gps_live && <span className={d.tagGreen}>LIVE GPS</span>}
                  </div>
                  <div className={d.itemMeta}>
                    {off ? (
                      <>
                        Offer for {a.case_id} · <b className="mono">{mmss(off.deadline - now)}</b> left to accept
                      </>
                    ) : c ? (
                      <>
                        {c.id} · {a.leg === 'hospital' ? `to ${live.hospitals[c.hospital_id ?? '']?.name ?? 'hospital'}` : a.leg === 'scene' ? 'to the crash' : label(a)}
                        {a.eta_s != null && (
                          <>
                            {' '}
                            · ETA <b className="mono">{mmss(a.eta_s)}</b>
                          </>
                        )}
                      </>
                    ) : (
                      <>Base at km {a.km}{a.eta_s != null && a.leg === 'base' ? ` · back in ${mmss(a.eta_s)}` : ''}</>
                    )}
                  </div>
                  {c && (
                    <div className={d.itemTop}>
                      <CaseKind c={c} small />
                      <span className={d.itemMeta}>{c.severity} · km {c.km}</span>
                    </div>
                  )}
                </button>
              );
            })}
          </section>

          <section className={d.mapCard} aria-label="Fleet map">
            <LiveMap className={d.map} fit={fit} fitKey={`${sel?.id ?? 'none'}-${selCase?.id ?? ''}-${live.ready}`} maxFitZoom={13}>
              <RoadLayer road={live.road} />
              <RoadworksLayer works={live.traffic?.roadworks ?? []} />
              <HospitalLayer hospitals={hospitals} />
              {selOffer && <RouteLine points={selOffer.route} tone="amber" />}
              {selCase && sel?.leg !== 'hospital' && selCase.status !== 'closed' && <RouteLine points={selCase.route_hospital} tone="green" />}
              <AmbulanceLayer ambulances={fleet} highlight={sel?.id} />
              <CaseLayer cases={open} selectedId={selCase?.id} />
            </LiveMap>
            <div className={d.legend}>
              <span>
                <i className={d.sw} style={{ background: 'var(--cyan)' }} /> Ambulance (dotted: its route)
              </span>
              <span>
                <i className={d.sw} style={{ background: 'var(--amber)' }} /> Route offered, waiting for an answer
              </span>
              <span>
                <i className={d.sw} style={{ background: 'var(--green)' }} /> Route on to the held bed
              </span>
              <span>
                <i className={d.sw} style={{ background: 'var(--red)' }} /> Open crash
              </span>
            </div>
          </section>

          <aside className={d.side}>
            <PhoneFrame
              src={sel ? `/driver?id=${sel.id}` : null}
              title={sel ? `${sel.id} · driver's phone` : "Driver's phone"}
              tone="cyan"
              height={600}
              caption={
                sel && isMine(sel.id)
                  ? 'The team’s ambulance. In a live test case nobody answers for it: tap Accept here or on a real phone. On a real case the simulator answers after 20 s.'
                  : 'A simulated driver answers this phone, a few seconds after the offer. It is the real driver screen.'
              }
            />
          </aside>
        </div>

        <Card title="Every job offer" action={<span className="muted" style={{ fontSize: 12 }}>declines and missed offers are reported to the operator and NHAI</span>}>
          {offers.length === 0 ? (
            <p className="muted" style={{ fontSize: 13 }}>
              No offers yet. Start the autopilot, make a simulated crash, or start a live test case.
            </p>
          ) : (
            <div className={d.scroll}>
              <table className={d.table}>
                <thead>
                  <tr>
                    <th>Sent</th>
                    <th>Case</th>
                    <th>Ambulance</th>
                    <th>Drive to crash</th>
                    <th>Answer</th>
                    <th>Took</th>
                  </tr>
                </thead>
                <tbody>
                  {offers.slice(0, 40).map(({ c, o }) => (
                    <tr key={`${c.id}-${o.ambulance_id}-${o.sent_at}`}>
                      <td className="mono muted">{clock(o.sent_at)}</td>
                      <td>
                        <span className="mono">{c.id}</span> <CaseKind c={c} small />
                      </td>
                      <td className="mono">{o.ambulance_id}</td>
                      <td>
                        {mmss(o.eta_s)} · {dist(o.meters)}
                      </td>
                      <td>
                        <Pill tone={OFFER_STATUS[o.status].tone} dot pulse={o.status === 'pending'}>
                          {o.status === 'pending' ? `${OFFER_STATUS[o.status].label} · ${mmss(o.deadline - now)}` : OFFER_STATUS[o.status].label}
                        </Pill>{' '}
                        {o.reason && <span className="muted">{o.reason}</span>}
                      </td>
                      <td className="mono muted">{o.answered_at ? `${Math.round(o.answered_at - o.sent_at)} s` : o.status === 'expired' ? `${Math.round(o.deadline - o.sent_at)} s · no answer` : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </main>
    </>
  );
}
