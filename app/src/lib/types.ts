// Shapes the server sends. Mirrors the view() methods in server/goldenhour/engine/models.py.

export type LatLon = [number, number];
export type Severity = 'critical' | 'serious' | 'minor';
export type Direction = 'N' | 'S';
export type AmbStatus = 'available' | 'offered' | 'to_scene' | 'at_scene' | 'to_hospital';
export type CaseStatus = 'dispatching' | 'en_route' | 'on_scene' | 'to_hospital' | 'closed';
export type OfferStatus = 'pending' | 'accepted' | 'declined' | 'expired';
export type AskStatus = 'pending' | 'held' | 'no' | 'expired' | 'released';

export interface Ambulance {
  id: string;
  v: number;
  pos: LatLon;
  base: LatLon;
  km: number;
  status: AmbStatus;
  case_id: string | null;
  leg: 'scene' | 'hospital' | 'base' | null;
  route: LatLon[];
  eta_s: number | null;
  trail: LatLon[];
  gps_live: boolean;
  auto: boolean;
}

export interface HospitalRecord {
  asked: number;
  yes: number;
  no: number;
  expired: number;
  full_but_free: number;
  /** decline reason -> how often ("Other: …" counts as "Other") */
  reasons: Record<string, number>;
  avg_reply_s: number | null;
}

export interface Hospital {
  id: string;
  v: number;
  name: string;
  kind: string;
  pos: LatLon;
  km: number;
  side: Direction;
  caps: string[];
  beds_free: number;
  beds_total: number;
  held: number;
  truth: number | null;
  record: HospitalRecord;
  auto: boolean;
}

export interface Offer {
  ambulance_id: string;
  eta_s: number;
  meters: number;
  sent_at: number;
  deadline: number;
  status: OfferStatus;
  reason: string | null;
  answered_at: number | null;
  route: LatLon[];
}

export interface Ask {
  hospital_id: string;
  name: string;
  eta_s: number;
  /** 1 for the first hospital asked on this case, 2 for the next… (one at a time) */
  seq: number;
  sent_at: number;
  deadline: number;
  status: AskStatus;
  reason: string | null;
  answered_at: number | null;
}

export interface Helper {
  id: string;
  pos: LatLon;
  route: LatLon[];
  meters: number;
  seconds: number;
  at: number;
  /** a simulated person; a real person's position is never tracked */
  sim: boolean;
  /** simulated people only: server time they reach the scene */
  arrive_at: number | null;
  arrived: boolean;
}

export interface Answers {
  awake: boolean | null;
  breathing: boolean | null;
  heavy_bleeding: boolean | null;
  trapped: boolean | null;
}

export interface Skipped {
  id: string;
  name: string;
  eta_s: number;
  missing: string[];
}

export interface Rerouted {
  at: number;
  leg: 'scene' | 'hospital';
  ambulance_id: string;
  eta_s: number;
}

export interface Case {
  id: string;
  v: number;
  sim: boolean;
  created_at: number;
  status: CaseStatus;
  pos: LatLon;
  reported_pos: LatLon;
  km: number | null;
  direction: Direction | null;
  severity: Severity;
  needs: string[];
  flags: string[];
  source: string;
  answers: Answers;
  ambulance_id: string | null;
  hospital_id: string | null;
  offers: Offer[];
  asks: Ask[];
  route_scene: LatLon[];
  eta_scene_s: number | null;
  route_hospital: LatLon[];
  eta_hospital_s: number | null;
  skipped: Skipped | null;
  /** last time a closed road changed the ambulance's route */
  rerouted: Rerouted | null;
  alerted: number;
  /** where the nearby-alert phone stands in demo mode: on the road 700 m before the crash */
  demo_spot: LatLon | null;
  helpers: Helper[];
  notes: string[];
  onboard: boolean;
  milestones: Partial<Record<Milestone, number>>;
  timeline: { t: number; text: string }[];
}

export type Milestone = 'ambulance_accepted' | 'bed_held' | 'helper_at_scene' | 'at_scene' | 'patient_on_board' | 'at_hospital';

export interface Gate {
  id: string;
  km: number;
  pos: LatLon;
  saves_s: number;
  cost: number | null;
}

export interface Camera {
  id: string;
  km: number;
  side: Direction;
  pos: LatLon;
  sim: boolean;
}

export interface Roadworks {
  id: string;
  side: Direction;
  from_km: number;
  to_km: number;
  kind: 'slow' | 'closed';
  /** server time it ends */
  until: number;
  sim: boolean;
  line: LatLon[];
}

/** Drive times: base x traffic (simulated, by time slot) x roadworks. */
export interface Traffic {
  slot: Slot | null;
  version: number;
  sim: boolean;
  factors: Record<string, number>;
  roadworks: Roadworks[];
}

export interface DeadZone {
  from_km: number;
  to_km: number;
  line: LatLon[];
}

export interface Report {
  t: number;
  kind: 'ambulance' | 'hospital';
  who: string | null;
  case_id: string;
  reason: string;
}

export interface Rules {
  ambulance_accept_s: number;
  hospital_reply_s: number;
  hospital_candidates: number;
  hospital_one_at_a_time: boolean;
  alert_radius_m: number;
  triage: string;
}

export interface Autopilot {
  on: boolean;
  every_s: number;
  speed: number;
  max_open: number;
  next_at: number | null;
  made: number;
}
export interface Snapshot {
  sim: boolean;
  autopilot: Autopilot | null;
  /** the units the team plays by hand in a live test */
  manual: { ambulance: string; hospital: string };
  sim_phones: LatLon[];
  km_range: [number, number];
  road: { N: LatLon[]; S: LatLon[] };
  gates: Gate[];
  dead_zones: DeadZone[];
  cameras: Camera[];
  traffic?: Traffic;
  ambulances: Ambulance[];
  hospitals: Hospital[];
  cases: Case[];
  reports: Report[];
  rules: Rules;
}

export interface Hotspot {
  id: string;
  pos: LatLon;
  km: number;
  crashes: number;
  share: number;
}

export interface Move {
  ambulance_id: string;
  to: string;
  to_km: number;
  to_pos: LatLon;
  from_pos: LatLon;
  gain_pct: number;
}

export interface Planning {
  slot: Slot;
  hotspots: Hotspot[];
  coverage_before: number;
  coverage_after: number;
  moves: Move[];
  limit_min: number;
  rule: string;
  sim: boolean;
}

export type Slot = 'night' | 'morning' | 'day' | 'eve';

export interface FirstAidCard {
  severity: Severity;
  lang: string;
  fallback: boolean;
  title: string;
  steps: string[];
  source: string | null;
  checked_by: string | null;
  draft: boolean;
}

export interface Health {
  ok: boolean;
  sim: boolean;
  sms_gateway: 'online' | 'off';
  threads: { shards: number; io: number };
  shard_backlog: number[];
  timers_pending: number;
  route_cache: { size: number; capacity: number; hits: number; misses: number };
  road: { nodes: number; edges: number };
  cases: number;
  live_clients: number;
}

export type LiveMsg =
  | { kind: 'snapshot'; data: Snapshot; now: number }
  | { kind: 'case'; data: Case; now: number }
  | { kind: 'ambulance'; data: Ambulance; now: number }
  | { kind: 'hospital'; data: Hospital; now: number }
  | { kind: 'report'; data: Report; now: number }
  | { kind: 'sim'; data: Autopilot; now: number }
  | { kind: 'traffic'; data: Traffic; now: number };
