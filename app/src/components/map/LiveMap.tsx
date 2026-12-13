'use client';

import dynamic from 'next/dynamic';
import type { MapCanvasProps } from './MapCanvas';

/** The map, loaded only in the browser (Leaflet needs `window`). */
export const LiveMap = dynamic<MapCanvasProps>(() => import('./MapCanvas'), {
  ssr: false,
  loading: () => (
    <div
      style={{
        display: 'grid',
        placeItems: 'center',
        height: '100%',
        minHeight: 200,
        color: 'var(--muted)',
        fontSize: 13,
        background: '#0b1222',
        borderRadius: 'inherit',
      }}
    >
      Loading map…
    </div>
  ),
});
