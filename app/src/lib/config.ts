import type { LatLon } from './types';

export type Lang = 'en' | 'te';

function pair(value: string | undefined, fallback: LatLon): LatLon {
  const parts = value?.split(',').map(Number);
  return parts && parts.length === 2 && parts.every(Number.isFinite) ? [parts[0], parts[1]] : fallback;
}

function num(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return value && Number.isFinite(n) ? n : fallback;
}

// process.env.NEXT_PUBLIC_* must be written out in full so Next.js can inline them.
/**
 * A phone on the same Wi-Fi opens the app at the laptop's address (say 192.168.1.20:3000).
 * "localhost" would then mean the phone itself, so it is swapped for the laptop's address.
 */
function sameHost(url: string): string {
  if (typeof window === 'undefined') return url;
  const here = window.location.hostname;
  if (here === 'localhost' || here === '127.0.0.1' || here === '[::1]') return url;
  return url.replace(/\/\/(localhost|127\.0\.0\.1)(?=[:/]|$)/, `//${here}`);
}

export const config = {
  get apiUrl(): string {
    return sameHost(process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:8000');
  },
  get wsUrl(): string {
    return sameHost(process.env.NEXT_PUBLIC_WS_URL ?? 'ws://localhost:8000/ws');
  },
  tileUrl: process.env.NEXT_PUBLIC_MAP_TILE_URL ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  tileAttribution:
    process.env.NEXT_PUBLIC_MAP_ATTRIBUTION ?? '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  /** Light tiles are turned dark with a CSS filter so they match the app. Set false for dark tiles. */
  mapDarken: (process.env.NEXT_PUBLIC_MAP_DARKEN ?? 'true') !== 'false',
  mapCenter: pair(process.env.NEXT_PUBLIC_MAP_CENTER, [16.6, 80.88]),
  mapZoom: num(process.env.NEXT_PUBLIC_MAP_ZOOM, 11),
  demoMode: (process.env.NEXT_PUBLIC_DEMO_MODE ?? 'true') !== 'false',
  demoAmbulanceId: process.env.NEXT_PUBLIC_DEMO_AMBULANCE_ID ?? 'AMB-12',
  demoHospitalId: process.env.NEXT_PUBLIC_DEMO_HOSPITAL_ID ?? 'H-MCH',
  demoLocation: pair(process.env.NEXT_PUBLIC_DEMO_LOCATION, [16.5948, 80.8988]),
  /** Where the nearby-alert screen pretends to be in demo mode: a helper about 900 m away. */
  demoHelperLocation: pair(process.env.NEXT_PUBLIC_DEMO_HELPER_LOCATION, [16.593, 80.8922]),
  smsFallbackNumber: process.env.NEXT_PUBLIC_SMS_FALLBACK_NUMBER ?? '',
  defaultLang: (process.env.NEXT_PUBLIC_DEFAULT_LANG === 'te' ? 'te' : 'en') as Lang,
  targetsS: (process.env.NEXT_PUBLIC_TARGETS_S ?? '60,120,600,3600').split(',').map(Number),
  /** Camera model weights. Default: the copy bundled in public/models (works offline). */
  modelUrl: process.env.NEXT_PUBLIC_MODEL_URL ?? '/models/ssdlite_mobilenet_v2/model.json',
};
