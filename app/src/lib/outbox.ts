'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { api, ApiError, isNetworkError, type CrashReport } from './api';
import { newId } from './id';
import { useLive } from './live-store';
import type { Case } from './types';

const KEY = 'gh.outbox.v1';
/** How often a phone screen tries the reports still waiting. */
const RETRY_MS = 15_000;

interface Queued {
  /** also sent as client_id, so the server ignores a second copy of the same report */
  id: string;
  report: CrashReport;
  at: number;
}

export interface OutboxState {
  /** reports waiting on this phone */
  queued: number;
  /** cases made from saved reports this page sent, oldest first */
  sent: Case[];
  /** why the server refused a saved report (it is dropped: sending it again would not help) */
  refused: string | null;
}

function read(): Queued[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    let changed = false;
    const items = (raw as Partial<Queued>[])
      .filter((q) => q && typeof q === 'object' && q.report)
      .map((q) => {
        if (q.id) return q as Queued;
        changed = true; // saved by an older version of the app, before reports had ids
        return { ...q, id: newId() } as Queued;
      });
    if (changed) write(items);
    return items;
  } catch {
    return [];
  }
}

/** False if the phone would not store it (storage full or blocked). */
function write(items: Queued[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
    return true;
  } catch {
    return false;
  }
}

/** Worth sending again later: no network, no answer in time, or the server is down or busy. */
function retryable(err: unknown): boolean {
  return isNetworkError(err) || (err instanceof ApiError && (err.status >= 500 || err.status === 408 || err.status === 429));
}

// ---- a small store, so every screen shows the same count -------------------------------

let state: OutboxState = { queued: 0, sent: [], refused: null };
const listeners = new Set<() => void>();
const SERVER_STATE: OutboxState = { queued: 0, sent: [], refused: null };

function update(next: Partial<OutboxState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

function refresh() {
  const queued = read().length;
  if (queued !== state.queued) update({ queued });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export type SendResult = { sent: true; case: Case } | { sent: false; queued: number };

/**
 * Send a report, or keep it on the phone and send it later if there is no network, no answer
 * in time, or the server is down. A server "no" (4xx) is shown to the person instead.
 */
export async function sendReport(report: CrashReport): Promise<SendResult> {
  const item: Queued = { id: report.client_id ?? newId(), report, at: Date.now() };
  item.report = { ...report, client_id: item.id };
  try {
    return { sent: true, case: await api.reportCrash(item.report) };
  } catch (err) {
    if (!retryable(err)) throw err;
    const items = [...read(), item];
    if (!write(items)) throw err; // could not keep it: say it was not sent
    update({ queued: items.length });
    return { sent: false, queued: items.length };
  }
}

let flushing: Promise<Case[]> | null = null;

/**
 * Try to send everything saved, oldest first. One run at a time on this page (and across
 * tabs where the browser has Web Locks); the server ignores a copy it already has. Never
 * rejects. Returns the cases that went through.
 */
export function flushOutbox(): Promise<Case[]> {
  flushing ??= (async () => {
    try {
      const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
      return locks ? await locks.request(KEY, sendSaved) : await sendSaved();
    } catch {
      return [];
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

async function sendSaved(): Promise<Case[]> {
  const items = read();
  if (!items.length) {
    refresh();
    return [];
  }
  const sent: Case[] = [];
  const done = new Set<string>();
  let refused: string | null = null;
  for (const it of items) {
    try {
      sent.push(await api.reportCrash({ ...it.report, client_id: it.id }));
      done.add(it.id);
    } catch (err) {
      if (retryable(err)) break; // still no way through: the rest would fail the same way
      done.add(it.id);
      refused = err instanceof ApiError ? err.message : 'The report was refused';
    }
  }
  // read again: a report saved while this ran must stay
  if (done.size) write(read().filter((q) => !done.has(q.id)));
  const next: Partial<OutboxState> = { queued: read().length };
  if (sent.length) next.sent = [...state.sent, ...sent].slice(-20);
  if (refused) next.refused = refused;
  update(next);
  return sent;
}

/** The outbox as it is now, for showing the count and the cases sent from it. */
export function useOutbox(): OutboxState {
  return useSyncExternalStore(subscribe, () => state, () => SERVER_STATE);
}

/**
 * Keep sending saved reports while a phone screen is open: at once, when the network comes
 * back, when the live connection to the server comes back, and every 15 s.
 */
export function useOutboxRetry(): void {
  const status = useLive().status;

  useEffect(() => {
    const retry = () => void flushOutbox();
    const onStorage = (e: StorageEvent) => e.key === KEY && refresh(); // another tab
    refresh();
    retry();
    window.addEventListener('online', retry);
    window.addEventListener('storage', onStorage);
    const id = setInterval(retry, RETRY_MS);
    return () => {
      window.removeEventListener('online', retry);
      window.removeEventListener('storage', onStorage);
      clearInterval(id);
    };
  }, []);

  useEffect(() => {
    if (status === 'live') void flushOutbox();
  }, [status]);
}
