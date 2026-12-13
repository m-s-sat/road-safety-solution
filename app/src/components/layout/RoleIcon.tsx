import type { RoleIcon as Kind } from './links';

const PATHS: Record<Kind, React.ReactNode> = {
  demo: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M10 8.5v7l6-3.5z" fill="currentColor" stroke="none" />
    </>
  ),
  control: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <path d="M12 12l6-6" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  ambulance: (
    <>
      <path d="M2.5 16V8.5h11V16M13.5 11h4l3 3v2h-7" />
      <circle cx="7" cy="17" r="1.8" />
      <circle cx="17" cy="17" r="1.8" />
      <path d="M8 10.2v3.6M6.2 12h3.6" />
    </>
  ),
  hospital: (
    <>
      <path d="M4 20V7l8-4 8 4v13z" />
      <path d="M12 8.5v6M9 11.5h6M9.5 20v-3h5v3" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" />
      <circle cx="17" cy="9" r="2.4" />
      <path d="M16 14.2c2.4-.3 4.1 1.3 4.6 4.3" />
    </>
  ),
  camera: (
    <>
      <path d="M3 7h11l4 3v4l-4 3H3z" />
      <circle cx="8" cy="12" r="2" />
      <path d="M18 10l3-2v8l-3-2" />
    </>
  ),
  planning: (
    <>
      <path d="M9 4L3 6.5v13.5L9 17.5l6 2.5 6-2.5V4l-6 2.5z" />
      <path d="M9 4v13.5M15 6.5V20" />
    </>
  ),
};

/** One small line icon per screen, so each role is recognisable at a glance. */
export function RoleIcon({ kind, size = 18 }: { kind: Kind; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {PATHS[kind]}
    </svg>
  );
}
