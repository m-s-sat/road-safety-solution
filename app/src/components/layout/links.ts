// Plain data (no 'use client'), so server components such as the home page can import it.

export type RoleTone = 'brand' | 'amber' | 'blue' | 'cyan' | 'green' | 'red' | 'violet';
export type RoleIcon = 'demo' | 'control' | 'ambulance' | 'hospital' | 'people' | 'camera' | 'planning';

export interface DeskLink {
  href: string;
  label: string;
  /** who uses this screen, for the panel */
  who: string;
  note: string;
  tone: RoleTone;
  icon: RoleIcon;
}

/** Every screen has its own colour and icon, used the same way on the map and in the menus. */
export const DESK_LINKS: DeskLink[] = [
  {
    href: '/demo',
    label: 'Live demo',
    who: 'For the panel',
    note: 'The whole story on one page: map, story strip, the driver’s and a bystander’s phones. Autopilot or live test.',
    tone: 'brand',
    icon: 'demo',
  },
  {
    href: '/control',
    label: 'Control room',
    who: '108 / NHAI operator',
    note: 'Live map, both booking loops side by side, response clocks, every case.',
    tone: 'blue',
    icon: 'control',
  },
  {
    href: '/ambulances',
    label: 'Ambulances',
    who: 'Fleet and drivers',
    note: 'Every ambulance: free or on a job, its route and ETA, its driver’s phone, declines.',
    tone: 'cyan',
    icon: 'ambulance',
  },
  {
    href: '/hospital',
    label: 'Hospitals',
    who: 'Emergency desk',
    note: 'Bed requests with a reply timer, incoming patients with crew notes, the honesty record.',
    tone: 'green',
    icon: 'hospital',
  },
  {
    href: '/people',
    label: 'People',
    who: 'Public nearby',
    note: 'Who reported, phones alerted, who chose to help and where they are. Routes only for them.',
    tone: 'amber',
    icon: 'people',
  },
  {
    href: '/cameras',
    label: 'Cameras',
    who: 'Highway CCTV',
    note: 'A vision model spots vehicles that collide and stop; an operator confirms.',
    tone: 'red',
    icon: 'camera',
  },
  {
    href: '/planning',
    label: 'Planning',
    who: 'District planners',
    note: 'Crash hotspots by time of day, where ambulances should wait, median gates.',
    tone: 'violet',
    icon: 'planning',
  },
];

export const PHONE_LINKS = [
  { href: '/report', label: 'Report a crash', note: 'Anyone at the scene', icon: '✚' },
  { href: '/check', label: 'Ride mode', note: 'Crash detector · Are you OK?', icon: '◎' },
  { href: '/alert', label: 'Nearby alert', note: 'First aid · route if you go', icon: '◉' },
  { href: '/driver', label: 'Ambulance driver', note: 'Job offer · route · notes', icon: '➜' },
];
