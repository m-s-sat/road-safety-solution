import type { AmbStatus, AskStatus, CaseStatus, Direction, OfferStatus, Severity } from './types';

export function mmss(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return '–:––';
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

export function mins(seconds: number | null | undefined): string {
  if (seconds == null) return '–';
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}

export function dist(meters: number | null | undefined): string {
  if (meters == null) return '–';
  return meters < 1000 ? `${Math.round(meters / 10) * 10} m` : `${(meters / 1000).toFixed(1)} km`;
}

export function ago(t: number, now: number): string {
  const s = Math.max(0, now - t);
  if (s < 60) return `${Math.round(s)} s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}

export function clock(t: number): string {
  if (!t) return '--:--'; // the time is not known yet (server render, before hydration)
  return new Date(t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const SEVERITY: Record<Severity, { label: string; tone: Tone }> = {
  critical: { label: 'Critical', tone: 'red' },
  serious: { label: 'Serious', tone: 'amber' },
  minor: { label: 'Minor', tone: 'muted' },
};

export const CAP_LABEL: Record<string, string> = {
  trauma_team: 'Trauma team',
  icu: 'ICU bed',
  ct: 'CT scan',
  neuro: 'Neurosurgeon',
  ortho: 'Bone surgeon',
  blood: 'Blood bank',
  burns: 'Burns unit',
};

export const CASE_STATUS: Record<CaseStatus, { label: string; tone: Tone }> = {
  dispatching: { label: 'Finding help', tone: 'amber' },
  en_route: { label: 'Ambulance coming', tone: 'cyan' },
  on_scene: { label: 'At the scene', tone: 'cyan' },
  to_hospital: { label: 'To hospital', tone: 'green' },
  closed: { label: 'Handed over', tone: 'muted' },
};

export const AMB_STATUS: Record<AmbStatus, string> = {
  available: 'Free',
  offered: 'Job offered',
  to_scene: 'To the crash',
  at_scene: 'At the scene',
  to_hospital: 'To hospital',
};

export const OFFER_STATUS: Record<OfferStatus, { label: string; tone: Tone }> = {
  pending: { label: 'Waiting', tone: 'amber' },
  accepted: { label: 'Accepted', tone: 'green' },
  declined: { label: 'Declined', tone: 'red' },
  expired: { label: 'No answer', tone: 'red' },
};

export const ASK_STATUS: Record<AskStatus, { label: string; tone: Tone }> = {
  pending: { label: 'Asked', tone: 'amber' },
  held: { label: 'Bed held', tone: 'green' },
  no: { label: 'No', tone: 'red' },
  expired: { label: 'No reply', tone: 'red' },
  released: { label: 'Released', tone: 'muted' },
};

export function dirLabel(d: Direction | null | undefined): string {
  return d === 'N' ? 'northbound' : d === 'S' ? 'southbound' : 'direction unknown';
}

export function where(km: number | null | undefined, d: Direction | null | undefined): string {
  return km == null ? 'Off the highway' : `NH16 · km ${km.toFixed(1)} · ${dirLabel(d)}`;
}

export type Tone = 'red' | 'amber' | 'cyan' | 'green' | 'muted' | 'violet';
