'use client';

import { useMemo, useState } from 'react';
import { PhoneShell } from '@/components/layout/PhoneShell';
import { LiveMap } from '@/components/map/LiveMap';
import { CaseLayer, RoadLayer, RouteLine, YouMarker } from '@/components/map/layers';
import { Button, Dialog, Empty, Notice, Pill, Segmented } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { config, type Lang } from '@/lib/config';
import { cx } from '@/lib/cx';
import { SEVERITY, dist, mins, mmss, where } from '@/lib/format';
import { haversine } from '@/lib/geo';
import { useDeviceId, useGeolocation, useLocationChoice, useNow } from '@/lib/hooks';
import { useLive } from '@/lib/live-store';
import type { Helper, LatLon } from '@/lib/types';
import { FirstAidCard } from './FirstAidCard';
import { LocationLine } from './LocationLine';
import { box, hero, kicker, mapFrame, pair, row, small, spreadWrap, sub, tap, wrapText } from './styles';

/** The "I'm going" panel: amber-tinted. */
const goingPanel =
  'grid gap-2 rounded-card border border-amber/45 bg-[linear-gradient(160deg,rgba(255,176,32,0.1),var(--panel)_60%)] p-3.5';

/**
 * The one-way alert for people near a crash.
 *
 * The phone works out for itself whether it is inside the alert area, so the server never
 * tracks who is nearby. Nothing needs a reply. A route is asked for, and drawn, only after
 * the person taps "I'm going"; everyone else just gets the first-aid steps.
 */
export function AlertScreen({ caseParam }: { caseParam?: string }) {
  const live = useLive();
  const now = useNow(1000) + live.offset;
  const [real, setReal] = useLocationChoice();
  const gps = useGeolocation(true, real);
  // in demo mode this screen plays a person nearby, not the one who reported: for a chosen
  // case it stands on the road 700 m before that crash, otherwise at the fixed demo spot
  const spot = caseParam ? live.cases[caseParam]?.demo_spot ?? null : null;
  const geo = useMemo(
    () => (gps.demo ? { ...gps, pos: spot ?? config.demoHelperLocation } : gps),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gps, spot?.[0], spot?.[1]],
  );
  const demoLabel = spot ? 'Demo spot: on the road about 700 m before the crash' : 'Demo helper spot (about 900 m from the demo crash)';
  const deviceId = useDeviceId();
  const [lang, setLang] = useState<Lang>(config.defaultLang);
  const [helper, setHelper] = useState<Helper | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [call, setCall] = useState(false);
  /** case id "Getting worse" is being sent for, then was sent for */
  const [worseBusy, setWorseBusy] = useState(false);
  const [worseSent, setWorseSent] = useState<string | null>(null);
  const radius = live.rules?.alert_radius_m ?? 2000;

  const nearby = useMemo(() => {
    const open = Object.values(live.cases).filter((c) => c.status !== 'closed');
    if (caseParam) {
      const c = live.cases[caseParam];
      return c ? { c, meters: haversine(geo.pos, c.pos) } : null;
    }
    let best: { c: (typeof open)[number]; meters: number } | null = null;
    for (const c of open) {
      const m = haversine(geo.pos, c.pos);
      if (m <= radius && (!best || m < best.meters)) best = { c, meters: m };
    }
    return best;
  }, [live.cases, caseParam, geo.pos, radius]);

  const c = nearby?.c ?? null;
  const amb = c?.ambulance_id ? live.ambulances[c.ambulance_id] : null;
  const ambEta = c?.status === 'en_route' ? amb?.eta_s ?? c.eta_scene_s : null;

  async function going() {
    if (!c || !deviceId) return;
    setBusy(true);
    setError(null);
    try {
      setHelper(await api.going(c.id, deviceId, geo.pos[0], geo.pos[1]));
    } catch (e) {
      setError(errorText(e, 'Could not send. Head to the crash using the address above.'));
    } finally {
      setBusy(false);
    }
  }

  async function worse() {
    if (!c || worseBusy) return;
    setWorseBusy(true);
    setError(null);
    try {
      await api.worse(c.id);
      setWorseSent(c.id);
    } catch (e) {
      setError(errorText(e, 'Could not send'));
    } finally {
      setWorseBusy(false);
    }
  }

  const langSwitch = (
    <Segmented
      label="Language"
      value={lang}
      onChange={setLang}
      options={[
        { value: 'en', label: 'EN' },
        { value: 'te', label: 'తె' },
      ]}
    />
  );

  if (!c) {
    return (
      <PhoneShell title="Nearby alert" right={langSwitch}>
        <div className={box}>
          <LocationLine geo={geo} real={real} setReal={setReal} demoLabel={demoLabel} />
        </div>
        <Empty icon="◉">
          No crash within {radius / 1000} km of you right now.
          <br />
          If one happens, this screen shows first-aid steps by itself.
        </Empty>
        <p className={small}>
          This phone checks its own distance to each crash. Your location is not sent to the server unless you tap “I&apos;m going”.
        </p>
      </PhoneShell>
    );
  }

  const sev = SEVERITY[c.severity];
  const mapPoints: LatLon[] = helper ? [geo.pos, c.pos] : [];
  // safety rule: never dial an emergency number while testing (demo build, simulated case or
  // the server running the simulation)
  const testing = config.demoMode || c.sim || live.sim;

  return (
    <PhoneShell title="Nearby alert" right={langSwitch}>
      <div className={hero}>
        <span className={cx(kicker, 'text-red')}>
          Crash {dist(nearby!.meters)} from you · {c.id}
        </span>
        <div className={row}>
          <Pill tone={sev.tone} dot pulse>
            {sev.label}
          </Pill>
          <Pill tone="cyan">{ambEta != null ? `Amb. ${mins(ambEta)}` : c.ambulance_id ? `${c.ambulance_id} at scene` : 'Finding ambulance'}</Pill>
          {c.sim && <Pill tone="violet">simulated</Pill>}
        </div>
        <p className={sub}>{where(c.km, c.direction)}</p>
        <p className={small}>No need to reply. Stay safe first: park well off the road and switch on hazard lights.</p>
      </div>

      <FirstAidCard severity={c.severity} lang={lang} />

      {!helper ? (
        <div className={goingPanel}>
          <Button variant="primary" size="lg" block className={wrapText} onClick={going} disabled={busy || !deviceId}>
            {busy ? 'Finding the way…' : "I'm going · show my route"}
          </Button>
          <p className={cx(small, 'text-center')}>
            Not going? You don&apos;t need to do anything.
          </p>
        </div>
      ) : (
        <div className={goingPanel}>
          <div className={spreadWrap}>
            <strong>Your route to the crash</strong>
            <span className="mono">
              {dist(helper.meters)} · {mins(helper.seconds)}
            </span>
          </div>
          <LiveMap className={cx(mapFrame, 'h-[40vh] min-h-[240px] max-h-[360px]')} fit={mapPoints} fitKey={helper.at} maxFitZoom={16}>
            <RoadLayer road={live.road} />
            <RouteLine points={helper.route} tone="amber" />
            <CaseLayer cases={[c]} selectedId={c.id} />
            <YouMarker pos={geo.pos} />
          </LiveMap>
          <p className={small}>Public roads only: the median gates are for ambulances. The control room sees you as an anonymous helper dot.</p>
          <Button size="sm" className={tap} onClick={going} disabled={busy}>
            ↻ Update route
          </Button>
        </div>
      )}

      {error && <Notice tone="red">{error}</Notice>}
      {worseSent === c.id && <Notice tone="amber">Sent: the ambulance crew and control room now see that it is getting worse.</Notice>}

      <div className={pair}>
        <Button variant="outlineRed" className={cx(tap, wrapText)} onClick={worse} disabled={worseBusy}>
          {worseBusy ? 'Sending…' : 'Getting worse'}
        </Button>
        <Button variant="danger" className={cx(tap, wrapText)} onClick={() => setCall(true)}>
          📞 Call 112
        </Button>
      </div>
      <div className={box}>
        <LocationLine geo={geo} real={real} setReal={setReal} demoLabel={demoLabel} />
        <p className={small}>Alert sent {mmss(now - c.created_at)} ago to phones within {radius / 1000} km.</p>
      </div>

      <Dialog open={call} onClose={() => setCall(false)}>
        <h2 className="text-[20px]">{testing ? (config.demoMode ? 'Demo mode: no call made' : 'Test: no call made') : 'Call 112?'}</h2>
        <p className="muted text-[14px] leading-normal">
          {testing
            ? 'In a real alert this button dials 112. While we test, it never calls emergency numbers.'
            : 'This opens your phone dialer with 112.'}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button className={tap} onClick={() => setCall(false)}>
            Close
          </Button>
          {!testing && (
            <a href="tel:112">
              <Button variant="danger" className={tap}>
                Call 112
              </Button>
            </a>
          )}
        </div>
      </Dialog>
    </PhoneShell>
  );
}
