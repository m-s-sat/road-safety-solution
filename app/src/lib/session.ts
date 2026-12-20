import { useSyncExternalStore } from 'react';
import { newId } from './id';

/**
 * Each browser has its own private demo world on the server: its own ambulances, hospitals,
 * cases and autopilot. What one visitor does never shows on another visitor's screens.
 *
 * The world is named by a random id kept in this browser. Every API call and the live
 * connection send it as `?s=…`. A link with `?s=…` joins that world, so a team phone can
 * play the driver or the hospital desk in the same demo as the laptop.
 */

const KEY = 'c2c.session.v1';
const VALID = /^[A-Za-z0-9_-]{8,64}$/;

let current: string | null = null;

function fresh(): string {
  return newId().replace(/[^A-Za-z0-9_-]/g, '');
}

/** This browser's world id ('' on the server, where there is none). */
export function sessionId(): string {
  if (typeof window === 'undefined') return '';
  if (current) return current;
  const fromLink = new URLSearchParams(window.location.search).get('s');
  let id = fromLink && VALID.test(fromLink) ? fromLink : null;
  if (!id) {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved && VALID.test(saved)) id = saved;
    } catch {
      // storage blocked (private mode on some browsers): a new world for this page
    }
  }
  current = id ?? fresh();
  try {
    localStorage.setItem(KEY, current);
  } catch {
    // keep it for this page only
  }
  return current;
}

/** The url with this browser's world id added, so it opens the same world anywhere. */
export function withSession(url: string, id: string = sessionId()): string {
  if (!id) return url;
  const [path, hash] = url.split('#', 2);
  const joined = `${path}${path.includes('?') ? '&' : '?'}s=${encodeURIComponent(id)}`;
  return hash === undefined ? joined : `${joined}#${hash}`;
}

/** Leave this world for a new, empty one (reloads the page). */
export function startFreshSession(): void {
  try {
    localStorage.setItem(KEY, fresh());
  } catch {
    // nothing to keep it in: the reload makes a new one anyway
  }
  window.location.assign(window.location.pathname);
}

// settle the id as soon as the app loads, before any phone frame on the page reads it
if (typeof window !== 'undefined') sessionId();

const noop = () => () => undefined;

/**
 * The world id for rendering: '' during server rendering and hydration, then the real id,
 * so links that carry it never cause a hydration mismatch.
 */
export function useSessionId(): string {
  return useSyncExternalStore(noop, sessionId, () => '');
}
