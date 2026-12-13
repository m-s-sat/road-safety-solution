import { api, type CrashReport } from './api';
import type { Case } from './types';

const KEY = 'gh.outbox.v1';

interface Queued {
  report: CrashReport;
  at: number;
}

function read(): Queued[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Queued[];
  } catch {
    return [];
  }
}

function write(items: Queued[]) {
  localStorage.setItem(KEY, JSON.stringify(items));
}

export type SendResult = { sent: true; case: Case } | { sent: false; queued: number };

/**
 * Send a report, or keep it on the phone if there is no network and retry later.
 * Only network failures are queued; a server "no" (4xx) is shown to the person.
 */
export async function sendReport(report: CrashReport): Promise<SendResult> {
  try {
    return { sent: true, case: await api.reportCrash(report) };
  } catch (err) {
    if (err instanceof TypeError) {
      const items = [...read(), { report, at: Date.now() }];
      write(items);
      return { sent: false, queued: items.length };
    }
    throw err;
  }
}

/** Try to send everything queued. Returns the cases that went through. */
export async function flushOutbox(): Promise<Case[]> {
  const items = read();
  if (!items.length) return [];
  const sent: Case[] = [];
  const left: Queued[] = [];
  for (const it of items) {
    try {
      sent.push(await api.reportCrash(it.report));
    } catch {
      left.push(it);
    }
  }
  write(left);
  return sent;
}

export function queuedCount(): number {
  return read().length;
}
