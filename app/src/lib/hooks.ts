'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { config } from './config';
import { newId } from './id';
import type { LatLon } from './types';

/**
 * Current time in seconds, rounded down to `ms` and refreshed every `ms`. Drives countdowns.
 *
 * The server and the first (hydrating) browser render both see 0, so the HTML never carries a
 * time that the browser would disagree with; React re-renders with the real time straight
 * after hydrating. Screens opened by client navigation get the real time on their first render.
 */
export function useNow(ms = 500): number {
  const subscribe = useCallback(
    (tick: () => void) => {
      const id = setInterval(tick, ms);
      return () => clearInterval(id);
    },
    [ms],
  );
  // rounded, so two reads inside the same window give the same value, as React requires
  const read = useCallback(() => (Math.floor(Date.now() / ms) * ms) / 1000, [ms]);
  return useSyncExternalStore(subscribe, read, serverNow);
}

const serverNow = () => 0;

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
      v = `dev-${newId()}`;
      localStorage.setItem('gh.device', v);
    }
    setId(v);
  }, []);
  return id;
}

/** Remember the latest value without re-running effects. */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

const FLAG_EVENT = 'gh:stored-flag';

/**
 * An on/off choice kept on this device (localStorage), shared by every tab and embedded screen
 * of the app. Off on the server and while hydrating, then the stored value, so the HTML never
 * disagrees with the browser.
 */
export function useStoredFlag(key: string): [boolean, (on: boolean) => void] {
  const subscribe = useCallback(
    (changed: () => void) => {
      const onStorage = (e: StorageEvent) => e.key === key && changed();
      window.addEventListener('storage', onStorage); // other tabs and frames
      window.addEventListener(FLAG_EVENT, changed); // this page
      return () => {
        window.removeEventListener('storage', onStorage);
        window.removeEventListener(FLAG_EVENT, changed);
      };
    },
    [key],
  );
  const on = useSyncExternalStore(subscribe, () => localStorage.getItem(key) === '1', () => false);
  const set = useCallback(
    (v: boolean) => {
      localStorage.setItem(key, v ? '1' : '0');
      window.dispatchEvent(new Event(FLAG_EVENT));
    },
    [key],
  );
  return [on, set];
}
