'use client';

import { useMemo, useState } from 'react';
import { Navbar } from '@/components/layout/Navbar';
import { Button, Card, Empty, Notice, Pill, Ring } from '@/components/ui';
import { api } from '@/lib/api';
import { CAP_LABEL } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import { useLive } from '@/lib/live-store';
import type { Hospital } from '@/lib/types';
import { BedRequest } from './BedRequest';
import { Incoming } from './Incoming';
import s from './hospital.module.css';

const ALL_CAPS = Object.keys(CAP_LABEL);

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
      <main className={s.page}>
        <header className={s.head}>
          <div>
            <p className={s.kicker}>Hospital desk {h?.auto ? '· simulated: answers by itself' : '· the team’s desk: you answer live test cases'}</p>
            <h1>{h?.name ?? 'Hospital'}</h1>
          </div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }} className="muted">
            Acting as
            <select className={s.select} value={hid} onChange={(e) => setHid(e.target.value)}>
              {Object.values(live.hospitals).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        </header>

        {live.status === 'offline' && <Notice tone="red">The server is not reachable. Retrying…</Notice>}

        <div className={s.grid}>
          <div className={s.col}>
            <Card title={`Bed requests · ${requests.length}`}>
              {requests.length === 0 ? (
                <Empty icon="⌛">
                  No requests right now. A request appears here with a 2-minute ring when a crash nearby needs what you have.
                </Empty>
              ) : (
                <div style={{ display: 'grid', gap: 12 }}>
                  {h && requests.map(({ c, ask }) => <BedRequest key={`${c.id}-${ask.batch}`} c={c} ask={ask} hospital={h} now={now} />)}
                </div>
              )}
            </Card>
            {incoming.map((c) => (
              <Incoming key={c.id} c={c} amb={c.ambulance_id ? live.ambulances[c.ambulance_id] : undefined} now={now} />
            ))}
          </div>
          <div className={s.col}>{h && <BedsBoard h={h} />}</div>
        </div>
      </main>
    </>
  );
}

function BedsBoard({ h }: { h: Hospital }) {
  const [busy, setBusy] = useState(false);
  async function set(free: number) {
    setBusy(true);
    try {
      await api.setBeds(h.id, Math.max(0, Math.min(h.beds_total, free)), h.beds_total);
    } finally {
      setBusy(false);
    }
  }
  const r = h.record;
  return (
    <>
      <Card title="Beds and team">
        <div className={s.beds}>
          <div>
            <div className={s.bedNum}>
              {h.beds_free}
              <small> / {h.beds_total}</small>
            </div>
            <p className="muted" style={{ fontSize: 13, marginTop: 6 }}>
              trauma beds free{h.held ? ` · ${h.held} held for incoming` : ''}
            </p>
          </div>
          <div className={s.stepper}>
            <Button onClick={() => set(h.beds_free - 1)} disabled={busy || h.beds_free <= 0} aria-label="One bed fewer">
              −
            </Button>
            <Button onClick={() => set(h.beds_free + 1)} disabled={busy || h.beds_free >= h.beds_total} aria-label="One bed more">
              +
            </Button>
          </div>
        </div>
        <div className={s.caps}>
          {ALL_CAPS.map((c) => (
            <Pill key={c} tone={h.caps.includes(c) ? 'green' : 'muted'}>
              {h.caps.includes(c) ? '✓' : '✕'} {CAP_LABEL[c]}
            </Pill>
          ))}
        </div>
      </Card>
      <Card title="Our record" action={<Pill tone="violet">simulated history</Pill>}>
        <div className={s.record}>
          <Ring
            value={h.truth ?? 0}
            total={100}
            size={110}
            stroke={9}
            tone={h.truth == null ? 'muted' : h.truth >= 75 ? 'green' : h.truth >= 50 ? 'amber' : 'red'}
            label={h.truth ?? '–'}
            sub="truth score"
          />
          <div className={s.recordGrid}>
            <div className={s.recordCell}>
              <b>{r.asked}</b>
              <span>asked</span>
            </div>
            <div className={s.recordCell}>
              <b>{r.yes}</b>
              <span>said yes</span>
            </div>
            <div className={s.recordCell}>
              <b>{r.expired}</b>
              <span>no reply in time</span>
            </div>
            <div className={s.recordCell}>
              <b>{r.full_but_free}</b>
              <span>said full with beds free</span>
            </div>
          </div>
        </div>
        <p className={s.small}>
          Weighted formula, not AI: replied in time 50% · honest “full” 30% · reply speed 20%. Average reply{' '}
          {r.avg_reply_s != null ? `${r.avg_reply_s} s` : '–'}.
        </p>
      </Card>
    </>
  );
}
