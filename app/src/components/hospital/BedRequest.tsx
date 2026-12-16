'use client';

import { useState } from 'react';
import { Button, Chip, Notice, Pill, Ring } from '@/components/ui';
import { api } from '@/lib/api';
import { CAP_LABEL, SEVERITY, mins, where } from '@/lib/format';
import type { Ask, Case, Hospital } from '@/lib/types';

const NO_REASONS = ['Full: no bed free', 'No ICU bed', 'CT not working', 'No surgeon on duty', 'Other'];
const OTHER = 'Other';

/** Amber-edged request card: ring on the left from sm up, above the details on phones. */
const REQUEST =
  'grid grid-cols-1 gap-[18px] rounded-card border border-amber/45 p-4 ' +
  'bg-[linear-gradient(135deg,rgba(255,176,32,0.1),rgba(17,26,46,0.9)_45%)] ' +
  'shadow-[0_0_0_4px_rgba(255,176,32,0.05),var(--shadow-card)] sm:grid-cols-[auto_minmax(0,1fr)]';

/** One incoming bed request. Hospitals are asked one at a time, nearest first: a countdown
 *  ring, what the patient needs, Accept or Say no. A no needs a reason ("Other" needs a note),
 *  and the next nearest hospital is asked at once. */
export function BedRequest({ c, ask, hospital, now }: { c: Case; ask: Ask; hospital: Hospital; now: number }) {
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = ask.deadline - now;
  const sev = SEVERITY[c.severity];
  const other = reason === OTHER;
  const ready = reason !== null && (!other || note.trim().length >= 3);
  const sent = other ? `${OTHER}: ${note.trim()}` : reason;

  async function reply(accept: boolean) {
    setSending(true);
    setError(null);
    try {
      await api.hospitalReply(hospital.id, c.id, accept, accept ? undefined : sent ?? undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send');
    } finally {
      setSending(false);
    }
  }

  return (
    <article className={REQUEST} aria-label={`Bed request ${c.id}`}>
      <Ring value={left} total={ask.deadline - ask.sent_at} size={112} stroke={9} tone={left < 20 ? 'red' : 'amber'} label={Math.max(0, Math.round(left))} sub="seconds" />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 font-display text-[19px] leading-[normal] font-bold">
          Bed needed <Pill tone={sev.tone} dot pulse>{sev.label}</Pill> <span className="mono muted text-[13px]">{c.id}</span>
        </div>
        <p className="mt-1 text-[13px] text-muted">
          {where(c.km, c.direction)} · about {mins(ask.eta_s)} by ambulance · request {ask.seq} for this case
        </p>
        <div className="my-3 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-1.5">
          {(c.needs.length ? c.needs : ['trauma_team']).map((n) => {
            const has = hospital.caps.includes(n);
            return (
              <span key={n} className="flex min-w-0 items-center gap-2 rounded-[10px] border border-line bg-bg-2 px-2.5 py-[7px] text-[13px] font-semibold">
                <span className={has ? 'text-green' : 'text-red'}>{has ? '✓' : '✕'}</span>
                {CAP_LABEL[n] ?? n}
              </span>
            );
          })}
        </div>
        {!declining ? (
          // phones: both buttons full width, one under the other
          <div className="grid grid-cols-1 gap-2.5 sm:flex sm:flex-wrap">
            <Button variant="green" size="lg" onClick={() => reply(true)} disabled={sending}>
              Accept · hold a bed
            </Button>
            <Button variant="outlineRed" size="lg" onClick={() => setDeclining(true)} disabled={sending}>
              Say no
            </Button>
          </div>
        ) : (
          <>
            <p className="muted text-[13px]">Pick a reason. It goes on your record and to the operator, and the next nearest hospital is asked at once.</p>
            <div className="mt-2.5 flex flex-wrap gap-2 sm:gap-1.5">
              {NO_REASONS.map((r) => (
                <Chip key={r} on={reason === r} onClick={() => setReason(r)}>
                  {r}
                </Chip>
              ))}
            </div>
            {other && (
              <label className="mt-2.5 grid gap-1 text-[13px]">
                <span className="muted">What is the reason?</span>
                <input
                  type="text"
                  value={note}
                  maxLength={100}
                  autoFocus
                  placeholder="For example: lift out of order"
                  onChange={(e) => setNote(e.target.value)}
                  className="min-h-10 rounded-[10px] border border-line bg-bg-2 px-3 py-2 text-[14px] text-text outline-none focus:border-amber"
                />
              </label>
            )}
            {/* phones: the two buttons share the row equally */}
            <div className="mt-3 flex flex-wrap gap-2.5 *:flex-1 sm:*:flex-none">
              <Button variant="danger" onClick={() => reply(false)} disabled={!ready || sending}>
                Send no
              </Button>
              <Button onClick={() => setDeclining(false)}>Back</Button>
            </div>
          </>
        )}
        {error && (
          <div className="mt-2.5">
            <Notice tone="red">{error}</Notice>
          </div>
        )}
      </div>
    </article>
  );
}
