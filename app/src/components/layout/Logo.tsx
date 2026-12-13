import Link from 'next/link';

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <Link
      href="/"
      className="group inline-flex shrink-0 items-center gap-2.5 font-display text-lg font-bold tracking-[-0.02em]"
      aria-label="Crash2Care home"
    >
      <span className="grid size-[34px] place-items-center rounded-[11px] border border-line-2 bg-[radial-gradient(circle_at_30%_20%,#1d2c4d,#0b1222)] shadow-[0_0_22px_rgba(255,176,32,0.18)] transition-[box-shadow,scale] duration-300 ease-smooth group-hover:scale-105 group-hover:shadow-[0_0_30px_rgba(255,176,32,0.38)]">
        {/* the app icon's mark: a care cross with a heartbeat through it (see app/icon.svg) */}
        <svg width="24" height="24" viewBox="6 6 52 52" aria-hidden>
          <rect x="23" y="8" width="18" height="48" rx="4" fill="#FFB020" />
          <rect x="8" y="23" width="48" height="18" rx="4" fill="#FFB020" />
          <path
            d="M8 32h12l4-6 6 12 5-9 3 3h18"
            pathLength={1}
            strokeDasharray="1 1"
            className="animate-heartbeat"
            fill="none"
            stroke="#0B1222"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      {!compact && (
        <span>
          {/* the "2" between Crash and Care: the crash, in red, on its way to care */}
          Crash<span className="mx-px text-red">2</span>
          <span className="text-amber">Care</span>
        </span>
      )}
    </Link>
  );
}
