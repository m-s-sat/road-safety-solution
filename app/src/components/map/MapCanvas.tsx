'use client';

import L from 'leaflet';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { config } from '@/lib/config';
import type { LatLon } from '@/lib/types';
import { MapContext, type MapCtx } from './context';

export interface MapCanvasProps {
  className?: string;
  center?: LatLon;
  zoom?: number;
  /** Fit these points whenever fitKey changes. */
  fit?: LatLon[];
  fitKey?: string | number | null;
  maxFitZoom?: number;
  children?: ReactNode;
}

export default function MapCanvas({ className, center, zoom, fit, fitKey, maxFitZoom = 14, children }: MapCanvasProps) {
  const el = useRef<HTMLDivElement>(null);
  const [ctx, setCtx] = useState<MapCtx | null>(null);

  useEffect(() => {
    if (!el.current) return;
    const map = L.map(el.current, { zoomControl: false, preferCanvas: false, attributionControl: true }).setView(
      center ?? config.mapCenter,
      zoom ?? config.mapZoom,
    );
    L.tileLayer(config.tileUrl, {
      attribution: config.tileAttribution,
      maxZoom: 19,
      className: config.mapDarken ? 'gh-dark-tiles' : '',
    }).addTo(map);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    setCtx({ map, L });
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      setCtx(null);
      map.remove();
    };
    // create the map once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!ctx || !fit || fit.length === 0) return;
    if (fit.length === 1) ctx.map.setView(fit[0], Math.min(maxFitZoom, 14));
    else ctx.map.fitBounds(L.latLngBounds(fit), { padding: [48, 48], maxZoom: maxFitZoom });
    // refit only when the key changes, not on every live update
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx, fitKey]);

  return (
    <div ref={el} className={className}>
      {ctx && <MapContext.Provider value={ctx}>{children}</MapContext.Provider>}
    </div>
  );
}
