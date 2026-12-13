import type { ReactNode } from 'react';
import { RoleIcon } from '@/components/layout/RoleIcon';
import type { RoleIcon as Kind, RoleTone } from '@/components/layout/links';
import { cx } from '@/lib/cx';
import { toneClass } from './styles';

/** Page title in the screen's own colour and icon, with who uses it. */
export function PageHead({
  tone,
  icon,
  kicker,
  title,
  lead,
  actions,
}: {
  tone: RoleTone;
  icon: Kind;
  kicker: ReactNode;
  title: string;
  lead?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className={cx('flex flex-wrap items-start gap-x-4 gap-y-3 md:items-center', toneClass[tone])}>
      <span className="grid size-12 shrink-0 place-items-center rounded-[14px] border border-tone/45 bg-(--tone-soft) text-tone shadow-[0_0_30px_-10px_var(--tone)] sm:size-[54px] sm:rounded-2xl">
        <RoleIcon kind={icon} size={26} />
      </span>
      <div className="grid min-w-0 flex-1 basis-[220px] gap-1">
        <p className="font-mono text-xs leading-[normal] font-semibold tracking-[0.08em] text-tone uppercase">{kicker}</p>
        <h1 className="text-[clamp(26px,3vw,34px)] leading-[1.15]">{title}</h1>
        {lead && <p className="max-w-[900px] text-sm leading-normal text-muted">{lead}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
    </header>
  );
}

/** KPI tiles: two across on phones, three on tablets, all in one row from lg up. */
export function Kpis({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none max-md:[&>:last-child:nth-child(odd)]:col-span-2">
      {children}
    </div>
  );
}

export function Kpi({
  label,
  value,
  meta,
  tone,
}: {
  label: string;
  value: ReactNode;
  meta?: ReactNode;
  tone?: 'amber' | 'cyan' | 'green' | 'red' | 'violet' | 'blue' | 'muted';
}) {
  // a coloured tile takes its tone's colour; 'muted' (or none) is a plain grey tile
  const toned = tone && tone !== 'muted' ? tone : null;
  return (
    <div
      className={cx(
        'relative grid min-w-0 gap-1 overflow-hidden rounded-2xl border border-line bg-panel px-[15px] pt-[13px] pb-3.5',
        'before:absolute before:inset-y-0 before:left-0 before:w-[3px]',
        toned ? cx(toneClass[toned], 'before:bg-tone before:shadow-[0_0_14px_var(--tone)]') : 'before:bg-line-2',
      )}
    >
      <span className="text-xs font-semibold text-muted">{label}</span>
      <span className={cx('font-mono text-[28px] leading-[normal] font-bold tabular-nums wrap-anywhere', toned ? 'text-tone' : 'text-text')}>{value}</span>
      {meta && <span className="text-[11.5px] text-dim">{meta}</span>}
    </div>
  );
}
