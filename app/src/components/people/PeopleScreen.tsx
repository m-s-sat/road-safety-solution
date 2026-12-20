'use client';

import { useMemo, useState } from 'react';
import { Kpi, Kpis, PageHead } from '@/components/dash/Dash';
import * as d from '@/components/dash/styles';
import { Navbar } from '@/components/layout/Navbar';
import { LiveMap } from '@/components/map/LiveMap';
import { AlertRing, AmbulanceLayer, CaseLayer, HelperLayer, PhonesLayer, RoadLayer } from '@/components/map/layers';
import { PhoneFrame } from '@/components/sim/PhoneFrame';
import { CaseKind, LiveTestButton } from '@/components/sim/SimControls';
import { Button, Card, Chip, Notice, Pill, Segmented } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { cx } from '@/lib/cx';
import { ago, dist, mmss } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import { useLive } from '@/lib/live-store';
import { sourceLabel } from '@/lib/sim';
import type { Case, Helper, LatLon } from '@/lib/types';

type Screen = 'alert' | 'report' | 'check';
const PUBLIC_SOURCES = new Set(['report', 'detector', 'sms']);

/** The public: who reported, whose phone was alerted, who chose to help and where they are. */
export function PeopleScreen({ initialCase }: { initialCase?: string }) {
  const live = useLive();
  const now = useNow(1000) + live.offset;
  const [selId, setSelId] = useState<string | null>(initialCase ?? null);
  const [screen, setScreen] = useState<Screen>('alert');
  const [error, setError] = useState<string | null>(null);
  const simulate = () => {
    setError(null);
    api.simulateCrash().catch((e: unknown) => setError(errorText(e)));
  };

  const cases = useMemo(() => Object.values(live.cases).sort((a, b) => b.created_at - a.created_at), [live.cases]);
  const open = cases.filter((c) => c.status !== 'closed');
  const sel = (selId && live.cases[selId]) || open[0] || cases[0] || null;
  const radius = live.rules?.alert_radius_m ?? 2000;

  const helpers = useMemo(() => {
    const all: { c: Case; h: Helper }[] = [];
    for (const c of cases) for (const h of c.helpers) all.push({ c, h });
    return all.sort((a, b) => b.h.at - a.h.at);
  }, [cases]);
  const alerted = cases.reduce((t, c) => t + c.alerted, 0);
  const going = helpers.length;
  const arrived = helpers.filter((x) => x.h.arrived).length;
  const byPublic = cases.filter((c) => PUBLIC_SOURCES.has(c.source));
  const saved = alerted ? Math.round((1 - going / alerted) * 100) : null;

  const fit = useMemo<LatLon[]>(() => {
    if (!sel) return live.road ? [live.road.N[0], live.road.N[live.road.N.length - 1]] : [];
    const r = radius / 111_000;
    return [
      [sel.pos[0] - r, sel.pos[1] - r],
      [sel.pos[0] + r, sel.pos[1] + r],
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel?.id, live.ready]);

  const src = screen === 'alert' ? (sel ? `/alert?case=${sel.id}` : null) : screen === 'report' ? '/report' : '/check';
  const rings = open.map((c) => ({ center: c.pos, radius }));

  return (
    <>
      <Navbar />
      <main className={d.page}>
        <PageHead
          tone="amber"
          icon="people"
          kicker="Public nearby · bystanders, riders, drivers passing"
          title="People"
          lead={
            <>
              Who reported the crash, whose phone got the alert, and who chose to help. Nobody is asked to reply.{' '}
              <b>A route is made only for a person who taps “I’m going”</b>, never for everyone alerted.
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
          <Kpi label="Crashes reported by people" value={byPublic.length} meta="phone report · ride mode · SMS" tone="amber" />
          <Kpi label="Phones alerted" value={alerted} meta={`within ${radius / 1000} km of a crash · one-way`} tone="blue" />
          <Kpi label="Chose to help" value={going} meta={`${helpers.filter((x) => !x.h.sim).length} real · ${helpers.filter((x) => x.h.sim).length} simulated`} tone="amber" />
          <Kpi label="Reached the scene" value={arrived} meta="simulated people; real ones are not tracked" tone="green" />
          <Kpi label="Routes not made" value={saved == null ? '–' : `${saved}%`} meta={`${going} routes for ${alerted} alerted phones`} tone="cyan" />
        </Kpis>

        <div className={d.three}>
          {/* tablets: the two cards side by side across the top; xl: a column of their own */}
          <section className={cx(d.side, d.threeFirst, 'md:grid-cols-2 xl:grid-cols-1')} aria-label="Crashes">
            <Card title="Open crashes">
              {open.length === 0 ? (
                <p className="muted" style={{ fontSize: 13 }}>
                  None right now. Start the autopilot or make a crash.
                </p>
              ) : (
                <div className={cx(d.list, 'xl:max-h-[250px] xl:overflow-y-auto xl:pr-1')}>
                  {open.map((c) => (
                    <button key={c.id} type="button" className={cx(d.item, 'tone-amber', c.id === sel?.id ? d.itemOn : d.itemOff)} onClick={() => setSelId(c.id)}>
                      <div className={d.itemTop}>
                        <span className={d.itemId}>{c.id}</span>
                        <CaseKind c={c} small />
                      </div>
                      <div className={d.itemMeta}>
                        {sourceLabel(c)} · {c.alerted} alerted · {c.helpers.length} going
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </Card>
            <Card title="Who helps whom">
              <ul className={d.points}>
                <li>
                  <b>One-way alert.</b> Phones with the app open check the distance themselves, so the server never learns who is nearby.
                </li>
                <li>
                  <b>Route only on “I’m going”.</b> One road search per helper, shared through a cache by everyone near the same crash.
                </li>
                <li>
                  <b>Real people are not tracked.</b> A real helper stays where they tapped; only simulated people move on this map.
                </li>
                <li>
                  <b>Safety first.</b> Hazard lights on, stay off the carriageway; nobody uses a phone while riding or driving.
                </li>
              </ul>
            </Card>
          </section>

          <section className={d.mapCard} aria-label="People map">
            <div className={d.mapTop}>
              {sel && (
                <Chip on>
                  {sel.id} · {sel.alerted} phones alerted · {sel.helpers.length} going
                </Chip>
              )}
            </div>
            <LiveMap className={d.map} fit={fit} fitKey={`${sel?.id ?? 'none'}-${live.ready}`} maxFitZoom={14}>
              <RoadLayer road={live.road} />
              <PhonesLayer phones={live.simPhones} rings={rings} />
              {open.map((c) => (
                <AlertRing key={`ring-${c.id}`} center={c.pos} radius={radius} />
              ))}
              <AmbulanceLayer ambulances={Object.values(live.ambulances)} routes={false} />
              <HelperLayer helpers={open.flatMap((c) => c.helpers)} now={now} />
              <CaseLayer cases={open} selectedId={sel?.id} onSelect={setSelId} />
            </LiveMap>
            <div className={d.legend}>
              <span>
                <i className={d.sw} style={{ background: '#6b7a99' }} /> Simulated phone
              </span>
              <span>
                <i className={d.sw} style={{ background: 'var(--amber)' }} /> Alerted phone (inside the ring)
              </span>
              <span>
                <i className={d.sw} style={{ background: 'var(--amber)', boxShadow: '0 0 0 2px #0a1020, 0 0 0 4px var(--amber)' }} /> Going to help (dashed: their
                route)
              </span>
              <span>
                <i className={d.sw} style={{ background: 'var(--amber)', boxShadow: '0 0 0 2px #fff' }} /> Real person (tapped “I’m going”)
              </span>
              <span>
                <i className={d.sw} style={{ background: 'var(--green)' }} /> Helper at the scene
              </span>
            </div>
          </section>

          <aside className={d.side}>
            <Segmented
              label="Phone screen"
              value={screen}
              onChange={setScreen}
              options={[
                { value: 'alert', label: 'Nearby alert' },
                { value: 'report', label: 'Report' },
                { value: 'check', label: 'Ride mode' },
              ]}
            />
            <PhoneFrame
              src={src}
              title={screen === 'alert' ? 'A phone near the crash' : screen === 'report' ? 'A person at the scene' : 'A rider in ride mode'}
              tone="amber"
              height={600}
              caption={
                screen === 'alert'
                  ? sel
                    ? 'Spoken first aid, no reply needed. Tap “I’m going” to be a real helper: you get a route, and a white ring on the map.'
                    : 'Make a crash first: this phone then gets its alert.'
                  : screen === 'report'
                    ? 'Report a crash: it opens a REAL case (the simulator answers for the team after 20 s). Use real GPS or the demo spot.'
                    : 'Ride mode: the phone watches for a hard crash and asks “Are you OK?”.'
              }
            />
          </aside>
        </div>

        <div className={d.two}>
          <Card title="People going to help">
            {helpers.length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}>
                Nobody yet. A few simulated people choose to go a few seconds after each alert; a tester can tap “I’m going” on the alert phone.
              </p>
            ) : (
              <div className={d.scroll}>
                <table className={d.table}>
                  <thead>
                    <tr>
                      <th>Person</th>
                      <th>Case</th>
                      <th>By road</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {helpers.slice(0, 30).map(({ c, h }) => (
                      <tr key={`${c.id}-${h.id}`}>
                        <td>
                          <span className="mono">{h.id.slice(0, 8)}</span>{' '}
                          {h.sim ? <span className={d.tagViolet}>SIM</span> : <span className={d.tagGreen}>REAL</span>}
                        </td>
                        <td className="mono">{c.id}</td>
                        <td>
                          {dist(h.meters)} · {mmss(h.seconds)}
                        </td>
                        <td>
                          {h.arrived ? (
                            <Pill tone="green" dot>
                              At the scene
                            </Pill>
                          ) : h.sim && h.arrive_at != null && c.status !== 'closed' ? (
                            <Pill tone="amber" dot pulse>
                              On the way · {mmss(h.arrive_at - now)}
                            </Pill>
                          ) : (
                            <Pill tone="muted">{c.status === 'closed' ? 'Case closed' : 'Going · not tracked'}</Pill>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
          <Card title="Crashes reported by people">
            {byPublic.length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}>
                None yet. Simulated people report most autopilot crashes; open the Report phone to make a live one.
              </p>
            ) : (
              <div className={d.scroll}>
                <table className={d.table}>
                  <thead>
                    <tr>
                      <th>Case</th>
                      <th>How</th>
                      <th>Where</th>
                      <th>When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {byPublic.slice(0, 30).map((c) => (
                      <tr key={c.id}>
                        <td>
                          <span className="mono">{c.id}</span> <CaseKind c={c} small />
                        </td>
                        <td>{sourceLabel(c)}</td>
                        <td className="mono">{c.km != null ? `km ${c.km} ${c.direction ?? ''}` : '–'}</td>
                        <td className="muted">{ago(c.created_at, now)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      </main>
    </>
  );
}
