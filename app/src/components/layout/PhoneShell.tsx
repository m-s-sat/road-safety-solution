'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSyncExternalStore, type ReactNode } from 'react';
import { SimBadge } from '@/components/ui';
import { ConnPill } from './ConnPill';
import { Logo } from './Logo';
import { PHONE_LINKS } from './links';
import s from './layout.module.css';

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
  return (
    <div className={`${s.phonePage} ${embedded ? s.embed : ''}`}>
      <aside className={s.deviceBar}>
        <Logo />
        <p className={s.deviceNote}>Phone screens, shown in a device frame on a laptop. Open this page on a phone for the real size.</p>
        <nav className={s.deviceLinks} aria-label="Phone screens">
          {PHONE_LINKS.map((l) => (
            <Link key={l.href} href={l.href} className={`${s.deviceLink} ${path.startsWith(l.href) ? s.deviceLinkOn : ''}`}>
              {l.icon} {l.label}
            </Link>
          ))}
          <Link href="/control" className={s.deviceLink}>
            ← Control room
          </Link>
        </nav>
        <SimBadge />
      </aside>
      <div className={s.phone}>
        <header className={s.phoneTop}>
          <Logo compact />
          <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
            <strong style={{ fontFamily: 'var(--font-display)', fontSize: 16 }}>{title}</strong>
            <ConnPill />
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>{right}</div>
        </header>
        <main className={s.phoneBody}>{children}</main>
        {tabs === 'public' && (
          <nav className={s.phoneNav} style={{ ['--n' as string]: PUBLIC_TABS.length }} aria-label="Phone">
            {PUBLIC_TABS.map((t) => (
              <Link key={t.href} href={t.href} aria-label={t.label} className={`${s.tab} ${path.startsWith(t.href) ? s.tabOn : ''}`}>
                <span aria-hidden>{t.icon}</span>
                <span>{t.label}</span>
              </Link>
            ))}
          </nav>
        )}
      </div>
    </div>
  );
}
