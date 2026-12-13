import type { CSSProperties } from 'react';
import { config } from '@/lib/config';
import { mmss } from '@/lib/format';
import type { Case, Milestone } from '@/lib/types';
import s from './control.module.css';

const TILES: { key: Milestone; label: string }[] = [
  { key: 'ambulance_accepted', label: 'Ambulance accepted' },
  { key: 'bed_held', label: 'Bed held' },
  { key: 'at_scene', label: 'At the scene' },
  { key: 'at_hospital', label: 'At hospital' },
];

/** Time from the report to each step, against the targets in NEXT_PUBLIC_TARGETS_S. */
export function TargetTiles({ c, now }: { c: Case | null; now: number }) {
  return (
    <div className={s.tiles}>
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
          <div key={t.key} className={s.tile} style={tone ? ({ ['--tone' as string]: tone } as CSSProperties) : undefined}>
            <div className={s.tileLabel}>{t.label}</div>
            <div className={s.tileValue}>{mmss(elapsed)}</div>
            <div className={s.tileMeta}>
              target {mmss(target)} · {meta}
            </div>
            <div className={s.bar}>
              <span style={{ width: `${elapsed == null ? 0 : Math.min(100, (elapsed / target) * 100)}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
