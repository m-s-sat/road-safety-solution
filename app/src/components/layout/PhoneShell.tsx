'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSyncExternalStore, type ReactNode } from 'react';
import { SimBadge } from '@/components/ui';
import { cx } from '@/lib/cx';
import { useLive } from '@/lib/live-store';
import { useOutboxRetry } from '@/lib/outbox';
import { ConnPill } from './ConnPill';
import { Logo } from './Logo';
import { PHONE_LINKS } from './links';

const noop = () => () => {};

/** True inside a dashboard's phone frame (an iframe): then only the phone itself is drawn. */
function useEmbedded(): boolean {
  return useSyncExternalStore(
    noop,
    () => window.self !== window.top,
    () => false,
  );
}

const PUBLIC_TABS = [
  { href: '/report', label: 'Report', icon: '✚' },
  { href: '/alert', label: 'Alerts', icon: '◉' },
  { href: '/check', label: 'Ride mode', icon: '◎' },
];

/**
 * Frame for the phone screens. On a phone it fills the screen; on a laptop it is drawn as
 * a device with links to the other phone screens beside it, for demos.
 */
export function PhoneShell({
  title,
  right,
  tabs = 'public',
  children,
}: {
  title: string;
  right?: ReactNode;
  tabs?: 'public' | 'none';
  children: ReactNode;
}) {
  const path = usePathname();
  const embedded = useEmbedded();
  const live = useLive();
  // reports saved with no network go out from whichever phone screen is open
  useOutboxRetry();
  return (
    <div className={cx('flex min-h-dvh justify-center', embedded ? 'block' : 'md:items-start md:gap-9 md:px-6 md:pt-7 md:pb-10')}>
      {!embedded && (
        <aside className="sticky top-7 hidden w-[260px] shrink-0 gap-3.5 md:grid" style={{ viewTransitionName: 'phone-aside' }}>
          <Logo />
          <p className="text-[12.5px] leading-normal text-muted">
            Phone screens, shown in a device frame on a laptop. Open this page on a phone for the real size.
          </p>
          <nav className="grid gap-1" aria-label="Phone screens">
            {PHONE_LINKS.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                aria-current={path.startsWith(l.href) ? 'page' : undefined}
                className={cx(deviceLink, path.startsWith(l.href) && 'border-line-2 bg-panel text-text')}
              >
                {l.icon} {l.label}
              </Link>
            ))}
            <Link href="/control" className={deviceLink}>
              ← Control room
            </Link>
          </nav>
          <SimBadge />
        </aside>
      )}
      <div
        className={cx(
          'relative flex min-h-dvh w-full flex-col bg-bg',
          embedded
            ? 'max-w-none'
            : // a real phone: the whole screen. A laptop or tablet: a device as tall as the window allows
              'max-w-[440px] md:h-[calc(100dvh-68px)] md:min-h-[560px] md:max-h-[900px] md:overflow-auto md:rounded-[36px] md:border md:border-line-2 md:shadow-[0_0_0_10px_#060a14,0_0_0_11px_var(--line),0_40px_80px_-30px_rgba(0,0,0,0.9)]',
        )}
        // switching phone screens: the frame stays and what is inside it cross-fades
        style={{ viewTransitionName: 'phone-frame' }}
      >
        <header
          className="sticky top-0 z-[900] flex items-center gap-2.5 border-b border-line bg-[rgba(10,16,32,0.85)] px-3 pt-[max(12px,env(safe-area-inset-top))] pb-3 backdrop-blur-md xs:px-4"
          style={{ viewTransitionName: 'phone-header' }}
        >
          <Logo compact />
          <div className="grid min-w-0 gap-0.5">
            <strong className="truncate font-display text-base">{title}</strong>
            <div className="flex min-w-0 items-center gap-1.5">
              <ConnPill />
              {/* every phone screen says so while the server runs the simulation */}
              {live.sim && <SimBadge label="SIMULATED" compact />}
            </div>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">{right}</div>
        </header>
        {/* stagger: the screen's blocks arrive one after another, and a new block (an offer, a result) rises in */}
        <main className="stagger flex min-w-0 flex-1 flex-col gap-3.5 px-3 pt-4 pb-6 xs:px-4">{children}</main>
        {tabs === 'public' && (
          <nav
            className="sticky bottom-0 z-[900] grid border-t border-line bg-[rgba(10,16,32,0.92)] px-2 pt-2 pb-[calc(8px+env(safe-area-inset-bottom))] backdrop-blur-md"
            style={{ gridTemplateColumns: `repeat(${PUBLIC_TABS.length}, minmax(0, 1fr))`, viewTransitionName: 'phone-tabs' }}
            aria-label="Phone"
          >
            {PUBLIC_TABS.map((t) => {
              const on = path.startsWith(t.href);
              return (
                <Link
                  key={t.href}
                  href={t.href}
                  aria-label={t.label}
                  aria-current={on ? 'page' : undefined}
                  className={cx(
                    'grid min-h-12 justify-items-center gap-[3px] rounded-xl py-1.5 text-[11px] font-semibold transition-colors duration-300 active:scale-95',
                    on ? 'bg-amber/15 text-amber' : 'text-dim hover:text-muted',
                  )}
                >
                  <span aria-hidden className="text-lg leading-none">
                    {t.icon}
                  </span>
                  <span>{t.label}</span>
                </Link>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
}

const deviceLink =
  'rounded-xl border border-transparent px-3 py-[9px] text-[13.5px] font-semibold text-muted transition-colors duration-200 hover:bg-panel hover:text-text';
