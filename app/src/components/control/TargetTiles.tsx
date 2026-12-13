import type { CSSProperties } from 'react';
import { config } from '@/lib/config';
import { cx } from '@/lib/cx';
import { mmss } from '@/lib/format';
import type { Case, Milestone } from '@/lib/types';

const TILES: { key: Milestone; label: string }[] = [
  { key: 'ambulance_accepted', label: 'Ambulance accepted' },
  { key: 'bed_held', label: 'Bed held' },
  { key: 'at_scene', label: 'At the scene' },
  { key: 'at_hospital', label: 'At hospital' },
];

// the coloured strip on the left edge of each tile
const tile = 'relative overflow-hidden rounded-card border border-line bg-panel px-3.5 pt-3 pb-3.5 before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:transition-[background-color,box-shadow] before:duration-700 md:px-4 md:pt-3.5 md:pb-4';

/** Time from the report to each step, against the targets in NEXT_PUBLIC_TARGETS_S. */
export function TargetTiles({ c, now }: { c: Case | null; now: number }) {
  return (
    // a step's stripe and time turn green or red smoothly when it is reached
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {TILES.map((t, i) => {
        const target = config.targetsS[i] ?? 600;
        const reached = c?.milestones[t.key];
        const live = c && c.status !== 'closed';
        const elapsed = reached != null && c ? reached - c.created_at : live ? now - c.created_at : null;
        const state = reached != null ? (elapsed! <= target ? 'met' : 'late') : elapsed == null ? 'idle' : elapsed > target ? 'over' : 'running';
        const tone = { met: 'var(--green)', late: 'var(--red)', over: 'var(--red)', running: 'var(--amber)', idle: undefined }[state];
        const meta = {
          met: 'within target',
          late: 'over target',
          over: 'running · over target',
          running: 'running',
          idle: 'no live case',
        }[state];
        return (
          <div
            key={t.key}
            className={cx(tile, tone ? 'before:bg-(--tone) before:shadow-[0_0_14px_var(--tone)]' : 'before:bg-line-2')}
            style={tone ? ({ ['--tone' as string]: tone } as CSSProperties) : undefined}
          >
            <div className="text-[12.5px] font-semibold text-muted">{t.label}</div>
            <div className={cx('mt-1.5 font-mono text-2xl font-bold leading-[normal] tabular-nums transition-colors duration-700 md:text-[30px]', tone ? 'text-(--tone)' : 'text-text')}>
              {mmss(elapsed)}
            </div>
            <div className="mt-0.5 text-[12px] text-dim">
              target {mmss(target)} · {meta}
            </div>
            <div className="mt-2.5 h-1 overflow-hidden rounded-[4px] bg-line">
              <span
                className={cx('block h-full transition-[width] duration-500 ease-linear', tone ? 'bg-(--tone)' : 'bg-muted')}
                style={{ width: `${elapsed == null ? 0 : Math.min(100, (elapsed / target) * 100)}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
