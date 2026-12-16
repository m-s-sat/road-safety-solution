'use client';

import { Fragment } from 'react';
import { CAP_LABEL, mins } from '@/lib/format';
import { helperPos, routeAhead } from '@/lib/sim';
import type { Ambulance, AskStatus, Camera, Case, DeadZone, Gate, Helper, Hospital, Hotspot, LatLon, Roadworks, Snapshot } from '@/lib/types';
import { Circle, Line, Marker } from './primitives';

// Domain layers built from the primitives. Each is a plain component: drop it inside <LiveMap>.

const AMB_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 16V8a1 1 0 0 1 1-1h10v9"/><path d="M14 10h4l3 3v3h-7"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/><path d="M8 9.5v3M6.5 11h3"/></svg>';

export function RoadLayer({ road }: { road: Snapshot['road'] | null }) {
  if (!road) return null;
  return (
    <>
      <Line points={road.N} color="#4b5d86" weight={5} opacity={0.75} />
      <Line points={road.S} color="#4b5d86" weight={5} opacity={0.75} />
    </>
  );
}

export function DeadZoneLayer({ zones }: { zones: DeadZone[] }) {
  return (
    <>
      {zones.map((z) => (
        <Line key={z.from_km} points={z.line} color="#9aa8c4" weight={14} opacity={0.22} dash="2 10" />
      ))}
    </>
  );
}

/** Roadworks the operator marked: red = closed (traffic moved to the other side), amber = slow. */
export function RoadworksLayer({ works }: { works: Roadworks[] }) {
  return (
    <>
      {works.map((w) => {
        const closed = w.kind === 'closed';
        const mid = w.line[Math.floor(w.line.length / 2)];
        return (
          <Fragment key={w.id}>
            <Line points={w.line} color={closed ? '#ff5a6a' : '#ffb020'} weight={9} opacity={0.9} dash="8 6" />
            {mid && (
              <Marker
                pos={mid}
                html={`<div class="gh-works${closed ? ' closed' : ''}"><i>${closed ? '⛔' : '⚠'}</i><b>${closed ? 'CLOSED' : 'SLOW'}</b></div>`}
                tip={`${w.id} · ${closed ? 'closed, traffic diverted to the other side' : 'slow, one lane'} · ${w.side === 'N' ? 'northbound' : 'southbound'} km ${w.from_km}–${w.to_km}${w.sim ? ' · simulated' : ''}`}
                z={120}
              />
            )}
          </Fragment>
        );
      })}
    </>
  );
}

export function GateLayer({ gates }: { gates: Gate[] }) {
  return (
    <>
      {gates.map((g) => (
        <Marker
          key={g.id}
          pos={g.pos}
          html={`<div class="gh-gate"><i></i><b>${g.id}</b></div>`}
          tip={`${g.id} · median emergency gate · km ${g.km} · saves ${mins(g.saves_s)} for ambulances`}
          z={100}
        />
      ))}
    </>
  );
}

export function HotspotLayer({ hotspots }: { hotspots: Hotspot[] }) {
  return (
    <>
      {hotspots.map((h) => (
        <Circle
          key={h.id}
          center={h.pos}
          radius={500 + h.share * 45}
          color="#ff5a6a"
          fill={0.12 + h.share / 300}
          weight={1}
          tip={`${h.id} · km ${h.km} · ${h.crashes} past crashes (simulated)`}
        />
      ))}
    </>
  );
}

export type HospitalMark = AskStatus | 'skipped';

export function HospitalLayer({
  hospitals,
  marks = {},
  onSelect,
}: {
  hospitals: Hospital[];
  marks?: Record<string, HospitalMark>;
  onSelect?: (id: string) => void;
}) {
  return (
    <>
      {hospitals.map((h) => {
        const mark = marks[h.id];
        const caps = h.caps.map((c) => CAP_LABEL[c] ?? c).join(', ') || 'basic care only';
        return (
          <Marker
            key={h.id}
            pos={h.pos}
            html={`<div class="gh-hosp ${mark ?? ''}">H</div>`}
            tip={`${h.name} · ${h.beds_free}/${h.beds_total} beds free · ${caps}`}
            z={mark === 'held' ? 500 : 200}
            onClick={onSelect && (() => onSelect(h.id))}
          />
        );
      })}
    </>
  );
}

export function AmbulanceLayer({
  ambulances,
  highlight,
  routes = true,
}: {
  ambulances: Ambulance[];
  highlight?: string | null;
  routes?: boolean;
}) {
  return (
    <>
      {routes &&
        ambulances
          .filter((a) => a.route.length > 1 && a.leg !== 'base')
          .map((a) => <Line key={`r-${a.id}`} points={a.route} color="#2dd4ef" weight={4} dash="1 8" glow={a.id === highlight} />)}
      {ambulances
        .filter((a) => a.trail.length > 1)
        .map((a) => (
          <Line key={`t-${a.id}`} points={a.trail} color="#2dd4ef" weight={2} opacity={0.35} />
        ))}
      {ambulances.map((a) => {
        const busy = a.status !== 'available' && a.status !== 'offered';
        const cls = `gh-amb ${busy ? 'busy' : ''} ${a.status === 'offered' ? 'offered' : ''} ${a.id === highlight ? 'hl' : ''}`;
        return (
          <Marker
            key={a.id}
            pos={a.pos}
            cls="gh-move"
            html={`<div class="${cls}">${AMB_SVG}${a.id.replace('AMB-', '')}</div>`}
            tip={`${a.id} · ${a.status.replace('_', ' ')}${a.gps_live ? ' · live GPS' : ''}`}
            z={a.id === highlight ? 900 : 600}
          />
        );
      })}
    </>
  );
}

export function CaseLayer({
  cases,
  selectedId,
  onSelect,
}: {
  cases: Case[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
}) {
  return (
    <>
      {cases.map((c) => (
        <Marker
          key={c.id}
          pos={c.pos}
          html={`<div class="gh-crash ${c.severity} ${c.status === 'closed' ? 'done' : ''} ${c.id === selectedId ? 'sel' : ''}"></div>`}
          tip={`${c.id} · ${c.severity}${c.km != null ? ` · km ${c.km}` : ''}`}
          z={c.id === selectedId ? 1000 : 700}
          onClick={onSelect && (() => onSelect(c.id))}
        />
      ))}
    </>
  );
}

/**
 * People who tapped "I'm going". Simulated people move along their route (worked out here
 * from their start and arrival times); a real person is never tracked, so stays where they
 * tapped. Pass `now` (server time) to animate.
 */
export function HelperLayer({ helpers, now }: { helpers: Helper[]; now?: number }) {
  const t = now ?? Date.now() / 1000;
  return (
    <>
      {helpers.map((h) => {
        const ahead = routeAhead(h, t);
        return ahead.length > 1 ? <Line key={`r-${h.id}`} points={ahead} color="#ffb020" weight={3} dash="4 7" /> : null;
      })}
      {helpers.map((h) => (
        <Marker
          key={h.id}
          pos={helperPos(h, t)}
          cls="gh-move"
          html={`<div class="gh-helper ${h.arrived ? 'arrived' : ''} ${h.sim ? 'sim' : 'real'}"></div>`}
          tip={`${h.sim ? 'Simulated person' : 'Real person'} who tapped “I'm going” · ${h.arrived ? 'at the scene' : h.sim ? 'on the way' : 'position not tracked'}`}
          z={800}
        />
      ))}
    </>
  );
}

/** The simulated phones that can get alerts: dots, lit up inside an open crash's alert ring. */
export function PhonesLayer({ phones, rings }: { phones: LatLon[]; rings: { center: LatLon; radius: number }[] }) {
  return (
    <>
      {phones.map((p, i) => {
        const lit = rings.some((r) => haversine(p, r.center) <= r.radius);
        return <Circle key={i} center={p} radius={lit ? 70 : 45} color={lit ? '#ffb020' : '#6b7a99'} weight={0} fill={lit ? 0.9 : 0.45} />;
      })}
    </>
  );
}

function haversine(a: LatLon, b: LatLon): number {
  const R = 6371000;
  const toRad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * toRad;
  const dLon = (b[1] - a[1]) * toRad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toRad) * Math.cos(b[0] * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function YouMarker({ pos, label = 'You' }: { pos: LatLon; label?: string }) {
  return <Marker pos={pos} html='<div class="gh-you"></div>' tip={label} z={950} />;
}

export function AlertRing({ center, radius }: { center: LatLon; radius: number }) {
  return <Circle center={center} radius={radius} color="#c9d3e6" weight={1.2} dash="3 7" fill={0.03} />;
}

export function RouteLine({ points, tone }: { points: LatLon[]; tone: 'green' | 'cyan' | 'amber' }) {
  if (points.length < 2) return null;
  const color = { green: '#34d399', cyan: '#2dd4ef', amber: '#ffb020' }[tone];
  return <Line points={points} color={color} weight={4} dash="6 8" glow />;
}

const CAM_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h11l4 3v4l-4 3H3z"/><circle cx="8" cy="12" r="2"/><path d="M18 10l3-2v8l-3-2"/></svg>';

export function CameraLayer({
  cameras,
  selectedId,
  alertId,
  onSelect,
}: {
  cameras: Camera[];
  selectedId?: string | null;
  alertId?: string | null;
  onSelect?: (id: string) => void;
}) {
  return (
    <>
      {cameras.map((c) => (
        <Marker
          key={c.id}
          pos={c.pos}
          html={`<div class="gh-cam ${c.id === selectedId ? 'sel' : ''} ${c.id === alertId ? 'alert' : ''}">${CAM_SVG}${c.id.replace('CAM-', 'C')}</div>`}
          tip={`${c.id} · highway camera · km ${c.km} ${c.side === 'N' ? 'northbound' : 'southbound'}${c.sim ? ' · simulated' : ''}`}
          z={c.id === selectedId ? 850 : 300}
          onClick={onSelect && (() => onSelect(c.id))}
        />
      ))}
    </>
  );
}
