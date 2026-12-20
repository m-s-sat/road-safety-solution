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
  RoadworksLayer,
  RouteLine,
  type HospitalMark,
} from '@/components/map/layers';
import { Button, Card, Notice, Toggle } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { clock } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import { useLive } from '@/lib/live-store';
import type { Case, Hotspot, LatLon, Slot } from '@/lib/types';
import { CasePanel } from './CasePanel';
import { CasesTable } from './CasesTable';
import { RoadworksCard } from './RoadworksCard';
import { TargetTiles } from './TargetTiles';
import { LiveTestButton } from '@/components/sim/SimControls';

// page shell (same look on /control, /planning and /cameras)
// stagger: the page's sections arrive one after another
const page = 'stagger mx-auto grid max-w-[1480px] grid-cols-1 gap-[18px] px-3.5 pt-4 pb-10 md:px-6 md:pt-[22px] md:pb-12';
const head = 'flex flex-wrap items-end justify-between gap-4';
const kicker = 'mb-1.5 font-mono text-[12px] font-semibold leading-[normal] tracking-[0.08em] uppercase';
const title = 'text-2xl md:text-[length:clamp(26px,3vw,34px)]';

// map + side panel: one column on phones and tablets, map | panel from 1024 px
const grid = 'grid grid-cols-1 items-start gap-[18px] lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_400px]';
const mapCard = 'relative min-w-0 overflow-hidden rounded-card border border-line bg-panel shadow-card';
// on phones the layer switches and the legend sit above and below the map; from 768 px they float on it
const mapBar =
  'relative z-[500] flex flex-wrap items-center gap-x-3.5 gap-y-0.5 border-b border-line bg-bg/82 px-3 py-1 *:min-h-10 md:absolute md:inset-x-3 md:top-3 md:gap-y-3.5 md:rounded-[14px] md:border md:py-2 md:backdrop-blur-[10px] md:*:min-h-0';
const map = 'h-[55vh] min-h-[300px] md:h-[560px] lg:h-[640px]';
const legend =
  'relative z-[500] flex flex-wrap gap-x-3.5 gap-y-1.5 border-t border-line bg-bg/82 px-3 py-2 text-[11.5px] text-muted md:absolute md:bottom-3 md:left-3 md:max-w-[calc(100%-80px)] md:rounded-card-sm md:border';
const legendItem = 'inline-flex items-center gap-1.5';
const sw = 'inline-block size-3 rounded-full';

/** This browser's hour: only a stand-in until the server says its slot (it runs on IST). */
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
  const [layers, setLayers] = useState({ hotspots: true, dead: true, gates: true, cameras: true, works: true });
  const [hotspots, setHotspots] = useState<Hotspot[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // hotspots for the server's current time slot (IST), so a laptop in another time zone
  // shows the same hotspots as the planning page
  const slot = live.traffic?.slot ?? slotNow();
  useEffect(() => {
    let stale = false;
    api
      .planning(slot)
      .then((p) => !stale && setHotspots(p.hotspots))
      .catch(() => !stale && setHotspots([]));
    return () => {
      stale = true;
    };
  }, [slot, live.ready]);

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
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Navbar />
      <main className={page}>
        <header className={head}>
          <div>
            <p className={`${kicker} text-cyan`}>
              Live · NH16 km {live.kmRange ? `${live.kmRange[0]}–${live.kmRange[1]}` : '…'} · {clock(now)}
            </p>
            <h1 className={title}>Control room</h1>
          </div>
          <div className="flex flex-wrap gap-2.5">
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

        <div className={grid}>
          <section className={mapCard} aria-label="Live map">
            <div className={mapBar}>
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
              <Toggle checked={layers.works} onChange={(v) => setLayers({ ...layers, works: v })}>
                Roadworks
              </Toggle>
            </div>
            <LiveMap className={map} fit={fit} fitKey={`${selected?.id ?? 'none'}-${live.ready}`} maxFitZoom={13}>
              <RoadLayer road={live.road} />
              {layers.dead && <DeadZoneLayer zones={live.deadZones} />}
              {layers.works && <RoadworksLayer works={live.traffic?.roadworks ?? []} />}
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
            <div className={legend}>
              <span className={legendItem}>
                <i className={sw} style={{ background: 'var(--red)' }} /> Crash
              </span>
              <span className={legendItem}>
                <i className={sw} style={{ background: 'var(--cyan)' }} /> Ambulance
              </span>
              <span className={legendItem}>
                <i className={sw} style={{ background: 'var(--green)', borderRadius: 4 }} /> Bed held
              </span>
              <span className={legendItem}>
                <i className={sw} style={{ background: 'var(--amber)' }} /> Helper who tapped “I&apos;m going”
              </span>
              <span className={legendItem}>
                <i className={sw} style={{ border: '1.5px dashed #c9d3e6' }} /> {(live.rules?.alert_radius_m ?? 2000) / 1000} km alert area
              </span>
              <span className={legendItem}>
                <i className={sw} style={{ background: 'var(--violet)', borderRadius: 2, transform: 'rotate(45deg)', width: 9, height: 9 }} /> Median
                gate
              </span>
              <span className={legendItem}>
                <i className={sw} style={{ background: 'var(--red)', borderRadius: 2, height: 5, width: 14 }} /> Road closed
              </span>
            </div>
          </section>
          <CasePanel c={selected} now={now} rules={live.rules} />
        </div>

        {/* cases table full width up to 1280 px, so it does not have to scroll sideways next to the reports */}
        <div className="grid grid-cols-1 items-start gap-[18px] xl:grid-cols-[minmax(0,1fr)_400px]">
          <CasesTable cases={cases} hospitals={live.hospitals} selectedId={selected?.id} onSelect={setSelectedId} now={now} />
          <div className="grid min-w-0 grid-cols-1 gap-[18px]">
          <RoadworksCard traffic={live.traffic} kmRange={live.kmRange} />
          <Card title="Reported to operator / NHAI">
            {live.reports.length === 0 ? (
              <p className="muted text-[13px]">Declines and missed replies show here.</p>
            ) : (
              <div className="grid gap-1.5 text-[12.5px]">
                {live.reports.slice(0, 8).map((r, i) => (
                  <div key={i} className="grid grid-cols-[48px_minmax(0,1fr)] gap-2 border-b border-line py-[7px]">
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
        </div>
      </main>
    </>
  );
}
