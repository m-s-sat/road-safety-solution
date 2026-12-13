'use client';

import { createContext, useContext } from 'react';
import type * as Leaflet from 'leaflet';

// Leaflet touches `window` when imported, so only MapCanvas (loaded in the browser) imports
// it. Layers get the module and the map from this context and import types only.
export interface MapCtx {
  map: Leaflet.Map;
  L: typeof Leaflet;
}

export const MapContext = createContext<MapCtx | null>(null);

export function useMapCtx(): MapCtx {
  const ctx = useContext(MapContext);
  if (!ctx) throw new Error('Map layers must be inside <LiveMap>');
  return ctx;
}
