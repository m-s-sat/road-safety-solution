import type { ReactNode } from 'react';
import { RoleIcon } from '@/components/layout/RoleIcon';
import type { RoleIcon as Kind, RoleTone } from '@/components/layout/links';
import s from './dash.module.css';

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
    <header className={`${s.head} tone-${tone}`}>
      <span className={s.headIcon}>
        <RoleIcon kind={icon} size={26} />
      </span>
      <div className={s.headText}>
        <p className={s.kicker}>{kicker}</p>
        <h1>{title}</h1>
        {lead && <p className={s.lead}>{lead}</p>}
      </div>
      {actions && <div className={s.headActions}>{actions}</div>}
    </header>
  );
}

export function Kpis({ children }: { children: ReactNode }) {
  return <div className={s.kpis}>{children}</div>;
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
  return (
    <div className={`${s.kpi} ${tone ? `tone-${tone}` : ''}`}>
      <span className={s.kpiLabel}>{label}</span>
      <span className={s.kpiValue}>{value}</span>
      {meta && <span className={s.kpiMeta}>{meta}</span>}
    </div>
  );
}
