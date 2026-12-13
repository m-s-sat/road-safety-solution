'use client';

import { useEffect, useMemo, useState } from 'react';
import { Navbar } from '@/components/layout/Navbar';
import { LiveMap } from '@/components/map/LiveMap';
import {
  AlertRing,
  AmbulanceLayer,
  CameraLayer,
  CaseLayer,
  DeadZoneLayer,
  GateLayer,
  HelperLayer,
  HospitalLayer,
  HotspotLayer,
  RoadLayer,
  RouteLine,
  type HospitalMark,
} from '@/components/map/layers';
import { Button, Card, Notice, Toggle } from '@/components/ui';
import { api } from '@/lib/api';
import { clock } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import { useLive } from '@/lib/live-store';
import type { Case, Hotspot, LatLon, Slot } from '@/lib/types';
import { CasePanel } from './CasePanel';
import { CasesTable } from './CasesTable';
import { TargetTiles } from './TargetTiles';
import { LiveTestButton } from '@/components/sim/SimControls';
import s from './control.module.css';

function slotNow(): Slot {
  const h = new Date().getHours();
  return h < 6 ? 'night' : h < 12 ? 'morning' : h < 18 ? 'day' : 'eve';
}

function hospitalMarks(c: Case | null): Record<string, HospitalMark> {
  const marks: Record<string, HospitalMark> = {};
  if (!c) return marks;
  for (const a of c.asks) marks[a.hospital_id] = a.status;
  if (c.skipped) marks[c.skipped.id] = 'skipped';
  return marks;
}

export function ControlRoom({ initialCase }: { initialCase?: string }) {
  const live = useLive();
  const now = useNow(500) + live.offset;
  const [selectedId, setSelectedId] = useState<string | null>(initialCase ?? null);
  const [layers, setLayers] = useState({ hotspots: true, dead: true, gates: true, cameras: true });
  const [hotspots, setHotspots] = useState<Hotspot[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .planning(slotNow())
      .then((p) => setHotspots(p.hotspots))
      .catch(() => setHotspots([]));
  }, [live.ready]);

  const cases = useMemo(() => Object.values(live.cases).sort((a, b) => b.created_at - a.created_at), [live.cases]);
  const ambulances = useMemo(() => Object.values(live.ambulances), [live.ambulances]);
  const hospitals = useMemo(() => Object.values(live.hospitals), [live.hospitals]);
  const selected = (selectedId ? live.cases[selectedId] : null) ?? cases.find((c) => c.status !== 'closed') ?? cases[0] ?? null;
  const pending = selected?.offers.find((o) => o.status === 'pending');
  const marks = useMemo(() => hospitalMarks(selected), [selected]);

  const fit = useMemo<LatLon[]>(() => {
    if (!selected) return live.road ? [live.road.N[0], live.road.N[live.road.N.length - 1]] : [];
    const pts: LatLon[] = [selected.pos];
    const amb = selected.ambulance_id ? live.ambulances[selected.ambulance_id] : pending ? live.ambulances[pending.ambulance_id] : null;
    if (amb) pts.push(amb.pos);
    if (selected.hospital_id && live.hospitals[selected.hospital_id]) pts.push(live.hospitals[selected.hospital_id].pos);
    return pts;
    // only recomputed when the selection changes; the map refits on fitKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id, live.ready]);

  async function simulate() {
    setBusy(true);
    setError(null);
    try {
      const c = await api.simulateCrash();
      setSelectedId(c.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the server');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Navbar />
      <main className={s.page}>
        <header className={s.head}>
          <div>
            <p className={s.kicker}>
              Live · NH16 km {live.kmRange ? `${live.kmRange[0]}–${live.kmRange[1]}` : '…'} · {clock(now)}
            </p>
            <h1>Control room</h1>
          </div>
          <div className={s.headActions}>
            <Button variant="primary" onClick={simulate} disabled={busy || live.status !== 'live'}>
              ⚡ Simulate a crash
            </Button>
            <LiveTestButton onStarted={(c) => setSelectedId(c.id)} />
          </div>
        </header>

        {live.status === 'offline' && (
          <Notice tone="red">The server is not reachable. Start it with: uvicorn goldenhour.api.app:app (see README). Retrying…</Notice>
        )}
        {error && <Notice tone="red">{error}</Notice>}

        <TargetTiles c={selected} now={now} />

        <div className={s.grid}>
          <section className={s.mapCard} aria-label="Live map">
            <div className={s.mapBar}>
              <Toggle checked={layers.hotspots} onChange={(v) => setLayers({ ...layers, hotspots: v })}>
                Hotspots
              </Toggle>
              <Toggle checked={layers.dead} onChange={(v) => setLayers({ ...layers, dead: v })}>
                No-signal stretches
              </Toggle>
              <Toggle checked={layers.gates} onChange={(v) => setLayers({ ...layers, gates: v })}>
                Median gates
              </Toggle>
              <Toggle checked={layers.cameras} onChange={(v) => setLayers({ ...layers, cameras: v })}>
                Cameras
              </Toggle>
            </div>
            <LiveMap className={s.map} fit={fit} fitKey={`${selected?.id ?? 'none'}-${live.ready}`} maxFitZoom={13}>
              <RoadLayer road={live.road} />
              {layers.dead && <DeadZoneLayer zones={live.deadZones} />}
              {layers.hotspots && <HotspotLayer hotspots={hotspots} />}
              {layers.gates && <GateLayer gates={live.gates} />}
              {layers.cameras && <CameraLayer cameras={live.cameras} />}
              {selected && selected.status !== 'closed' && <AlertRing center={selected.pos} radius={live.rules?.alert_radius_m ?? 2000} />}
              {selected && selected.status !== 'to_hospital' && selected.status !== 'closed' && (
                <RouteLine points={selected.route_hospital} tone="green" />
              )}
              {pending && <RouteLine points={pending.route} tone="amber" />}
              <HospitalLayer hospitals={hospitals} marks={marks} />
              <AmbulanceLayer ambulances={ambulances} highlight={selected?.ambulance_id ?? pending?.ambulance_id} />
              {selected && <HelperLayer helpers={selected.helpers} now={now} />}
              <CaseLayer cases={cases} selectedId={selected?.id} onSelect={setSelectedId} />
            </LiveMap>
            <div className={s.legend}>
              <span>
                <i className={s.sw} style={{ background: 'var(--red)' }} /> Crash
              </span>
              <span>
                <i className={s.sw} style={{ background: 'var(--cyan)' }} /> Ambulance
              </span>
              <span>
                <i className={s.sw} style={{ background: 'var(--green)', borderRadius: 4 }} /> Bed held
              </span>
              <span>
                <i className={s.sw} style={{ background: 'var(--amber)' }} /> Helper who tapped “I&apos;m going”
              </span>
              <span>
                <i className={s.sw} style={{ border: '1.5px dashed #c9d3e6' }} /> 2 km alert area
              </span>
              <span>
                <i className={s.sw} style={{ background: 'var(--violet)', borderRadius: 2, transform: 'rotate(45deg)', width: 9, height: 9 }} /> Median
                gate
              </span>
            </div>
          </section>
          <CasePanel c={selected} now={now} rules={live.rules} />
        </div>

        <div className={s.bottom}>
          <CasesTable cases={cases} hospitals={live.hospitals} selectedId={selected?.id} onSelect={setSelectedId} now={now} />
          <Card title="Reported to operator / NHAI">
            {live.reports.length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}>
                Declines and missed replies show here.
              </p>
            ) : (
              <div className={s.reports}>
                {live.reports.slice(0, 8).map((r, i) => (
                  <div key={i} className={s.report}>
                    <span className="mono muted">{clock(r.t)}</span>
                    <span>
                      <b>{r.who ?? (r.kind === 'ambulance' ? 'Ambulances' : 'Hospitals')}</b> · {r.reason} <span className="muted">({r.case_id})</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </main>
    </>
  );
}
