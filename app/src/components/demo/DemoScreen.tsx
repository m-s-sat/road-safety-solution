'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PageHead } from '@/components/dash/Dash';
import d from '@/components/dash/dash.module.css';
import { DESK_LINKS } from '@/components/layout/links';
import { Navbar } from '@/components/layout/Navbar';
import { RoleIcon } from '@/components/layout/RoleIcon';
import { LiveMap } from '@/components/map/LiveMap';
import {
  AlertRing,
  AmbulanceLayer,
  CameraLayer,
  CaseLayer,
  HelperLayer,
  HospitalLayer,
  RoadLayer,
  RouteLine,
  type HospitalMark,
} from '@/components/map/layers';
import { PhoneFrame } from '@/components/sim/PhoneFrame';
import { CaseKind, SimBar } from '@/components/sim/SimControls';
import { LiveTestGuide, StoryStrip } from '@/components/sim/Story';
import { Card, Empty, Notice, Pill, Toggle } from '@/components/ui';
import { ASK_STATUS, clock, mmss, SEVERITY, where } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import { useLive } from '@/lib/live-store';
import { sourceLabel } from '@/lib/sim';
import type { Case, LatLon } from '@/lib/types';
import s from './demo.module.css';

/**
 * The panel's page: one case at a time as a story, the map, and the two phones that matter
 * (the ambulance driver and a person nearby) running live. Autopilot plays everyone; a live
 * test case lets the team play the driver, the hospital desk and the bystander.
 */
export function DemoScreen({ initialCase }: { initialCase?: string }) {
  const live = useLive();
  const now = useNow(500) + live.offset;
  const [selId, setSelId] = useState<string | null>(initialCase ?? null);
  const [follow, setFollow] = useState(!initialCase);

  const cases = useMemo(() => Object.values(live.cases).sort((a, b) => b.created_at - a.created_at), [live.cases]);
  const open = cases.filter((c) => c.status !== 'closed');
  const recent = useMemo(() => [...open, ...cases.filter((c) => c.status === 'closed').slice(0, 3)], [open, cases]);

  // follow the newest case as it appears (unless someone picked one by hand)
  const newest = cases[0]?.id;
  const seen = useRef(newest);
  useEffect(() => {
    if (follow && newest && newest !== seen.current) setSelId(newest);
    seen.current = newest;
  }, [newest, follow]);

  const c: Case | null = (selId && live.cases[selId]) || open[0] || cases[0] || null;
  const pending = c?.offers.find((o) => o.status === 'pending');
  const ambId = c?.ambulance_id ?? pending?.ambulance_id ?? (c && !c.sim ? live.manual.ambulance : null);
  const marks = useMemo(() => {
    const m: Record<string, HospitalMark> = {};
    if (!c) return m;
    for (const a of c.asks) m[a.hospital_id] = a.status;
    if (c.skipped) m[c.skipped.id] = 'skipped';
    return m;
  }, [c]);

  const fit = useMemo<LatLon[]>(() => {
    if (!c) return live.road ? [live.road.N[0], live.road.N[live.road.N.length - 1]] : [];
    const pts: LatLon[] = [c.pos];
    const amb = ambId ? live.ambulances[ambId] : null;
    if (amb) pts.push(amb.pos);
    if (c.hospital_id && live.hospitals[c.hospital_id]) pts.push(live.hospitals[c.hospital_id].pos);
    return pts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c?.id, ambId, c?.hospital_id, live.ready]);

  const pick = (id: string) => {
    setSelId(id);
    setFollow(false);
  };

  return (
    <>
      <Navbar />
      <main className={d.page}>
        <PageHead
          tone="brand"
          icon="demo"
          kicker="For the panel · everything on one page"
          title="Live demo"
          lead={
            <>
              A crash is found, the fastest ambulance and a bed are booked at the same moment, people nearby get first aid. Watch it as a story below. Every
              case says whether it is <CaseKind c={{ sim: true }} small /> (the simulator plays everyone) or a <CaseKind c={{ sim: false }} small /> (you play
              the driver, the hospital desk and the bystander).
            </>
          }
        />

        <nav className={s.roles} aria-label="Who's who">
          {DESK_LINKS.filter((l) => l.href !== '/demo').map((l) => (
            <Link key={l.href} href={l.href} className={`${s.role} tone-${l.tone}`}>
              <span className={s.roleIcon}>
                <RoleIcon kind={l.icon} size={18} />
              </span>
              <span>
                <strong>{l.label}</strong>
                <small>{l.who}</small>
              </span>
            </Link>
          ))}
        </nav>

        <SimBar onCase={(x) => pick(x.id)} />
        {live.status === 'offline' && <Notice tone="red">The server is not reachable. Start it (see README). Retrying…</Notice>}

        <div className={s.caseBar}>
          <div className={s.caseChips}>
            {recent.length === 0 && <span className="muted">No cases yet: start the autopilot or a live test case.</span>}
            {recent.map((x) => (
              <button key={x.id} type="button" className={`${s.caseChip} ${x.id === c?.id ? s.caseChipOn : ''} ${x.status === 'closed' ? s.caseDone : ''}`} onClick={() => pick(x.id)}>
                <i className={s.sev} style={{ background: `var(--${SEVERITY[x.severity].tone})` }} />
                <span className="mono">{x.id}</span>
                <CaseKind c={x} small />
                {x.status === 'closed' && <small>done</small>}
              </button>
            ))}
          </div>
          <Toggle checked={follow} onChange={setFollow}>
            Follow the newest case
          </Toggle>
        </div>

        {c ? (
          <>
            <div className={s.caseHead}>
              <h2>
                {c.id} <Pill tone={SEVERITY[c.severity].tone}>{SEVERITY[c.severity].label}</Pill> <CaseKind c={c} />
              </h2>
              <span className="muted">
                {sourceLabel(c)} · {where(c.km, c.direction)} · {clock(c.created_at)}
              </span>
            </div>
            <StoryStrip c={c} now={now} />
          </>
        ) : null}

        <div className={s.main}>
          <section className={d.mapCard} aria-label="Live map">
            <LiveMap className={s.map} fit={fit} fitKey={`${c?.id ?? 'none'}-${ambId ?? ''}-${c?.hospital_id ?? ''}-${live.ready}`} maxFitZoom={13}>
              <RoadLayer road={live.road} />
              <CameraLayer cameras={live.cameras} />
              {c && c.status !== 'closed' && <AlertRing center={c.pos} radius={live.rules?.alert_radius_m ?? 2000} />}
              {c && c.status !== 'to_hospital' && c.status !== 'closed' && <RouteLine points={c.route_hospital} tone="green" />}
              {pending && <RouteLine points={pending.route} tone="amber" />}
              <HospitalLayer hospitals={Object.values(live.hospitals)} marks={marks} />
              <AmbulanceLayer ambulances={Object.values(live.ambulances)} highlight={ambId} />
              {c && <HelperLayer helpers={c.helpers} now={now} />}
              <CaseLayer cases={open.length ? open : c ? [c] : []} selectedId={c?.id} onSelect={pick} />
            </LiveMap>
            <div className={d.legend}>
              <span>
                <i className={d.sw} style={{ background: 'var(--red)' }} /> Crash
              </span>
              <span>
                <i className={d.sw} style={{ background: 'var(--cyan)' }} /> Ambulance
              </span>
              <span>
                <i className={d.sw} style={{ background: 'var(--green)', borderRadius: 3 }} /> Hospital · bed held
              </span>
              <span>
                <i className={d.sw} style={{ background: 'var(--amber)' }} /> Person going to help
              </span>
              <span>
                <i className={d.sw} style={{ border: '1.5px dashed #c9d3e6' }} /> Alert area
              </span>
            </div>
          </section>

          <div className={s.phones}>
            <PhoneFrame
              src={ambId ? `/driver?id=${ambId}` : null}
              title={ambId ? `Ambulance ${ambId}` : 'Ambulance driver'}
              tone="cyan"
              height={620}
              caption={
                !c
                  ? 'The driver of the chosen ambulance appears here.'
                  : ambId === live.manual.ambulance && !c.sim
                    ? 'Your turn: tap Accept, then “Patient on board” at the scene.'
                    : 'Simulated driver: it answers by itself. This is the real driver screen.'
              }
            />
            <PhoneFrame
              src={c ? `/alert?case=${c.id}` : null}
              title="A person nearby"
              tone="amber"
              height={620}
              caption={c ? 'Gets spoken first aid. Tap “I’m going” to get a route; others get none.' : 'A phone near the crash appears here.'}
            />
          </div>
        </div>

        {c && (
          <div className={s.bottom}>
            <Card title={<span className={`${s.cardTone} tone-green`}>Hospitals asked</span>}>
              {c.asks.length === 0 ? (
                <p className="muted" style={{ fontSize: 13 }}>
                  Finding the hospitals that can treat this patient…
                </p>
              ) : (
                <ul className={s.asks}>
                  {c.asks.map((a) => (
                    <li key={`${a.hospital_id}-${a.batch}`}>
                      <span>
                        <strong>{a.name}</strong>
                        <small className="muted">
                          {' '}
                          · {mmss(a.eta_s)} away · round {a.batch + 1}
                          {a.hospital_id === live.manual.hospital && !c.sim ? ' · your desk' : ''}
                        </small>
                      </span>
                      <Pill tone={ASK_STATUS[a.status].tone} dot pulse={a.status === 'pending'}>
                        {a.status === 'pending' ? `${ASK_STATUS[a.status].label} · ${mmss(a.deadline - now)}` : ASK_STATUS[a.status].label}
                      </Pill>
                    </li>
                  ))}
                </ul>
              )}
              {c.skipped && (
                <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
                  Skipped {c.skipped.name}: nearer, but cannot treat this patient ({c.skipped.missing.join(', ')}).
                </p>
              )}
            </Card>

            {c.sim ? (
              <Card title={<span className={`${s.cardTone} tone-violet`}>Who is playing</span>}>
                <ul className={d.points}>
                  <li>
                    <b>Drivers:</b> simulated; each accepts or declines a few seconds after the offer (60 s limit).
                  </li>
                  <li>
                    <b>Hospital desks:</b> simulated; each answers within the 2-minute window, or says it is full.
                  </li>
                  <li>
                    <b>People nearby:</b> {c.alerted} simulated phones alerted; a few choose to go and walk or ride there.
                  </li>
                  <li>
                    Want to play a role yourself? Press <b>Start a live test case</b>.
                  </li>
                </ul>
              </Card>
            ) : (
              <Card title={<span className={`${s.cardTone} tone-green`}>Live test · your steps</span>}>
                <LiveTestGuide c={c} now={now} />
              </Card>
            )}

            <Card title={<span className={`${s.cardTone} tone-blue`}>Timeline</span>}>
              <ol className={s.timeline}>
                {[...c.timeline].reverse().map((t, i) => (
                  <li key={i}>
                    <span className="mono muted">+{mmss(t.t - c.created_at)}</span>
                    <span>{t.text}</span>
                  </li>
                ))}
              </ol>
            </Card>
          </div>
        )}
        {!c && live.ready && (
          <Card>
            <Empty icon="▶">
              Press <b>Start autopilot</b> to run the whole story by itself, or <b>Start a live test case</b> to play it yourself.
            </Empty>
          </Card>
        )}
      </main>
    </>
  );
}
