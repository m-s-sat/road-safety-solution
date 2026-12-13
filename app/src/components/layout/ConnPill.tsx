'use client';

import { cx } from '@/lib/cx';
import { useLive } from '@/lib/live-store';

const STATES = {
  live: { dot: 'bg-green shadow-[0_0_10px_var(--green)]', ring: 'bg-green', text: 'Live' },
  connecting: { dot: 'bg-amber animate-pulse-soft', ring: '', text: 'Connecting…' },
  offline: { dot: 'bg-red', ring: '', text: 'Server offline · retrying' },
} as const;

/** Connection to the engine. `compact`: on small screens only the dot shows (the text stays for screen readers). */
export function ConnPill({ compact }: { compact?: boolean }) {
  const { status } = useLive();
  const m = STATES[status];
  return (
    <span className="inline-flex min-w-0 items-center gap-[7px] text-xs font-semibold text-muted" role="status" title={m.text}>
      <span className="relative grid size-2 shrink-0 place-items-center">
        {/* a soft ripple while live data flows */}
        {m.ring && <span className={cx('absolute inset-0 animate-ping rounded-full opacity-60 [animation-duration:2s]', m.ring)} />}
        <span className={cx('relative size-2 rounded-full transition-colors duration-500', m.dot)} />
      </span>
      <span className={cx('truncate', compact && 'max-sm:sr-only')}>{m.text}</span>
    </span>
  );
}
