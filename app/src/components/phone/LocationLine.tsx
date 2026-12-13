'use client';

import type { Geo } from '@/lib/hooks';
import { config } from '@/lib/config';
import { small, spread } from './styles';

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
    <div className={spread}>
      <div className="grid min-w-0 gap-0.5 text-[14px]">
        <span className="muted text-[12px]">{geo.demo ? demoLabel : `GPS · ±${Math.round(geo.accuracy ?? 0)} m`}</span>
        <b className="font-mono text-[15px] leading-[normal] font-bold">
          {geo.pos[0].toFixed(5)}, {geo.pos[1].toFixed(5)}
        </b>
        {real && geo.error && <span className={small}>GPS: {geo.error}. Using the demo location.</span>}
      </div>
      {config.demoMode && (
        <button
          type="button"
          className="min-h-11 shrink-0 text-right text-[12.5px] font-semibold text-cyan underline underline-offset-[3px]"
          onClick={() => setReal(!real)}
        >
          {real ? 'Use demo spot' : 'Use my GPS'}
        </button>
      )}
    </div>
  );
}
