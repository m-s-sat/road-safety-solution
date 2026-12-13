'use client';

import { useEffect, useRef } from 'react';
import type * as Leaflet from 'leaflet';
import type { LatLon } from '@/lib/types';
import { useMapCtx } from './context';

/**
 * Map building blocks. Each one creates its Leaflet object once and then only updates what
 * changed (position, icon, points), so a live update moves a marker instead of rebuilding
 * the map.
 */

export function Marker({
  pos,
  html,
  cls = '',
  tip,
  z = 0,
  onClick,
}: {
  pos: LatLon;
  html: string;
  cls?: string;
  tip?: string;
  z?: number;
  onClick?: () => void;
}) {
  const { map, L } = useMapCtx();
  const ref = useRef<Leaflet.Marker | null>(null);
  const click = useRef(onClick);
  click.current = onClick;

  useEffect(() => {
    const m = L.marker(pos, {
      icon: L.divIcon({ className: `gh-icon ${cls}`, html, iconSize: [0, 0] }),
      keyboard: false,
      zIndexOffset: z,
    }).addTo(map);
    m.on('click', () => click.current?.());
    ref.current = m;
    return () => {
      m.remove();
      ref.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, L]);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    ref.current?.setIcon(L.divIcon({ className: `gh-icon ${cls}`, html, iconSize: [0, 0] }));
  }, [L, html, cls]);

  useEffect(() => {
    ref.current?.setLatLng(pos);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos[0], pos[1]]);

  useEffect(() => {
    ref.current?.setZIndexOffset(z);
  }, [z]);

  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    m.unbindTooltip();
    if (tip) m.bindTooltip(tip, { direction: 'top', offset: [0, -14], className: 'gh-tip' });
  }, [tip, map]);

  return null;
}

export function Line({
  points,
  color,
  weight = 4,
  opacity = 0.95,
  dash,
  glow = false,
}: {
  points: LatLon[];
  color: string;
  weight?: number;
  opacity?: number;
  dash?: string;
  glow?: boolean;
}) {
  const { map, L } = useMapCtx();
  const line = useRef<Leaflet.Polyline | null>(null);
  const halo = useRef<Leaflet.Polyline | null>(null);
  const latest = useRef(points);
  latest.current = points;

  useEffect(() => {
    const h = glow
      ? L.polyline(latest.current, { color, weight: weight * 3.2, opacity: 0.16, interactive: false, lineCap: 'round' }).addTo(map)
      : null;
    const l = L.polyline(latest.current, {
      color,
      weight,
      opacity,
      dashArray: dash,
      lineCap: 'round',
      lineJoin: 'round',
      interactive: false,
    }).addTo(map);
    line.current = l;
    halo.current = h;
    return () => {
      l.remove();
      h?.remove();
    };
  }, [map, L, color, weight, opacity, dash, glow]);

  useEffect(() => {
    line.current?.setLatLngs(points);
    halo.current?.setLatLngs(points);
  }, [points]);

  return null;
}

export function Circle({
  center,
  radius,
  color,
  fill = 0,
  weight = 1.5,
  dash,
  tip,
}: {
  center: LatLon;
  radius: number;
  color: string;
  fill?: number;
  weight?: number;
  dash?: string;
  tip?: string;
}) {
  const { map, L } = useMapCtx();
  const ref = useRef<Leaflet.Circle | null>(null);
  const latest = useRef({ center, radius });
  latest.current = { center, radius };

  useEffect(() => {
    const c = L.circle(latest.current.center, {
      radius: latest.current.radius,
      color,
      weight,
      dashArray: dash,
      fillColor: color,
      fillOpacity: fill,
      interactive: Boolean(tip),
    }).addTo(map);
    if (tip) c.bindTooltip(tip, { className: 'gh-tip', direction: 'top' });
    ref.current = c;
    return () => {
      c.remove();
    };
  }, [map, L, color, fill, weight, dash, tip]);

  useEffect(() => {
    ref.current?.setLatLng(center);
    ref.current?.setRadius(radius);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center[0], center[1], radius]);

  return null;
}
