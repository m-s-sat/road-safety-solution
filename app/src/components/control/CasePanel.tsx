import { Card, Empty, Pill, Ring } from '@/components/ui';
import { ASK_STATUS, CAP_LABEL, CASE_STATUS, OFFER_STATUS, SEVERITY, ago, clock, dist, mins, where } from '@/lib/format';
import { sourceLabel } from '@/lib/sim';
import type { Case, Rules } from '@/lib/types';
import { CaseKind } from '@/components/sim/SimControls';
import s from './control.module.css';


export function CasePanel({ c, now, rules }: { c: Case | null; now: number; rules: Rules | null }) {
  if (!c) {
    return (
      <Card title="Selected case" className={s.side}>
        <Empty icon="◎">
          No live case yet.
          <br />
          Press <b>Simulate a crash</b>, or report one from the phone screen.
        </Empty>
      </Card>
    );
  }
  const sev = SEVERITY[c.severity];
  const st = CASE_STATUS[c.status];
  const batches = [...new Set(c.asks.map((a) => a.batch))];
  return (
    <div className={s.side}>
      <Card>
        <div className={s.caseHead}>
          <div>
            <div className={s.caseId}>{c.id}</div>
            <div className={s.where}>{where(c.km, c.direction)}</div>
            <div className={s.where}>
              {sourceLabel(c)} · {ago(c.created_at, now)}
            </div>
            <div style={{ marginTop: 6 }}>
              <CaseKind c={c} small />
            </div>
          </div>
          <div style={{ display: 'grid', gap: 6, justifyItems: 'end' }}>
            <Pill tone={sev.tone} dot pulse={c.status !== 'closed'}>
              {sev.label}
            </Pill>
            <Pill tone={st.tone}>{st.label}</Pill>
          </div>
        </div>
        {c.needs.length > 0 && (
          <div className={s.chips}>
            {c.needs.map((n) => (
              <Pill key={n} tone="violet">
                needs {CAP_LABEL[n] ?? n}
              </Pill>
            ))}
          </div>
        )}
        {c.flags.map((f) => (
          <div key={f} className={s.skip} style={{ color: 'var(--amber)', background: 'var(--amber-soft)', borderColor: 'rgba(255,176,32,.4)' }}>
            {f}
          </div>
        ))}

        <div className={s.section}>
          <div className={s.sectionTitle}>
            Ambulance <small>fastest first · {rules?.ambulance_accept_s ?? 60} s each</small>
          </div>
          <div className={s.rows}>
            {c.offers.map((o, i) => {
              const os = OFFER_STATUS[o.status];
              return (
                <div key={i} className={`${s.row} ${o.status === 'accepted' ? s.rowOn : ''}`}>
                  <span className={s.rowName}>
                    {o.ambulance_id}
                    <small>
                      {mins(o.eta_s)} · {dist(o.meters)}
                      {o.reason ? ` · ${o.reason}` : ''}
                    </small>
                  </span>
                  {o.status === 'pending' ? (
                    <Ring value={o.deadline - now} total={o.deadline - o.sent_at} size={38} stroke={4} label={Math.max(0, Math.round(o.deadline - now))} />
                  ) : (
                    <span />
                  )}
                  <Pill tone={os.tone}>{os.label}</Pill>
                </div>
              );
            })}
          </div>
        </div>

        <div className={s.section}>
          <div className={s.sectionTitle}>
            Hospital beds{' '}
            <small>
              {rules?.hospital_batch ?? 3} at a time · {Math.round((rules?.hospital_reply_s ?? 120) / 60)} min
            </small>
          </div>
          {batches.map((b) => (
            <div key={b}>
              <div className={s.batch}>ROUND {b}</div>
              <div className={s.rows}>
                {c.asks
                  .filter((a) => a.batch === b)
                  .map((a) => {
                    const as = ASK_STATUS[a.status];
                    return (
                      <div key={`${b}-${a.hospital_id}`} className={`${s.row} ${a.status === 'held' ? s.rowOn : ''}`}>
                        <span className={s.rowName}>
                          {a.name}
                          <small>
                            {mins(a.eta_s)} away{a.reason ? ` · ${a.reason}` : ''}
                          </small>
                        </span>
                        {a.status === 'pending' ? (
                          <Ring value={a.deadline - now} total={a.deadline - a.sent_at} size={38} stroke={4} label={Math.max(0, Math.round(a.deadline - now))} />
                        ) : (
                          <span />
                        )}
                        <Pill tone={as.tone}>{as.label}</Pill>
                      </div>
                    );
                  })}
              </div>
            </div>
          ))}
          {c.skipped && (
            <div className={s.skip}>
              ✕ Skipped nearest: <b>{c.skipped.name}</b> ({mins(c.skipped.eta_s)}) · no {c.skipped.missing.map((m) => CAP_LABEL[m] ?? m).join(', ')}
            </div>
          )}
        </div>

        <div className={s.section}>
          <div className={s.sectionTitle}>
            People nearby <small>one-way alert · no reply needed</small>
          </div>
          <div className={s.people}>
            <div className={s.stat}>
              <div className={s.statNum}>{c.alerted}</div>
              <div className={s.statLabel}>phones alerted within {(rules?.alert_radius_m ?? 2000) / 1000} km</div>
            </div>
            <div className={s.stat}>
              <div className={s.statNum} style={{ color: 'var(--amber)' }}>
                {c.helpers.length}
              </div>
              <div className={s.statLabel}>tapped “I&apos;m going” · route shown on map</div>
            </div>
          </div>
        </div>

        {c.notes.length > 0 && (
          <div className={s.section}>
            <div className={s.sectionTitle}>Crew notes</div>
            <div className={s.chips} style={{ marginTop: 0 }}>
              {c.notes.map((n) => (
                <Pill key={n} tone="cyan">
                  {n}
                </Pill>
              ))}
            </div>
          </div>
        )}

        <div className={s.section}>
          <div className={s.sectionTitle}>What happened</div>
          <ol className={s.timeline}>
            {c.timeline
              .slice(-8)
              .reverse()
              .map((e, i) => (
                <li key={i}>
                  <time>{clock(e.t)}</time>
                  <span>{e.text}</span>
                </li>
              ))}
          </ol>
        </div>
      </Card>
    </div>
  );
}
