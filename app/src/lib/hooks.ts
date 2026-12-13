'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { config } from './config';
import type { LatLon } from './types';

/** Current time in seconds, refreshed every `ms`. Drives countdowns. */
export function useNow(ms = 500): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export interface Geo {
  pos: LatLon;
  accuracy: number | null;
  speedKmh: number | null;
  demo: boolean;
  error: string | null;
}

const DEMO_GEO: Geo = { pos: config.demoLocation, accuracy: null, speedKmh: null, demo: true, error: null };

/**
 * The phone's position. Falls back to the demo location (and says so) if GPS is refused.
 * With `enabled` false it does not ask for GPS at all and returns the demo location.
 */
export function useGeolocation(watch = false, enabled = true): Geo {
  const [geo, setGeo] = useState<Geo>(DEMO_GEO);
  useEffect(() => {
    if (!enabled) {
      setGeo(DEMO_GEO);
      return;
    }
    if (!('geolocation' in navigator)) {
      setGeo((g) => ({ ...g, error: 'No GPS on this device' }));
      return;
    }
    const ok = (p: GeolocationPosition) =>
      setGeo({
        pos: [p.coords.latitude, p.coords.longitude],
        accuracy: p.coords.accuracy,
        speedKmh: p.coords.speed == null ? null : p.coords.speed * 3.6,
        demo: false,
        error: null,
      });
    const fail = (e: GeolocationPositionError) => setGeo((g) => ({ ...g, error: e.message || 'Location refused' }));
    const opts = { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 };
    if (!watch) {
      navigator.geolocation.getCurrentPosition(ok, fail, opts);
      return;
    }
    const id = navigator.geolocation.watchPosition(ok, fail, opts);
    return () => navigator.geolocation.clearWatch(id);
  }, [watch, enabled]);
  return geo;
}

/**
 * Demo mode uses the demo location on the highway unless the person switches to real GPS,
 * so a laptop in another city can still run the story. The choice is kept on the device.
 */
export function useLocationChoice(): [boolean, (v: boolean) => void] {
  const [real, setReal] = useState(!config.demoMode);
  useEffect(() => {
    if (config.demoMode && localStorage.getItem('gh.realGps') === '1') setReal(true);
  }, []);
  const set = (v: boolean) => {
    localStorage.setItem('gh.realGps', v ? '1' : '0');
    setReal(v);
  };
  return [real, set];
}

/** A stable random id for this phone, kept on the device. Never tied to a name or number. */
export function useDeviceId(): string {
  const [id, setId] = useState('');
  useEffect(() => {
    let v = localStorage.getItem('gh.device');
    if (!v) {
      v = `dev-${crypto.randomUUID()}`;
      localStorage.setItem('gh.device', v);
    }
    setId(v);
  }, []);
  return id;
}

/** Remember the latest value without re-run