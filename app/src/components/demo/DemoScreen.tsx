'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PageHead } from '@/components/dash/Dash';
import * as d from '@/components/dash/styles';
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
import { cx } from '@/lib/cx';
import { useLive } from '@/lib/live-store';
import { sourceLabel } from '@/lib/sim';
import type { Case, LatLon } from '@/lib/types';

/* who's who: one row that scrolls sideways on phones, 3 a row on tablets, all 6 on desktop */
const roles =
  '-mx-3.5 flex snap-x snap-mandatory scroll-px-3.5 gap-2.5 overflow-x-auto px-3.5 pb-1 sm:-mx-6 sm:scroll-px-6 sm:px-6 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 md:pb-0 xl:grid-cols-6';
const role =
  'flex w-[210px] shrink-0 snap-start items-center gap-2.5 rounded-[14px] border border-t-2 border-line border-t-tone bg-panel px-3 py-2.5 transition-[background-color,transform] duration-150 hover:-translate-y-px hover:bg-panel-2 md:w-auto md:min-w-0';
const chip = 'inline-flex min-h-10 items-center gap-2 rounded-[11px] border px-[11px] py-[7px] text-[13px] md:min-h-0';
const chipOn = 'border-amber bg-panel-2 shadow-[0_0_18px_-8px_var(--amber)]';
const chipOff = 'border-line bg-panel';
/* a card title with a glowing dot in its tone */
const cardTone = "inline-flex items-center gap-2 before:size-2 before:shrink-0 before:rounded-full before:bg-tone before:shadow-[0_0_10px_var(--tone)] before:content-['']";
/* short lists in the bottom cards scroll inside the card from md up */
const asks = 'grid gap-2 md:max-h-[340px] md:overflow-auto';
const timeline = 'grid gap-2 text-[13px] md:max-h-[340px] md:overflow-auto';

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
              case says whether it is <CaseKind c={{ sim: true, source: 'simulated' }} small /> (the simulator plays everyone), a{' '}
              <CaseKind c={{ sim: false, source: 'live_test' }} small /> (you play the driver, the hospital desk and the bystander) or{' '}
              <CaseKind c={{ sim: false, source: 'report' }} small /> (from a phone report, ride mode or a camera; the simulator answers for the team&apos;s
              ambulance and hospital if nobody does within 20 s).
            </>
          }
        />

        <nav className={roles} aria-label="Who's who">
          {DESK_LINKS.filter((l) => l.href !== '/demo').map((l) => (
            <Link key={l.href} href={l.href} className={cx(role, d.toneClass[l.tone])}>
              <span className="grid size-[34px] shrink-0 place-items-center rounded-[10px] bg-(--tone-soft) text-tone">
                <RoleIcon kind={l.icon} size={18} />
              </span>
              <span className="min-w-0">
                <strong className="block text-[13.5px]">{l.label}</strong>
                <small className="block text-[11.5px] text-muted">{l.who}</small>
              </span>
            </Link>
          ))}
        </nav>

        <SimBar onCase={(x) => pick(x.id)} />
        {live.status === 'offline' && <Notice tone="red">The server is not reachable. Start it (see README). Retrying…</Notice>}

        <div className="flex flex-wrap items-center justify-between gap-3.5">
          <div className="flex flex-wrap items-center gap-2">
            {recent.length === 0 && <span className="muted">No cases yet: start the autopilot or a live test case.</span>}
            {recent.map((x) => (
              <button
                key={x.id}
                type="button"
                className={cx(chip, x.id === c?.id ? chipOn : chipOff, x.status === 'closed' && 'opacity-65')}
                onClick={() => pick(x.id)}
              >
                <i className="size-[9px] shrink-0 rounded-full" style={{ background: `var(--${SEVERITY[x.severity].tone})` }} />
                <span className="mono">{x.id}</span>
                <CaseKind c={x} small />
                {x.status === 'closed' && <small className="text-dim">done</small>}
              </button>
            ))}
          </div>
          <Toggle checked={follow} onChange={setFollow}>
            Follow the newest case
          </Toggle>
        </div>

        {c ? (
          <>
            <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
              <h2 className="inline-flex flex-wrap items-center gap-2.5 text-[22px] leading-tight">
                {c.id} <Pill tone={SEVERITY[c.severity].tone}>{SEVERITY[c.severity].label}</Pill> <CaseKind c={c} />
              </h2>
              <span className="muted">
                {sourceLabel(c)} · {where(c.km, c.direction)} · {clock(c.created_at)}
              </span>
            </div>
            <StoryStrip c={c} now={now} />
          </>
        ) : null}

        {/* the map, then the two phones under it; side by side from xl */}
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-[18px] xl:grid-cols-[minmax(0,1fr)_640px]">
          <section className={d.mapCard} aria-label="Live map">
            <LiveMap className="h-[55vh] min-h-[300px] md:h-[560px] xl:h-[660px]" fit={fit} fitKey={`${c?.id ?? 'none'}-${ambId ?? ''}-${c?.hospital_id ?? ''}-${live.ready}`} maxFitZoom={13}>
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

          <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 md:grid-cols-2">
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
          // one card a row on phones, two on tablets (the timeline across both), three on desktop
          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-[18px] md:grid-cols-2 xl:grid-cols-3 md:[&>:last-child]:col-span-2 xl:[&>:last-child]:col-span-1">
            <Card title={<span className={cx(cardTone, 'tone-green')}>Hospitals asked</span>}>
              {c.asks.length === 0 ? (
                <p className="muted" style={{ fontSize: 13 }}>
                  Finding the hospitals that can treat this patient…
                </p>
              ) : (
                <ul className={asks}>
                  {c.asks.map((a) => (
                    <li key={a.seq} className="flex items-center justify-between gap-2.5 rounded-[11px] bg-panel-2 px-[11px] py-[9px] text-[13px]">
                      <span className="min-w-0">
                        <strong>{a.name}</strong>
                        <small className="muted">
                          {' '}
                          · {mmss(a.eta_s)} away · request {a.seq}
                          {a.reason ? ` · ${a.reason}` : ''}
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
              <Card title={<span className={cx(cardTone, 'tone-violet')}>Who is playing</span>}>
                <ul className={d.points}>
                  <li>
                    <b>Drivers:</b> simulated; each accepts or declines a few seconds after the offer ({live.rules?.ambulance_accept_s ?? 60} s limit).
                  </li>
                  <li>
                    <b>Hospital desks:</b> simulated; asked one at a time, nearest first, each answers within its{' '}
                    {live.rules?.hospital_reply_s ?? 90} s to reply, or says it is full.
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
              <Card title={<span className={cx(cardTone, 'tone-green')}>Live test · your steps</span>}>
                <LiveTestGuide c={c} now={now} />
              </Card>
            )}

            <Card title={<span className={cx(cardTone, 'tone-blue')}>Timeline</span>}>
              <ol className={timeline}>
                {[...c.timeline].reverse().map((t, i) => (
                  <li key={i} className="grid grid-cols-[56px_minmax(0,1fr)] gap-2 leading-[1.4]">
                    <span className="mono muted">+{mmss(t.t - c.created_at)}</span>
                    <span className="wrap-break-word">{t.text}</span>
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
