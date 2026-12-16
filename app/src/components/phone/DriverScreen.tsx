'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { PhoneShell } from '@/components/layout/PhoneShell';
import { CaseKind } from '@/components/sim/SimControls';
import { LiveMap } from '@/components/map/LiveMap';
import { AmbulanceLayer, CaseLayer, GateLayer, HospitalLayer, RoadLayer, RoadworksLayer, RouteLine } from '@/components/map/layers';
import { Button, Chip, Empty, Notice, Pill, Ring, Toggle } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { cx } from '@/lib/cx';
import { AMB_STATUS, CAP_LABEL, CASE_STATUS, SEVERITY, dist, mins, mmss, where } from '@/lib/format';
import { useNow, useStoredFlag } from '@/lib/hooks';
import { useLive } from '@/lib/live-store';
import type { Case, LatLon, Offer } from '@/lib/types';
import { box, boxTitle, chips, mapFrame, pair, row, small, smallBase, spreadWrap, statusTitle, sub, tap, toggleTap, wrapText } from './styles';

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
    <select
      className="min-h-11 rounded-[10px] border border-line-2 bg-panel px-2.5 text-[13px] font-semibold"
      value={aid}
      onChange={(e) => setAid(e.target.value)}
      aria-label="Ambulance"
    >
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
      {/* keyed: a fresh status line for each ambulance */}
      <GpsShare key={aid} aid={aid} />
    </PhoneShell>
  );
}

function OfferCard({ c, o, now, onReply }: { c: Case; o: Offer; now: number; onReply: (accept: boolean, reason?: string) => void }) {
  const [declining, setDeclining] = useState(false);
  const left = o.deadline - now;
  const sev = SEVERITY[c.severity];
  return (
    <div className="grid justify-items-center gap-3.5 rounded-card border border-amber/50 bg-panel bg-[radial-gradient(120%_90%_at_50%_0%,rgba(255,176,32,0.16),transparent_60%)] px-3.5 py-[18px] text-center">
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        <Pill tone={sev.tone} dot pulse>
          {sev.label} · {c.id}
        </Pill>
        <CaseKind c={c} small />
      </div>
      <Ring value={left} total={o.deadline - o.sent_at} size={150} stroke={10} tone={left < 15 ? 'red' : 'amber'} label={Math.max(0, Math.round(left))} sub="seconds to accept" />
      <div>
        <div className={statusTitle}>New job</div>
        <p className={sub}>{where(c.km, c.direction)}</p>
        <p className="mono mt-1">
          {mins(o.eta_s)} · {dist(o.meters)}
        </p>
      </div>
      {!declining ? (
        <div className={pair}>
          <Button variant="outlineRed" size="lg" className={wrapText} onClick={() => setDeclining(true)}>
            Decline
          </Button>
          <Button variant="green" size="lg" className={wrapText} onClick={() => onReply(true)}>
            Accept
          </Button>
        </div>
      ) : (
        <>
          <p className={small}>Why? It goes to the operator.</p>
          <div className={cx(chips, 'justify-center')}>
            {DECLINE.map((r) => (
              <Chip key={r} onClick={() => onReply(false, r)}>
                {r}
              </Chip>
            ))}
          </div>
          <Button size="sm" className={tap} onClick={() => setDeclining(false)}>
            Back
          </Button>
        </>
      )}
    </div>
  );
}

function JobCard({ c, aid, run }: { c: Case; aid: string; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const live = useLive();
  const now = useNow(1000) + live.offset;
  const amb = live.ambulances[aid];
  const hosp = c.hospital_id ? live.hospitals[c.hospital_id] : null;
  // a closed road changed this ambulance's route in the last 3 minutes
  const rerouted = c.rerouted && c.rerouted.ambulance_id === aid && now - c.rerouted.at < 180 ? c.rerouted : null;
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
    <div className="grid gap-2.5">
      <div className={spreadWrap}>
        <div className={row}>
          <Pill tone={sev.tone} dot>
            {sev.label}
          </Pill>
          <Pill tone={st.tone}>{st.label}</Pill>
        </div>
        <span className="mono muted">{c.id}</span>
      </div>

      {rerouted && (
        <Notice tone="red">
          ⛔ Road closed ahead · route changed to go around it
        </Notice>
      )}

      <div className={box}>
        <span className={boxTitle}>{toHospital ? `To ${hosp?.name ?? 'hospital'}` : 'To the crash'}</span>
        {/* the bed pill may hold a long hospital name: let it drop below and wrap */}
        <div className={cx(spreadWrap, '[&>span]:whitespace-normal!')}>
          <div>
            <div className="font-mono text-[34px] leading-[normal] font-bold">{amb?.eta_s != null ? mmss(amb.eta_s) : c.status === 'on_scene' ? 'here' : '–'}</div>
            <span className="muted text-[13px]">
              {toHospital ? 'bed is held · team pre-alerted' : where(c.km, c.direction)}
            </span>
          </div>
          {hosp && !toHospital && <Pill tone="green">Bed held · {hosp.name}</Pill>}
        </div>
        {toHospital && c.skipped && (
          <div className="rounded-card-sm border border-dashed border-red/45 bg-(--red-soft) px-[11px] py-[9px] text-[13px] text-red">
            ✕ Skip {c.skipped.name}: no {c.skipped.missing.map((m) => CAP_LABEL[m] ?? m).join(', ')}
          </div>
        )}
      </div>

      <LiveMap className={cx(mapFrame, 'h-[42vh] min-h-[260px] max-h-[420px]')} fit={fit} fitKey={`${c.id}-${c.status}`} maxFitZoom={15}>
        <RoadLayer road={live.road} />
        <RoadworksLayer works={live.traffic?.roadworks ?? []} />
        <GateLayer gates={live.gates} />
        <RouteLine points={route} tone={toHospital ? 'green' : 'cyan'} />
        <HospitalLayer hospitals={hospitals} marks={{ ...(c.hospital_id ? { [c.hospital_id]: 'held' as const } : {}), ...(c.skipped ? { [c.skipped.id]: 'skipped' as const } : {}) }} />
        <CaseLayer cases={[c]} selectedId={c.id} />
        {amb && <AmbulanceLayer ambulances={[amb]} highlight={aid} routes={false} />}
      </LiveMap>

      {!toHospital ? (
        <Button variant="cyan" size="lg" block className={wrapText} onClick={() => run(() => api.onboard(c.id))} disabled={c.onboard}>
          {c.hospital_id ? 'Patient on board · go to hospital' : 'Patient on board'}
        </Button>
      ) : (
        <>
          <div className={box}>
            <span className={boxTitle}>Crew notes · sent to the hospital</span>
            <div className={chips}>
              {NOTES.map((n) => (
                <Chip key={n} on={c.notes.includes(n)} onClick={() => toggleNote(n)}>
                  {n}
                </Chip>
              ))}
            </div>
          </div>
          <Button variant="green" size="lg" block className={wrapText} onClick={() => run(() => api.arrived(c.id))}>
            Arrived · hand over
          </Button>
          <Button variant="outlineRed" className={cx(tap, wrapText)} onClick={() => run(() => api.rebook(c.id))}>
            Need another hospital
          </Button>
        </>
      )}
      {c.onboard && !c.hospital_id && <Notice tone="amber">Still looking for a bed. The route appears as soon as a hospital says yes.</Notice>}
    </div>
  );
}

/**
 * Send this phone's GPS as the ambulance position (only for the test drive).
 *
 * The choice is kept on this device for each ambulance, so it survives a reload or a switch to
 * another ambulance and back. Sharing runs while this screen is open; when it closes the server
 * hands the ambulance back to the simulator after 20 s, and turning it off does so at once.
 */
function GpsShare({ aid }: { aid: string }) {
  const [on, setOn] = useStoredFlag(`gh.gpsShare.${aid}`);
  const [status, setStatus] = useState<{ bad: boolean; text: string } | null>(null);
  const lastSent = useRef(0);

  useEffect(() => {
    if (!on || !('geolocation' in navigator)) return;
    let alive = true;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const t = Date.now();
        if (t - lastSent.current < 3000) return; // at most one update every 3 s
        lastSent.current = t;
        api
          .ambulanceLocation(aid, p.coords.latitude, p.coords.longitude)
          .then(() => alive && setStatus({ bad: false, text: `Sharing · last update ${new Date().toLocaleTimeString()}` }))
          .catch((e: unknown) => {
            if (!alive) return;
            if (e instanceof ApiError && e.status === 409) setOn(false); // off the demo highway: stop asking
            setStatus({ bad: true, text: e instanceof ApiError ? e.message : 'Not sent (no network). Trying again.' });
          });
      },
      (e) => {
        if (!alive) return;
        if (e.code === e.PERMISSION_DENIED) setOn(false);
        setStatus({ bad: true, text: e.code === e.PERMISSION_DENIED ? 'Location is blocked for this site. Allow it in the browser to share GPS.' : e.message });
      },
      { enableHighAccuracy: true, maximumAge: 2000 },
    );
    return () => {
      alive = false;
      navigator.geolocation.clearWatch(id);
    };
  }, [on, aid, setOn]);

  const change = (v: boolean) => {
    lastSent.current = 0;
    if (v && !('geolocation' in navigator)) {
      setStatus({ bad: true, text: 'This device has no GPS.' });
      return;
    }
    setOn(v);
    setStatus(v ? { bad: false, text: 'Waiting for the first GPS fix…' } : null);
    if (!v) api.ambulanceGpsOff(aid).catch(() => undefined); // if this fails, the server stops by itself after 20 s
  };

  return (
    <div className={cx(box, toggleTap)}>
      <Toggle checked={on} onChange={change}>
        Share this phone&apos;s GPS as {aid}
      </Toggle>
      <p className={small}>
        For the test drive only, with this phone in {aid} on the demo highway. Stays on for {aid} on this device until you
        turn it off. Off: the simulator drives the ambulance.
      </p>
      {on && status && <p className={cx(smallBase, status.bad ? 'text-red' : 'text-green')}>{status.text}</p>}
      {!on && status?.bad && <p className={cx(smallBase, 'text-red')}>{status.text}</p>}
    </div>
  );
}
