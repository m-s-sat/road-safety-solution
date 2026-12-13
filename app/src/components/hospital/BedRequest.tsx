'use client';

import { useState } from 'react';
import { Button, Chip, Notice, Pill, Ring } from '@/components/ui';
import { api } from '@/lib/api';
import { CAP_LABEL, SEVERITY, mins, where } from '@/lib/format';
import type { Ask, Case, Hospital } from '@/lib/types';
import s from './hospital.module.css';

const FULL_REASONS = ['Full: no bed free', 'No ICU bed', 'CT not working', 'No surgeon on duty'];

/** One incoming bed request: 2-minute ring, what the patient needs, Accept or We're full. */
export function BedRequest({ c, ask, hospital, now }: { c: Case; ask: Ask; hospital: Hospital; now: number }) {
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const left = ask.deadline - now;
  const sev = SEVERITY[c.severity];

  async function reply(accept: boolean) {
    setSending(true);
    setError(null);
    try {
      await api.hospitalReply(hospital.id, c.id, accept, accept ? undefined : reason ?? undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send');
    } finally {
      setSending(false);
    }
  }

  return (
    <article className={s.request} aria-label={`Bed request ${c.id}`}>
      <Ring value={left} total={ask.deadline - ask.sent_at} size={112} stroke={9} tone={left < 30 ? 'red' : 'amber'} label={Math.max(0, Math.round(left))} sub="seconds" />
      <div>
        <div className={s.reqTitle}>
          Bed needed <Pill tone={sev.tone} dot pulse>{sev.label}</Pill> <span className="mono muted" style={{ fontSize: 13 }}>{c.id}</span>
        </div>
        <p className={s.reqMeta}>
          {where(c.km, c.direction)} · about {mins(ask.eta_s)} by ambulance · round {ask.batch}
        </p>
        <div className={s.needs}>
          {(c.needs.length ? c.needs : ['trauma_team']).map((n) => {
            const has = hospital.caps.includes(n);
            return (
              <span key={n} className={s.need}>
                <span className={has ? s.yes : s.no}>{has ? '✓' : '✕'}</span>
                {CAP_LABEL[n] ?? n}
              </span>
            );
          })}
        </div>
        {!declining ? (
          <div className={s.actions}>
            <Button variant="green" size="lg" onClick={() => reply(true)} disabled={sending}>
              Accept · hold a bed
            </Button>
            <Button variant="outlineRed" size="lg" onClick={() => setDeclining(true)} disabled={sending}>
              We&apos;re full
            </Button>
          </div>
        ) : (
          <>
            <p className="muted" style={{ fontSize: 13 }}>
              Pick a reason. It goes on your record and to the operator.
            </p>
            <div className={s.reasons}>
              {FULL_REASONS.map((r) => (
                <Chip key={r} on={reason === r} onClick={() => setReason(r)}>
                  {r}
                </Chip>
              ))}
            </div>
            <div className={s.actions} style={{ marginTop: 12 }}>
              <Button variant="danger" onClick={() => reply(false)} disabled={!reason || sending}>
                Send “full”
              </Button>
              <Button onClick={() => setDeclining(false)}>Back</Button>
            </div>
          </>
        )}
        {error && (
          <div style={{ marginTop: 10 }}>
            <Notice tone="red">{error}</Notice>
          </div>
        )}
      </div>
    </article>
  );
}
