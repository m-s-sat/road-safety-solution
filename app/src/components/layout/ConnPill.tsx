'use client';

import { useLive } from '@/lib/live-store';
import s from './layout.module.css';

export function ConnPill() {
  const { status } = useLive();
  const map = {
    live: { cls: s.connLive, text: 'Live' },
    connecting: { cls: s.connWait, text: 'Connecting…' },
    offline: { cls: s.connOff, text: 'Server offline · retrying' },
  } as const;
  const m = map[status];
  return (
    <span className={s.conn} role="status">
      <span className={`${s.connDot} ${m.cls}`} />
      {m.text}
    </span>
  );
}
