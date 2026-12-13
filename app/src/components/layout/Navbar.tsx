'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AutopilotPill } from '@/components/sim/SimControls';
import { SimBadge } from '@/components/ui';
import { ConnPill } from './ConnPill';
import { DESK_LINKS, PHONE_LINKS } from './links';
import { Logo } from './Logo';
import { RoleIcon } from './RoleIcon';
import s from './layout.module.css';

export function Navbar() {
  const path = usePathname();
  const [menu, setMenu] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menu]);

  return (
    <>
      <nav className={s.nav} aria-label="Main">
        <Logo />
        <div className={s.links}>
          {DESK_LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              title={`${l.label} · ${l.who}`}
              className={`${s.link} tone-${l.tone} ${l.tone === 'brand' ? s.brandLink : ''} ${path.startsWith(l.href) ? s.active : ''}`}
            >
              <span className={s.linkIcon}>
                <RoleIcon kind={l.icon} size={16} />
              </span>
              <span className={s.linkText}>{l.label}</span>
            </Link>
          ))}
        </div>
        <div className={s.right}>
          <span className={s.hideXl}>
            <SimBadge />
          </span>
          <span className={s.hideSm}>
            <AutopilotPill />
          </span>
          <ConnPill />
          <div className={`${s.menu} ${s.hideSm}`} ref={menuRef}>
            <button type="button" className={s.menuBtn} aria-expanded={menu} onClick={() => setMenu((v) => !v)}>
              📱 Phones ▾
            </button>
            {menu && (
              <div className={s.menuList}>
                {PHONE_LINKS.map((l) => (
                  <Link key={l.href} href={l.href} className={s.menuItem} onClick={() => setMenu(false)}>
                    <span aria-hidden>{l.icon}</span>
                    <span>
                      {l.label}
                      <small>{l.note}</small>
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
          <button type="button" className={s.burger} aria-label="Menu" aria-expanded={drawer} onClick={() => setDrawer((v) => !v)}>
            {drawer ? '✕' : '☰'}
          </button>
        </div>
      </nav>
      <div className={s.drawer} hidden={!drawer}>
        {[...DESK_LINKS, ...PHONE_LINKS].map((l) => (
          <Link key={l.href} href={l.href} className={`${s.link} ${path.startsWith(l.href) ? s.active : ''}`} onClick={() => setDrawer(false)}>
            {l.label}
          </Link>
        ))}
        <AutopilotPill />
        <SimBadge />
      </div>
    </>
  );
}
