'use client';

import type { Geo } from '@/lib/hooks';
import { config } from '@/lib/config';
import s from './phone.module.css';

/** Where the phone thinks it is, and a switch between the demo spot and real GPS. */
export function LocationLine({
  geo,
  real,
  setReal,
  demoLabel = 'Demo location (NH16, km 342)',
}: {
  geo: Geo;
  real: boolean;
  setReal: (v: boolean) => void;
  demoLabel?: string;
}) {
  return (
    <div className={s.spread}>
      <div className={s.loc}>
        <span className="muted" style={{ fontSize: 12 }}>
          {geo.demo ? demoLabel : `GPS · ±${Math.round(geo.accuracy ?? 0)} m`}
        </span>
        <b>
          {geo.pos[0].toFixed(5)}, {geo.pos[1].toFixed(5)}
        </b>
        {real && geo.error && <span className={s.small}>GPS: {geo.error}. Using the demo location.</span>}
      </div>
      {config.demoMode && (
        <button type="button" className={s.linkBtn} onClick={() => setReal(!real)}>
          {real ? 'Use demo spot' : 'Use my GPS'}
        </button>
      )}
    </div>
  );
}
