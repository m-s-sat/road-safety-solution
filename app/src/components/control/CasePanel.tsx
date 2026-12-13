import { Card, Empty, Pill, Ring } from '@/components/ui';
import { cx } from '@/lib/cx';
import { ASK_STATUS, CAP_LABEL, CASE_STATUS, OFFER_STATUS, SEVERITY, ago, clock, dist, mins, where } from '@/lib/format';
import { sourceLabel } from '@/lib/sim';
import type { Case, Rules } from '@/lib/types';
import { CaseKind } from '@/components/sim/SimControls';

// the panel grows with the page on phones and tablets; next to the map (1024 px+) it scrolls at the map's height
const side = 'grid gap-3.5 lg:max-h-[640px] lg:overflow-y-auto';
const whereLine = 'mt-1 text-[13px] text-muted';
const chips = 'flex flex-wrap gap-1.5';
const flag = 'mt-2 rounded-[10px] border border-dashed px-2.5 py-2 text-[12.5px]';
const section = 'mt-3.5 border-t border-line pt-3';
const sectionTitle = 'mb-2 flex items-baseline justify-between gap-2 text-[12px] font-bold tracking-[0.06em] text-muted uppercase';
const sectionNote = 'text-right font-medium tracking-normal text-dim normal-case';
const rows = 'grid gap-1.5';
// a row turns green once the ambulance accepts or the bed is held
const row = 'grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2.5 rounded-[10px] border px-2.5 py-2 text-[13px]';
const rowOff = 'border-line bg-bg-2';
const rowOn = 'border-green/50 bg-[linear-gradient(90deg,var(--green-soft),var(--bg-2))]';
// names wrap on phones and tablets, and get cut with … in the narrow desktop panel
const rowName = 'min-w-0 font-semibold wrap-break-word lg:truncate';
const rowSub = 'block text-[11.5px] font-medium text-dim';
const stat = 'rounded-card-sm border border-line bg-bg-2 px-3 py-2.5';
const statNum = 'font-mono text-[22px] font-bold leading-[normal]';
const statLabel = 'mt-0.5 text-[11.5px] text-muted';

export function CasePanel({ c, now, rules }: { c: Case | null; now: number; rules: Rules | null }) {
  if (!c) {
    return (
      <Card title="Selected case" className={side}>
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
    <div className={cx(side, 'min-w-0 lg:pr-0.5')}>
      <Card>
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <div className="font-display text-xl font-bold leading-[normal] wrap-anywhere">{c.id}</div>
            <div className={whereLine}>{where(c.km, c.direction)}</div>
            <div className={whereLine}>
              {sourceLabel(c)} · {ago(c.created_at, now)}
            </div>
            <div className="mt-1.5">
              <CaseKind c={c} small />
            </div>
          </div>
          <div className="grid shrink-0 justify-items-end gap-1.5">
            <Pill tone={sev.tone} dot pulse={c.status !== 'closed'}>
              {sev.label}
            </Pill>
            <Pill tone={st.tone}>{st.label}</Pill>
          </div>
        </div>
        {c.needs.length > 0 && (
          <div className={cx(chips, 'mt-2.5')}>
            {c.needs.map((n) => (
              <Pill key={n} tone="violet">
                needs {CAP_LABEL[n] ?? n}
              </Pill>
            ))}
          </div>
        )}
        {c.flags.map((f) => (
          <div key={f} className={cx(flag, 'border-amber/40 bg-(--amber-soft) text-amber')}>
            {f}
          </div>
        ))}

        <div className={section}>
          <div className={sectionTitle}>
            Ambulance <small className={sectionNote}>fastest first · {rules?.ambulance_accept_s ?? 60} s each</small>
          </div>
          <div className={rows}>
            {c.offers.map((o, i) => {
              const os = OFFER_STATUS[o.status];
              return (
                <div key={i} className={cx(row, o.status === 'accepted' ? rowOn : rowOff)}>
                  <span className={rowName}>
                    {o.ambulance_id}
                    <small className={rowSub}>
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

        <div className={section}>
          <div className={sectionTitle}>
            Hospital beds{' '}
            <small className={sectionNote}>
              {rules?.hospital_batch ?? 3} at a time · {Math.round((rules?.hospital_reply_s ?? 120) / 60)} min
            </small>
          </div>
          {batches.map((b) => (
            <div key={b}>
              <div className="mt-1.5 mb-0.5 font-mono text-[10.5px] font-semibold leading-[normal] text-dim">ROUND {b}</div>
              <div className={rows}>
                {c.asks
                  .filter((a) => a.batch === b)
                  .map((a) => {
                    const as = ASK_STATUS[a.status];
                    return (
                      <div key={`${b}-${a.hospital_id}`} className={cx(row, a.status === 'held' ? rowOn : rowOff)}>
                        <span className={rowName}>
                          {a.name}
                          <small className={rowSub}>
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
            <div className={cx(flag, 'border-red/45 bg-(--red-soft) text-red')}>
              ✕ Skipped nearest: <b>{c.skipped.name}</b> ({mins(c.skipped.eta_s)}) · no {c.skipped.missing.map((m) => CAP_LABEL[m] ?? m).join(', ')}
            </div>
          )}
        </div>

        <div className={section}>
          <div className={sectionTitle}>
            People nearby <small className={sectionNote}>one-way alert · no reply needed</small>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className={stat}>
              <div className={statNum}>{c.alerted}</div>
              <div className={statLabel}>phones alerted within {(rules?.alert_radius_m ?? 2000) / 1000} km</div>
            </div>
            <div className={stat}>
              <div className={cx(statNum, 'text-amber')}>{c.helpers.length}</div>
              <div className={statLabel}>tapped “I&apos;m going” · route shown on map</div>
            </div>
          </div>
        </div>

        {c.notes.length > 0 && (
          <div className={section}>
            <div className={sectionTitle}>Crew notes</div>
            <div className={chips}>
              {c.notes.map((n) => (
                <Pill key={n} tone="cyan">
                  {n}
                </Pill>
              ))}
            </div>
          </div>
        )}

        <div className={section}>
          <div className={sectionTitle}>What happened</div>
          <ol className="grid gap-1.5 text-[12.5px] text-muted">
            {c.timeline
              .slice(-8)
              .reverse()
              .map((e, i) => (
                <li key={i} className="grid grid-cols-[52px_minmax(0,1fr)] gap-2">
                  <time className="font-mono text-dim">{clock(e.t)}</time>
                  <span className="wrap-break-word">{e.text}</span>
                </li>
              ))}
          </ol>
        </div>
      </Card>
    </div>
  );
}
