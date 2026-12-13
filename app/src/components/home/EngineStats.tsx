'use client';

import { useEffect, useState } from 'react';
import { Card, Pill } from '@/components/ui';
import { api } from '@/lib/api';
import type { Health } from '@/lib/types';

/** Live numbers from the engine: threads, timers, route cache. */
export function EngineStats() {
  const [h, setH] = useState<Health | null>(null);
  const [down, setDown] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () =>
      api
        .health()
        .then((r) => alive && (setH(r), setDown(false)))
        .catch(() => alive && setDown(true));
    load();
    const id = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const items = h
    ? [
        ['Worker threads', `${h.threads.shards} shards + ${h.threads.io} I/O`],
        ['Timers waiting', String(h.timers_pending)],
        ['Road graph', `${h.road.nodes} nodes · ${h.road.edges} edges`],
        ['Route cache', `${h.route_cache.hits} hits · ${h.route_cache.misses} misses`],
        ['Cases', String(h.cases)],
        ['SMS gateway', h.sms_gateway],
      ]
    : [];

  return (
    <Card title="Engine" action={down ? <Pill tone="red">offline</Pill> : h ? <Pill tone="green" dot>running</Pill> : <Pill>…</Pill>}>
      {down ? (
        <p className="muted" style={{ fontSize: 14 }}>
          Start the server: <code className="mono">cd server &amp;&amp; uvicorn goldenhour.api.app:app --reload</code>
        </p>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
          {items.map(([k, v]) => (
            <div key={k} style={{ padding: '10px 12px', borderRadius: 12, background: 'var(--bg-2)', border: '1px solid var(--line)' }}>
              <div className="muted" style={{ fontSize: 11.5 }}>
                {k}
              </div>
              <div className="mono" style={{ fontWeight: 700, marginTop: 3 }}>
                {v}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
