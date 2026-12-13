import type { Case, Helper, LatLon } from './types';

/** How each case was found, in words. */
export const SOURCE_LABEL: Record<string, string> = {
  report: 'Phone report',
  detector: 'Ride-mode crash detector',
  camera: 'Highway camera',
  sms: 'SMS report',
  live_test: 'Live test (dashboard)',
  simulated: 'Simulated',
};

export function sourceLabel(c: Case): string {
  return SOURCE_LABEL[c.source] ?? 'Phone report';
}

/**
 * Where a simulated helper is now. The server sends the route once with the start and
 * arrival times; every screen works the position out itself, so moving people cost the
 * server nothing. Real people are never tracked: they stay where they tapped "I'm going".
 */
export function helperPos(h: Helper, now: number): LatLon {
  if (!h.sim || h.arrived || h.arrive_at == null || h.route.length < 2) return h.arrived ? h.route[h.route.length - 1] ?? h.pos : h.pos;
  const f = Math.min(1, Math.max(0, (now - h.at) / Math.max(1, h.arrive_at - h.at)));
  return pointAlong(h.route, f);
}

/** Point a fraction f (0..1) of the way along a polyline, by length. O(n). */
export function pointAlong(pts: LatLon[], f: number): LatLon {
  if (pts.length < 2) return pts[0];
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i][0] - pts[i - 1][0], (pts[i][1] - pts[i - 1][1]) * Math.cos((pts[i][0] * Math.PI) / 180));
    seg.push(d);
    total += d;
  }
  let want = f * total;
  for (let i = 0; i < seg.length; i++) {
    if (want <= seg[i] || i === seg.length - 1) {
      const t = seg[i] ? Math.min(1, want / seg[i]) : 1;
      const a = pts[i];
      const b = pts[i + 1];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    want -= seg[i];
  }
  return pts[pts.length - 1];
}

/** The part of the route still ahead of a moving helper. */
export function routeAhead(h: Helper, now: number): LatLon[] {
  if (!h.sim || h.arrive_at == null) return h.route;
  if (h.arrived) return [];
  const f = Math.min(1, Math.max(0, (now - h.at) / Math.max(1, h.arrive_at - h.at)));
  const here = pointAlong(h.route, f);
  // keep the points after the current position (by index share; close enough for drawing)
  const from = Math.min(h.route.length - 1, Math.floor(f * (h.route.length - 1)) + 1);
  return [here, ...h.route.slice(from)];
}

export type HelperState = 'going' | 'arrived' | 'waiting';

export function helperState(h: Helper): HelperState {
  if (h.arrived) return 'arrived';
  return h.sim ? 'going' : 'waiting';
}

/** Milestones of one case, in story order, for the panel's story strip. */
export const STORY = [
  { key: 'reported', label: 'Crash found', role: 'control' },
  { key: 'ambulance_accepted', label: 'Ambulance accepted', role: 'ambulance', target: 60 },
  { key: 'bed_held', label: 'Bed held', role: 'hospital', target: 120 },
  { key: 'helper_going', label: 'Someone nearby going', role: 'people' },
  { key: 'helper_at_scene', label: 'Helper at the scene', role: 'people' },
  { key: 'at_scene', label: 'Ambulance at the scene', role: 'ambulance' },
  { key: 'patient_on_board', label: 'Patient on board', role: 'ambulance' },
  { key: 'at_hospital', label: 'Handed over at hospital', role: 'hospital' },
] as const;

export type StoryKey = (typeof STORY)[number]['key'];

/** When each story step happened (server time), or undefined if not yet. */
export function storyTimes(c: Case): Partial<Record<StoryKey, number>> {
  const t: Partial<Record<StoryKey, number>> = { reported: c.created_at, ...c.milestones };
  const firstHelper = c.helpers.reduce<number | undefined>((m, h) => (m == null || h.at < m ? h.at : m), undefined);
  if (firstHelper != null) t.helper_going = firstHelper;
  return t;
}
