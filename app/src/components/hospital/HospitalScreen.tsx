'use client';

import { useMemo, useState } from 'react';
import { Navbar } from '@/components/layout/Navbar';
import { Button, Card, Empty, Notice, Pill, Ring } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { CAP_LABEL } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import { useLive } from '@/lib/live-store';
import type { Hospital } from '@/lib/types';
import { BedRequest } from './BedRequest';
import { Incoming } from './Incoming';

const ALL_CAPS = Object.keys(CAP_LABEL);

/** One cell of the "Our record" 2x2 grid, and its number and label. */
const RECORD_CELL = 'min-w-0 rounded-[10px] border border-line bg-bg-2 px-2.5 py-2';
const RECORD_NUM = 'block font-mono text-[18px] leading-[normal] font-bold';
const RECORD_LABEL = 'text-[11.5px] text-muted';

export function HospitalScreen({ initialId }: { initialId: string }) {
  const live = useLive();
  const now = useNow(500) + live.offset;
  const [hid, setHid] = useState(initialId);
  const h = live.hospitals[hid];
  const cases = useMemo(() => Object.values(live.cases).sort((a, b) => b.created_at - a.created_at), [live.cases]);

  const requests = cases.flatMap((c) =>
    c.asks.filter((a) => a.hospital_id === hid && a.status === 'pending').map((ask) => ({ c, ask })),
  );
  const incoming = cases.filter((c) => c.hospital_id === hid && c.status !== 'closed');

  return (
    <>
      <Navbar />
      {/* phones: one column (requests, incoming, beds, record); tablets: beds and record side by side;
          lg and up: requests and incoming on the left, beds and record on the right */}
      <main className="mx-auto grid w-full max-w-[1380px] grid-cols-1 gap-[18px] px-3.5 pt-4 pb-10 wrap-break-word sm:px-6 sm:pt-[22px] sm:pb-12">
        <header className="flex animate-rise flex-wrap items-end justify-between gap-x-4 gap-y-3">
          <div className="min-w-0">
            <p className="mb-1.5 font-mono text-xs leading-[normal] font-semibold tracking-[0.08em] text-green uppercase">
              Hospital desk {h?.auto ? '· simulated: answers by itself' : '· the team’s desk: you answer live test cases (on real ones the simulator steps in after about 20 s)'}
            </p>
            <h1 className="text-[26px] leading-tight sm:text-[32px]">{h?.name ?? 'Hospital'}</h1>
          </div>
          <label className="muted flex w-full min-w-0 items-center gap-2 text-[13px] sm:w-auto">
            Acting as
            <select
              className="min-h-10 max-w-full min-w-0 flex-1 rounded-card-sm border border-line-2 bg-panel px-3 font-semibold text-text sm:flex-none"
              value={hid}
              onChange={(e) => setHid(e.target.value)}
            >
              {Object.values(live.hospitals).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        </header>

        {live.status === 'offline' && <Notice tone="red">The server is not reachable. Retrying…</Notice>}

        <div className="grid grid-cols-1 items-start gap-[18px] lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          {/* each column's cards arrive one by one; a new request or patient rises in when it comes */}
          <div className="stagger grid min-w-0 grid-cols-1 gap-[18px]">
            <Card title={`Bed requests · ${requests.length}`}>
              {requests.length === 0 ? (
                <Empty icon="⌛">
                  No requests right now. A request appears here with a countdown ring when a crash nearby needs what you have and you are the nearest hospital still to ask.
                </Empty>
              ) : (
                <div className="stagger grid grid-cols-1 gap-3">
                  {h && requests.map(({ c, ask }) => <BedRequest key={`${c.id}-${ask.seq}`} c={c} ask={ask} hospital={h} now={now} />)}
                </div>
              )}
            </Card>
            {incoming.map((c) => (
              <Incoming key={c.id} c={c} amb={c.ambulance_id ? live.ambulances[c.ambulance_id] : undefined} now={now} />
            ))}
          </div>
          <div className="stagger grid min-w-0 grid-cols-1 gap-[18px] md:grid-cols-2 lg:grid-cols-1">{h && <BedsBoard h={h} />}</div>
        </div>
      </main>
    </>
  );
}

function BedsBoard({ h }: { h: Hospital }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function set(free: number) {
    setBusy(true);
    setError(null);
    try {
      await api.setBeds(h.id, Math.max(0, Math.min(h.beds_total, free)), h.beds_total);
    } catch (e) {
      setError(errorText(e, 'Could not change the bed count'));
    } finally {
      setBusy(false);
    }
  }
  const r = h.record;
  return (
    <>
      <Card title="Beds and team">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="font-mono text-[46px] leading-none font-bold">
              {h.beds_free}
              <small className="text-[18px] text-dim"> / {h.beds_total}</small>
            </div>
            <p className="muted mt-1.5 text-[13px]">trauma beds free{h.held ? ` · ${h.held} held for incoming` : ''}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button onClick={() => set(h.beds_free - 1)} disabled={busy || h.beds_free <= 0} aria-label="One bed fewer">
              −
            </Button>
            <Button onClick={() => set(h.beds_free + 1)} disabled={busy || h.beds_free >= h.beds_total} aria-label="One bed more">
              +
            </Button>
          </div>
        </div>
        {error && (
          <div className="mt-3">
            <Notice tone="red">{error}</Notice>
          </div>
        )}
        <div className="mt-3.5 flex flex-wrap gap-1.5">
          {ALL_CAPS.map((c) => (
            <Pill key={c} tone={h.caps.includes(c) ? 'green' : 'muted'}>
              {h.caps.includes(c) ? '✓' : '✕'} {CAP_LABEL[c]}
            </Pill>
          ))}
        </div>
      </Card>
      <Card title="Our record" action={<Pill tone="violet">simulated history</Pill>}>
        {/* ring beside the numbers when there is room; on narrow cards the ring sits centred above them */}
        <div className="flex flex-wrap items-center justify-center gap-[18px]">
          <Ring
            value={h.truth ?? 0}
            total={100}
            size={110}
            stroke={9}
            tone={h.truth == null ? 'muted' : h.truth >= 75 ? 'green' : h.truth >= 50 ? 'amber' : 'red'}
            label={h.truth ?? '–'}
            sub="truth score"
          />
          <div className="grid min-w-0 flex-[1_1_220px] grid-cols-2 gap-2">
            <div className={RECORD_CELL}>
              <b className={RECORD_NUM}>{r.asked}</b>
              <span className={RECORD_LABEL}>asked</span>
            </div>
            <div className={RECORD_CELL}>
              <b className={RECORD_NUM}>{r.yes}</b>
              <span className={RECORD_LABEL}>said yes</span>
            </div>
            <div className={RECORD_CELL}>
              <b className={RECORD_NUM}>{r.expired}</b>
              <span className={RECORD_LABEL}>no reply in time</span>
            </div>
            <div className={RECORD_CELL}>
              <b className={RECORD_NUM}>{r.full_but_free}</b>
              <span className={RECORD_LABEL}>said full with beds free</span>
            </div>
          </div>
        </div>
        <p className="mt-2.5 text-xs leading-normal text-dim">
          Weighted formula, not AI: replied in time 50% · honest “full” 30% · reply speed 20%. Average reply{' '}
          {r.avg_reply_s != null ? `${r.avg_reply_s} s` : '–'}.
        </p>
      </Card>
    </>
  );
}
