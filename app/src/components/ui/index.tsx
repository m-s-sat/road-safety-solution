'use client';

import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { Tone } from '@/lib/format';
import s from './ui.module.css';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variant = 'primary' | 'cyan' | 'green' | 'danger' | 'ghost' | 'outlineRed';

export function Button({
  variant = 'ghost',
  size = 'md',
  block,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; block?: boolean }) {
  return (
    <button
      type="button"
      className={cx(s.btn, s[variant], size !== 'md' && s[size], block && s.block, className)}
      {...rest}
    />
  );
}

export function Card({
  title,
  action,
  children,
  className,
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cx(s.card, className)}>
      {(title || action) && (
        <header className={s.cardHead}>
          {title && <h2 className={s.cardTitle}>{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function Pill({ tone = 'muted', dot, pulse, children }: { tone?: Tone; dot?: boolean; pulse?: boolean; children: ReactNode }) {
  return (
    <span className={cx(s.pill, s[`t-${tone}`])}>
      {dot && <span className={cx(s.dot, pulse && s.pulse)} />}
      {children}
    </span>
  );
}

export function Chip({ on, onClick, children }: { on?: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} className={cx(s.chip, on && s.chipOn)} onClick={onClick}>
      {children}
    </button>
  );
}

export function SimBadge({ label = 'SIMULATED DATA' }: { label?: string }) {
  return (
    <span className={s.sim} title="Everything on this screen is made up for the demo">
      ◆ {label}
    </span>
  );
}

/** Circular countdown or progress. `value` and `total` are in the same unit. */
export function Ring({
  value,
  total,
  size = 84,
  stroke = 7,
  tone = 'amber',
  label,
  sub,
}: {
  value: number;
  total: number;
  size?: number;
  stroke?: number;
  tone?: Tone;
  label: ReactNode;
  sub?: ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const frac = total > 0 ? Math.min(1, Math.max(0, value / total)) : 0;
  const color = `var(--${tone === 'muted' ? 'dim' : tone})`;
  return (
    <div className={s.ring} style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
          style={{ transition: 'stroke-dashoffset 0.5s linear', filter: `drop-shadow(0 0 6px ${color})` }}
        />
      </svg>
      <div className={s.ringLabel}>
        <div className={s.ringValue} style={{ fontSize: size * 0.24 }}>
          {label}
        </div>
        {sub && <div className={s.ringSub}>{sub}</div>}
      </div>
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className={s.seg} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={cx(s.segBtn, o.value === value && s.segOn)}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className={s.toggle}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className={s.track} aria-hidden />
      {children}
    </label>
  );
}

export function Empty({ icon = '◌', children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <div className={s.empty}>
      <span className={s.emptyIcon} aria-hidden>
        {icon}
      </span>
      {children}
    </div>
  );
}

export function Notice({ tone = 'muted', children }: { tone?: Tone; children: ReactNode }) {
  return <div className={cx(s.notice, s[`t-${tone}`])}>{children}</div>;
}

export function Dialog({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className={s.backdrop} onClick={onClose} role="presentation">
      <div role="dialog" aria-modal className={cx(s.card, s.dialog)} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}
