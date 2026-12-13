'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { PhoneShell } from '@/components/layout/PhoneShell';
import { CaseKind } from '@/components/sim/SimControls';
import { LiveMap } from '@/components/map/LiveMap';
import { AmbulanceLayer, CaseLayer, GateLayer, HospitalLayer, RoadLayer, RouteLine } from '@/components/map/layers';
import { Button, Chip, Empty, Notice, Pill, Ring, Toggle } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { AMB_STATUS, CAP_LABEL, CASE_STATUS, SEVERITY, dist, mins, mmss, where } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import { useLive } from '@/lib/live-store';
import type { Case, LatLon, Offer } from '@/lib/types';
import s from './phone.module.css';

const DECLINE = ['Already on a job', 'Vehicle problem', 'Crew not ready', 'Out of fuel'];
const NOTES = ['Unconscious', 'Heavy bleeding', 'Head injury', 'Spine injury suspected', 'Leg fracture', 'Breathing trouble', 'Oxygen given', 'Collar on'];

/** The ambulance phone: 60-second job offer, then the route to the crash and to the held bed. */
export function DriverScreen({ initialId }: { initialId: string }) {
  const live = useLive();
  const now = useNow(500) + live.offset;
  const [aid, setAid] = useState(initialId);
  const amb = live.ambulances[aid];
  const [error, setError] = useState<string | null>(null);

  const { offer, job } = useMemo(() => {
    let offer: { c: Case; o: Offer } | null = null;
    let job: Case | null = null;
    for (const c of Object.values(live.cases)) {
      const o = c.offers.find((x) => x.ambulance_id === aid && x.status === 'pending');
      if (o) offer = { c, o };
      if (c.ambulance_id === aid && c.status !== 'closed') job = c;
    }
    return { offer, job };
  }, [live.cases, aid]);

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No network. Try again.');
    }
  };

  const picker = (
    <select className={s.select} value={aid} onChange={(e) => setAid(e.target.value)} aria-label="Ambulance">
      {Object.keys(live.ambulances)
        .sort()
        .map((id) => (
          <option key={id} value={id}>
            {id}
          </option>
        ))}
    </select>
  );

  return (
    <PhoneShell title={`Ambulance ${aid}`} right={picker} tabs="none">
      <Notice tone="cyan">The attendant taps these buttons, not the driver. Nobody touches a phone while driving.</Notice>
      {amb?.auto ? (
        <Notice tone="violet">{aid} is a simulated driver and answers by itself. Pick {live.manual.ambulance} to answer from this phone.</Notice>
      ) : (
        <Notice tone="green">
          {aid} is the team&apos;s ambulance: you answer <b>live test</b> cases. On simulated cases the simulator answers for you.
        </Notice>
      )}

      {offer && !job ? (
        <OfferCard c={offer.c} o={offer.o} now={now} onReply={(accept, reason) => run(() => api.ambulanceReply(aid, offer.c.id, accept, reason))} />
      ) : job ? (
        <JobCard c={job} aid={aid} run={run} />
      ) : (
        <Empty icon="➜">
          {amb ? `${AMB_STATUS[amb.status]} · waiting for a job.` : 'Loading…'}
          <br />A job offer appears here with a 60-second ring.
        </Empty>
      )}

      {error && <Notice tone="red">{error}</Notice>}
      <GpsShare aid={aid} />
    </PhoneShell>
  );
}

function OfferCard({ c, o, now, onReply }: { c: Case; o: Offer; now: number; onReply: (accept: boolean, reason?: string) => void }) {
  const [declining, setDeclining] = useState(false);
  const left = o.deadline - now;
  const sev = SEVERITY[c.severity];
  return (
    <div className={s.offer}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <Pill tone={sev.tone} dot pulse>
          {sev.label} · {c.id}
        </Pill>
        <CaseKind c={c} small />
      </div>
      <Ring value={left} total={o.deadline - o.sent_at} size={150} stroke={10} tone={left < 15 ? 'red' : 'amber'} label={Math.max(0, Math.round(left))} sub="seconds to accept" />
      <div>
        <div className={s.statusTitle}>New job</div>
        <p className={s.sub}>{where(c.km, c.direction)}</p>
        <p className="mono" style={{ marginTop: 4 }}>
          {mins(o.eta_s)} · {dist(o.meters)}
        </p>
      </div>
      {!declining ? (
        <div className={s.pair}>
          <Button variant="outlineRed" size="lg" onClick={() => setDeclining(true)}>
            Decline
          </Button>
          <Button variant="green" size="lg" onClick={() => onReply(true)}>
            Accept
          </Button>
        </div>
      ) : (
        <>
          <p className={s.small}>Why? It goes to the operator.</p>
          <div className={s.chips} style={{ justifyContent: 'center' }}>
            {DECLINE.map((r) => (
              <Chip key={r} onClick={() => onReply(false, r)}>
                {r}
              </Chip>
            ))}
          </div>
          <Button size="sm" onClick={() => setDeclining(false)}>
            Back
          </Button>
        </>
      )}
    </div>
  );
}

function JobCard({ c, aid, run }: { c: Case; aid: string; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const live = useLive();
  const amb = live.ambulances[aid];
  const hosp = c.hospital_id ? live.hospitals[c.hospital_id] : null;
  const toHospital = c.status === 'to_hospital';
  const st = CASE_STATUS[c.status];
  const sev = SEVERITY[c.severity];
  const route = amb?.route.length ? amb.route : toHospital ? c.route_hospital : c.route_scene;
  const target: LatLon | null = toHospital ? hosp?.pos ?? null : c.pos;
  const fit = useMemo<LatLon[]>(() => (amb && target ? [amb.pos, target] : []), [c.status, aid, Boolean(amb), target?.[0]]); // eslint-disable-line react-hooks/exhaustive-deps
  const hospitals = useMemo(() => Object.values(live.hospitals).filter((h) => h.id === c.hospital_id || h.id === c.skipped?.id), [live.hospitals, c.hospital_id, c.skipped?.id]);

  function toggleNote(n: string) {
    const next = c.notes.includes(n) ? c.notes.filter((x) => x !== n) : [...c.notes, n];
    void run(() => api.notes(c.id, next));
  }

  return (
    <div className={s.leg}>
      <div className={s.spread}>
        <div className={s.row}>
          <Pill tone={sev.tone} dot>
            {sev.label}
          </Pill>
          <Pill tone={st.tone}>{st.label}</Pill>
        </div>
        <span className="mono muted">{c.id}</span>
      </div>

      <div className={s.box}>
        <span className={s.boxTitle}>{toHospital ? `To ${hosp?.name ?? 'hospital'}` : 'To the crash'}</span>
        <div className={s.spread}>
          <div>
            <div style={{ font: '700 34px var(--font-mono)' }}>{amb?.eta_s != null ? mmss(amb.eta_s) : c.status === 'on_scene' ? 'here' : '–'}</div>
            <span className="muted" style={{ fontSize: 13 }}>
              {toHospital ? 'bed is held · team pre-alerted' : where(c.km, c.direction)}
            </span>
          </div>
          {hosp && !toHospital && <Pill tone="green">Bed held · {hosp.name}</Pill>}
        </div>
        {toHospital && c.skipped && (
          <div className={s.skip}>
            ✕ Skip {c.skipped.name}: no {c.skipped.missing.map((m) => CAP_LABEL[m] ?? m).join(', ')}
          </div>
        )}
      </div>

      <LiveMap className={s.driverMap} fit={fit} fitKey={`${c.id}-${c.status}`} maxFitZoom={15}>
        <RoadLayer road={live.road} />
        <GateLayer gates={live.gates} />
        <RouteLine points={route} tone={toHospital ? 'green' : 'cyan'} />
        <HospitalLayer hospitals={hospitals} marks={{ ...(c.hospital_id ? { [c.hospital_id]: 'held' as const } : {}), ...(c.skipped ? { [c.skipped.id]: 'skipped' as const } : {}) }} />
        <CaseLayer cases={[c]} selectedId={c.id} />
        {amb && <AmbulanceLayer ambulances={[amb]} highlight={aid} routes={false} />}
      </LiveMap>

      {!toHospital ? (
        <Button variant="cyan" size="lg" block onClick={() => run(() => api.onboard(c.id))} disabled={c.onboard}>
          {c.hospital_id ? 'Patient on board · go to hospital' : 'Patient on board'}
        </Button>
      ) : (
        <>
          <div className={s.box}>
            <span className={s.boxTitle}>Crew notes · sent to the hospital</span>
            <div className={s.chips}>
              {NOTES.map((n) => (
                <Chip key={n} on={c.notes.includes(n)} onClick={() => toggleNote(n)}>
                  {n}
                </Chip>
              ))}
            </div>
          </div>
          <Button variant="green" size="lg" block onClick={() => run(() => api.arrived(c.id))}>
            Arrived · hand over
          </Button>
          <Button variant="outlineRed" onClick={() => run(() => api.rebook(c.id))}>
            Need another hospital
          </Button>
        </>
      )}
      {c.onboard && !c.hospital_id && <Notice tone="amber">Still looking for a bed. The route appears as soon as a hospital says yes.</Notice>}
    </div>
  );
}

/** Send this phone's GPS as the ambulance position (only for the test drive). */
function GpsShare({ aid }: { aid: string }) {
  const [on, setOn] = useState(false);
  const [last, setLast] = useState<string | null>(null);
  const lastSent = useRef(0);
  useEffect(() => {
    if (!on || !('geolocation' in navigator)) return;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const t = Date.now();
        if (t - lastSent.current < 3000) return; // at most one update every 3 s
        lastSent.current = t;
        api
          .ambulanceLocation(aid, p.coords.latitude, p.coords.longitude)
          .then(() => setLast(new Date().toLocaleTimeString()))
          .catch((e: unknown) => setLast(e instanceof ApiError ? e.message : 'not sent (no network)'));
      },
      (e) => setLast(e.message),
      { enableHighAccuracy: true, maximumAge: 2000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [on, aid]);
  return (
    <div className={s.box}>
      <Toggle checked={on} onChange={setOn}>
        Share this phone&apos;s GPS as {aid}
      </Toggle>
      <p className={s.small}>
        For the test drive only. Off: the simulator moves the ambulance along its route.{last ? ` Last update: ${last}.` : ''}
      </p>
    </div>
  );
}
