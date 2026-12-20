import { config } from './config';
import { withSession } from './session';
import type { Answers, Autopilot, Case, Direction, FirstAidCard, Health, Helper, Hospital, Planning, Severity, Slot, Traffic } from './types';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** A request that gets no answer in this long fails (a hung mobile connection would otherwise wait for minutes). */
const TIMEOUT_MS = 10_000;

/** A signal that aborts after `ms`, and a function to call once the response is read. */
function timeout(ms: number): { signal: AbortSignal; done: () => void } {
  if (typeof AbortSignal.timeout === 'function') return { signal: AbortSignal.timeout(ms), done: () => undefined };
  // older browsers: the same with a controller and a timer
  const ctl = new AbortController();
  const id = setTimeout(() => ctl.abort(new DOMException('The server took too long to answer', 'TimeoutError')), ms);
  return { signal: ctl.signal, done: () => clearTimeout(id) };
}

/** The server's reason: FastAPI's `detail` string, or the messages of a validation error. */
function reason(data: unknown, res: Response): string {
  const detail = (data as { detail?: unknown } | null)?.detail;
  if (typeof detail === 'string' && detail) return detail;
  if (Array.isArray(detail)) {
    const msgs = detail.map((d) => (d && typeof d === 'object' && 'msg' in d ? String(d.msg) : '')).filter(Boolean);
    if (msgs.length) return msgs.join('; ');
  }
  // HTTP/2 responses have no status text
  return res.statusText || `Server error ${res.status}`;
}

async function call<T>(path: string, body?: unknown, method?: 'DELETE'): Promise<T> {
  const t = timeout(TIMEOUT_MS);
  try {
    // every call goes to this browser's own demo world on the server (lib/session.ts)
    const res = await fetch(config.apiUrl + withSession(path), {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: t.signal,
    });
    if (!res.ok) throw new ApiError(res.status, reason(await res.json().catch(() => null), res));
    return (await res.json()) as T;
  } finally {
    t.done();
  }
}

/** No network, the server unreachable, or no answer in time: worth trying again later. */
export function isNetworkError(e: unknown): boolean {
  if (e instanceof TypeError) return true;
  const name = (e as { name?: unknown } | null)?.name;
  return name === 'TimeoutError' || name === 'AbortError';
}

/** A short message for the person, for any error from these calls. */
export function errorText(e: unknown, fallback = 'Something went wrong. Try again.'): string {
  if (e instanceof ApiError) return e.message || `Server error ${e.status}`;
  if (isNetworkError(e)) {
    return (e as { name?: unknown }).name === 'TypeError' ? 'Server not reachable. Check the connection and try again.' : 'The server took too long to answer. Try again.';
  }
  return fallback;
}

export interface CrashReport {
  lat: number;
  lon: number;
  direction: Direction | null;
  answers: Answers;
  source: 'report' | 'detector';
  /** Set by the outbox: the server ignores a second copy of the same report. */
  client_id?: string;
}

const CARD_CACHE = 'gh.cards.v1';

export const api = {
  health: () => call<Health>('/health'),
  reportCrash: (r: CrashReport) => call<Case>('/api/cases', r),
  simulateCrash: () => call<Case>('/api/sim/crash', {}),
  /** Autopilot: a new simulated crash every 30–90 s (every_s), every role played by the simulator. */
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
