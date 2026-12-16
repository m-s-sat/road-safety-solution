import { config } from './config';
import type { Answers, Autopilot, Case, Direction, FirstAidCard, Health, Helper, Hospital, Planning, Severity, Slot, Traffic } from './types';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, body?: unknown, method?: 'DELETE'): Promise<T> {
  const res = await fetch(config.apiUrl + path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { detail?: unknown };
    const detail = typeof data.detail === 'string' ? data.detail : res.statusText;
    throw new ApiError(res.status, detail);
  }
  return (await res.json()) as T;
}

export interface CrashReport {
  lat: number;
  lon: number;
  direction: Direction | null;
  answers: Answers;
  source: 'report' | 'detector';
}

const CARD_CACHE = 'gh.cards.v1';

export const api = {
  health: () => call<Health>('/health'),
  reportCrash: (r: CrashReport) => call<Case>('/api/cases', r),
  simulateCrash: () => call<Case>('/api/sim/crash', {}),
  /** Autopilot: a new simulated crash every few seconds, every role played by the simulator. */
  autopilot: (change: { on?: boolean; every_s?: number; speed?: number }) => call<Autopilot>('/api/sim/autopilot', change),
  /** A real case the team plays by hand: driver phone AMB-12, the hospital desk, the alert. */
  liveTest: () => call<Case>('/api/live-test', {}),
  ambulanceReply: (id: string, caseId: string, accept: boolean, reason?: string) =>
    call<Case>(`/api/ambulances/${id}/respond`, { case_id: caseId, accept, reason }),
  ambulanceLocation: (id: string, lat: number, lon: number) => call<unknown>(`/api/ambulances/${id}/location`, { lat, lon }),
  /** this phone stopped sharing its GPS: the simulator drives the ambulance again */
  ambulanceGpsOff: (id: string) => call<unknown>(`/api/ambulances/${id}/location`, undefined, 'DELETE'),
  hospitalReply: (id: string, caseId: string, accept: boolean, reason?: string) =>
    call<Case>(`/api/hospitals/${id}/respond`, { case_id: caseId, accept, reason }),
  setBeds: (id: string, free: number, total: number) => call<Hospital>(`/api/hospitals/${id}/beds`, { free, total }),
  going: (caseId: string, deviceId: string, lat: number, lon: number) =>
    call<Helper>(`/api/cases/${caseId}/going`, { device_id: deviceId, lat, lon }),
  worse: (caseId: string) => call<Case>(`/api/cases/${caseId}/worse`, {}),
  onboard: (caseId: string) => call<Case>(`/api/cases/${caseId}/onboard`, {}),
  arrived: (caseId: string) => call<Case>(`/api/cases/${caseId}/arrived`, {}),
  notes: (caseId: string, notes: string[]) => call<Case>(`/api/cases/${caseId}/notes`, { notes }),
  rebook: (caseId: string) => call<Case>(`/api/cases/${caseId}/rebook`, {}),
  planning: (slot: Slot) => call<Planning>(`/api/planning?slot=${slot}`),
  /** The operator marks a stretch slow or closed; routes change at once. */
  addRoadworks: (w: { side: Direction; from_km: number; to_km: number; kind: 'slow' | 'closed'; minutes: number }) =>
    call<Traffic>('/api/roadworks', w),
  clearRoadworks: (id: string) => call<Traffic>(`/api/roadworks/${id}`, undefined, 'DELETE'),
  /** Only after the operator confirmed it. Sends the camera id and score, never video. */
  cameraCrash: (cameraId: string, score: number) => call<Case>(`/api/cameras/${cameraId}/crash`, { score }),

  /** First-aid cards are cached on the phone, so they still open with no network. */
  async firstAid(severity: Severity, lang: string): Promise<FirstAidCard> {
    const key = `${severity}:${lang}`;
    try {
      const card = await call<FirstAidCard>(`/api/first-aid?severity=${severity}&lang=${lang}`);
      const all = JSON.parse(localStorage.getItem(CARD_CACHE) ?? '{}') as Record<string, FirstAidCard>;
      all[key] = card;
      localStorage.setItem(CARD_CACHE, JSON.stringify(all));
      return card;
    } catch (err) {
      const cached = (JSON.parse(localStorage.getItem(CARD_CACHE) ?? '{}') as Record<string, FirstAidCard>)[key];
      if (cached) return cached;
      throw err;
    }
  },
};
