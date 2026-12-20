'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AutopilotPill } from '@/components/sim/SimControls';
import { SimBadge } from '@/components/ui';
import { cx } from '@/lib/cx';
import { ConnPill } from './ConnPill';
import { DESK_LINKS, PHONE_LINKS } from './links';
import { Logo } from './Logo';
import { RoleIcon } from './RoleIcon';
import { SessionShare } from './SessionShare';

const NAV_H = 'h-16'; // 64px; the drawer starts right under it (top-16)

const deskLink =
  'group/link relative inline-flex items-center gap-[7px] whitespace-nowrap rounded-[10px] px-2.5 py-2 text-[13.5px] font-semibold text-muted transition-colors duration-200 hover:bg-white/[0.04] hover:text-text';
// the coloured underline of the current screen, sitting on the navbar's bottom edge
const deskActive =
  'bg-panel-2 text-text after:absolute after:inset-x-2.5 after:-bottom-[13px] after:h-0.5 after:origin-center after:animate-[underline-in_480ms_var(--ease-smooth)_backwards] after:rounded-sm after:bg-tone after:shadow-[0_0_10px_var(--tone)]';
const drawerItem =
  'flex min-h-12 items-center gap-3 rounded-xl border border-transparent px-3 py-2.5 transition-colors duration-200 hover:bg-panel-2 active:bg-panel-2';
const drawerHeading = 'px-1 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-dim';

export function Navbar() {
  const path = usePathname();
  const [menu, setMenu] = useState(false);
  // The drawer is open only on the page where it was opened, so any navigation closes it.
  const [drawerOn, setDrawerOn] = useState<string | null>(null);
  const drawer = drawerOn === path;
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  // While the drawer is open: the page behind it stays put, Escape closes it, and it closes
  // by itself when the window grows wide enough for the full navbar.
  useEffect(() => {
    if (!drawer) return;
    const html = document.documentElement;
    const before = html.style.overflow;
    html.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawerOn(null);
    const wide = window.matchMedia('(min-width: 1024px)');
    const onWide = () => wide.matches && setDrawerOn(null);
    document.addEventListener('keydown', onKey);
    wide.addEventListener('change', onWide);
    return () => {
      html.style.overflow = before;
      document.removeEventListener('keydown', onKey);
      wide.removeEventListener('change', onWide);
    };
  }, [drawer]);

  return (
    <>
      <nav
        className={cx(
          'sticky top-0 z-[1000] flex items-center gap-2.5 border-b border-line bg-[rgba(10,16,32,0.72)] px-3.5 backdrop-blur-[14px] backdrop-saturate-[1.4] lg:gap-[18px] lg:px-6',
          NAV_H,
        )}
        aria-label="Main"
        // stays still while the page under it changes (see the page transition in globals.css)
        style={{ viewTransitionName: 'site-header' }}
      >
        <Logo />
        <div className="ml-3 hidden items-center gap-1 lg:flex">
          {DESK_LINKS.map((l) => {
            const on = path.startsWith(l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                title={`${l.label} · ${l.who}`}
                aria-current={on ? 'page' : undefined}
                className={cx(deskLink, `tone-${l.tone}`, l.tone === 'brand' && 'text-text', on && deskActive)}
              >
                <span
                  className={cx(
                    'grid place-items-center text-tone transition-[scale,opacity] duration-300 ease-spring group-hover/link:scale-115 group-hover/link:opacity-100',
                    on ? 'opacity-100' : 'opacity-85',
                    l.tone === 'brand' && 'text-amber drop-shadow-[0_0_6px_rgba(255,176,32,0.6)]',
                  )}
                >
                  <RoleIcon kind={l.icon} size={16} />
                </span>
                {/* names show on wide screens; in between, only the current screen keeps its name */}
                <span className={cx(!on && 'hidden min-[1380px]:inline')}>{l.label}</span>
              </Link>
            );
          })}
        </div>
        <div className="ml-auto flex min-w-0 items-center gap-2.5">
          {/* every desktop width says the data is simulated: short below 1640 px so the bar never overflows */}
          <span className="hidden shrink-0 lg:inline-flex 3xl:hidden">
            <SimBadge label="SIM" compact />
          </span>
          <span className="hidden 3xl:inline-flex">
            <SimBadge />
          </span>
          <span className="hidden lg:inline-flex">
            <AutopilotPill />
          </span>
          <ConnPill compact />
          <div className="relative hidden lg:block" ref={menuRef}>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-line-2 bg-panel px-3 py-2 text-[13px] font-semibold"
              aria-expanded={menu}
              onClick={() => setMenu((v) => !v)}
            >
              📱 Phones ▾
            </button>
            {menu && (
              <div className="absolute top-[calc(100%+8px)] right-0 grid min-w-[220px] origin-top-right animate-pop rounded-[14px] border border-line-2 bg-panel p-1.5 shadow-card">
                {PHONE_LINKS.map((l) => (
                  <Link
                    key={l.href}
                    href={l.href}
                    className="flex items-center gap-2.5 rounded-[10px] px-2.5 py-[9px] text-[13.5px] font-semibold transition-colors duration-150 hover:bg-panel-2"
                    onClick={() => setMenu(false)}
                  >
                    <span aria-hidden>{l.icon}</span>
                    <span>
                      {l.label}
                      <small className="block text-[11.5px] font-medium text-muted">{l.note}</small>
                    </span>
                  </Link>
                ))}
                <SessionShare className="mt-1.5 w-[260px]" />
              </div>
            )}
          </div>
          <button
            type="button"
            className="grid size-10 shrink-0 place-items-center rounded-xl border border-line-2 bg-panel text-lg transition-colors duration-200 hover:border-[#3a5183] active:scale-95 lg:hidden"
            aria-label={drawer ? 'Close menu' : 'Menu'}
            aria-expanded={drawer}
            aria-controls="nav-drawer"
            onClick={() => setDrawerOn(drawer ? null : path)}
          >
            {/* the icon turns as it swaps */}
            <span key={drawer ? 'x' : 'menu'} className="animate-[spin-in_320ms_var(--ease-spring)_backwards]">
              {drawer ? '✕' : '☰'}
            </span>
          </button>
        </div>
      </nav>

      {/* small screens: the whole menu, scrolling on its own under the navbar */}
      {drawer && (
        <div className="fixed inset-x-0 top-16 bottom-0 z-[999] lg:hidden">
          <button
            type="button"
            aria-label="Close menu"
            tabIndex={-1}
            className="absolute inset-0 animate-fade-in bg-[rgba(4,8,18,0.6)] backdrop-blur-[2px]"
            onClick={() => setDrawerOn(null)}
          />
          <div
            id="nav-drawer"
            className="relative max-h-full animate-drop overflow-y-auto overscroll-contain border-b border-line bg-[rgba(10,16,32,0.98)] px-3.5 pt-2 pb-[calc(16px+env(safe-area-inset-bottom))] shadow-card"
          >
            <div className="mx-auto grid max-w-3xl gap-x-4 sm:grid-cols-2">
              <nav aria-label="Screens" className="stagger grid content-start gap-0.5">
                <p className={drawerHeading}>Screens</p>
                {DESK_LINKS.map((l) => {
                  const on = path.startsWith(l.href);
                  return (
                    <Link
                      key={l.href}
                      href={l.href}
                      aria-current={on ? 'page' : undefined}
                      className={cx(drawerItem, `tone-${l.tone}`, on && 'border-line-2 bg-panel-2')}
                      onClick={() => setDrawerOn(null)}
                    >
                      <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-(--tone-soft) text-tone">
                        <RoleIcon kind={l.icon} size={18} />
                      </span>
                      <span className="min-w-0">
                        <span className={cx('block text-sm font-semibold', on ? 'text-text' : 'text-text/90')}>{l.label}</span>
                        <span className="block truncate text-xs text-muted">{l.who}</span>
                      </span>
                      {on && <span className="ml-auto size-2 shrink-0 rounded-full bg-tone shadow-[0_0_8px_var(--tone)]" />}
                    </Link>
                  );
                })}
              </nav>
              <nav aria-label="Phone screens" className="stagger grid content-start gap-0.5">
                <p className={drawerHeading}>Phone screens</p>
                {PHONE_LINKS.map((l) => {
                  const on = path.startsWith(l.href);
                  return (
                    <Link
                      key={l.href}
                      href={l.href}
                      aria-current={on ? 'page' : undefined}
                      className={cx(drawerItem, on && 'border-line-2 bg-panel-2')}
                      onClick={() => setDrawerOn(null)}
                    >
                      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-amber/15 text-amber">
                        {l.icon}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold">{l.label}</span>
                        <span className="block truncate text-xs text-muted">{l.note}</span>
                      </span>
                    </Link>
                  );
                })}
                <SessionShare className="mt-3" />
                <div className="mt-3 flex flex-wrap items-center gap-2.5 border-t border-line px-1 pt-3">
                  <AutopilotPill />
                  <SimBadge />
                </div>
              </nav>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
