'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { config } from '@/lib/config';
import { cx } from '@/lib/cx';
import { useLive } from '@/lib/live-store';
import { Button, CARD } from '@/components/ui';

/**
 * Screens that work without the server stay open while it connects: the home page only
 * links onwards, and a report (from the report screen or ride mode) waits in this phone's
 * outbox and sends itself once the server answers.
 */
const OPEN_WITHOUT_SERVER = new Set(['/', '/report', '/check']);

/** After this long, say it is slower than usual and offer a reload. */
const SLOW_S = 75;

/** The API on this computer or the local network, not the hosted one that sleeps. */
function isLocalServer(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === 'localhost' || host === '127.0.0.1' || /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host);
  } catch {
    return false;
  }
}

function mmss(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Nothing on a screen can be pressed until the live connection to the server is up, and the
 * screen says why. The hosted server (Render's free plan) sleeps after 15 minutes without
 * visitors and takes up to a minute to wake; without this, buttons pressed in that minute
 * seem to do nothing.
 */
export function ConnectionGate({ children }: { children: ReactNode }) {
  const live = useLive();
  const path = usePathname() ?? '/';
  const connected = live.status === 'live' && live.ready;
  const open = OPEN_WITHOUT_SERVER.has(path);
  const blocked = !connected && !open;

  // seconds without a connection, counted only while there is none
  const [waited, setWaited] = useState(0);
  useEffect(() => {
    if (connected) return;
    const start = Date.now();
    setWaited(0);
    const id = setInterval(() => setWaited(Math.round((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(id);
  }, [connected]);

  // keyboard focus moves to the notice, since the page behind it cannot be used
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (blocked) box.current?.focus();
  }, [blocked]);

  const local = isLocalServer(config.apiUrl);
  // `ready` stays true after the first snapshot, so a drop later reads as a reconnect
  const lost = live.ready;
  const title = lost ? 'Reconnecting to the server' : local ? 'Connecting to the local server' : 'Waking the server';
  const why = lost
    ? 'The live connection dropped. This usually takes a few seconds.'
    : local
      ? `The server at ${new URL(config.apiUrl).host} is not answering yet. Start it, and this page opens by itself as soon as it connects.`
      : 'The demo server runs on Render’s free plan, which sleeps after 15 minutes without visitors. Your visit is waking it, which can take up to a minute.';

  return (
    <>
      <div inert={blocked || undefined}>{children}</div>

      {blocked && (
        // fades in only after 0.4 s, so a quick connection never flashes it
        <div
          className="fixed inset-0 z-[2000] grid animate-fade-in place-items-center bg-[rgba(5,8,16,0.72)] p-4 backdrop-blur-[6px] [animation-delay:400ms] [animation-fill-mode:both] sm:p-5"
          role="presentation"
        >
          <div
            ref={box}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="conn-gate-title"
            aria-describedby="conn-gate-why"
            className={cx(CARD, 'grid w-[min(440px,100%)] gap-3.5 outline-none')}
          >
            <div className="flex items-center gap-2.5">
              <span className="size-2.5 shrink-0 animate-pulse-soft rounded-full bg-amber" aria-hidden />
              <h2 id="conn-gate-title" className="font-display text-lg font-bold">
                {title}
              </h2>
              <span className="ml-auto font-mono text-sm text-muted tabular-nums" aria-label={`waiting ${waited} seconds`}>
                {mmss(waited)}
              </span>
            </div>
            <p id="conn-gate-why" className="text-[14px] leading-[1.5] text-muted">
              {why} Buttons stay locked until the status shows <b className="text-green">Live</b>, so nothing you press gets
              lost.
            </p>
            {waited >= SLOW_S && (
              <div className="grid gap-2.5 rounded-xl border border-amber/30 bg-amber/14 px-3 py-2.5 text-[13px] text-amber">
                <span>Taking longer than usual. Check your internet connection, or reload the page.</span>
                <Button size="sm" className="justify-self-start" onClick={() => window.location.reload()}>
                  Reload the page
                </Button>
              </div>
            )}
            <p className="border-t border-line pt-3 text-[13px] text-muted">
              Need to report a crash now?{' '}
              <Link href="/report" className="font-semibold text-cyan underline-offset-2 hover:underline">
                The report screen
              </Link>{' '}
              works without the server: the report waits on the phone and sends itself once the server answers.
            </p>
          </div>
        </div>
      )}

      {!connected && open && path !== '/' && (
        <div
          role="status"
          className="fixed inset-x-3 bottom-[calc(88px+env(safe-area-inset-bottom))] z-[1100] mx-auto max-w-[440px] animate-fade-in rounded-xl border border-amber/30 bg-[rgba(10,16,32,0.94)] px-3 py-2.5 text-[13px] leading-[1.45] text-amber shadow-card [animation-delay:400ms] [animation-fill-mode:both]"
        >
          {lost ? 'Reconnecting to the server.' : local ? 'The local server is not answering yet.' : 'The server is waking up (up to a minute).'} You can
          still report: it waits on this phone and sends itself once the server answers.
        </div>
      )}
    </>
  );
}
