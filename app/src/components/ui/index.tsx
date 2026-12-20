'use client';

import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { Tone } from '@/lib/format';
import { cx } from '@/lib/cx';

type Variant = 'primary' | 'cyan' | 'green' | 'danger' | 'ghost' | 'outlineRed';

const BTN =
  'inline-flex items-center justify-center gap-2 min-h-10 px-4 rounded-xl border border-transparent text-sm font-bold whitespace-nowrap transition-[translate,scale,background-color,box-shadow,opacity,filter] duration-200 ease-smooth active:enabled:translate-y-px active:enabled:scale-[0.98] active:enabled:duration-75 disabled:cursor-not-allowed disabled:opacity-45';
const BTN_SIZE = {
  sm: 'min-h-8 rounded-[10px] px-[11px] text-[12.5px] pointer-coarse:min-h-10',
  md: '',
  lg: 'min-h-14 rounded-2xl px-[22px] text-[17px]',
} as const;
const BTN_VARIANT: Record<Variant, string> = {
  // solid buttons: a light sweep and a little lift on hover, the glow growing underneath
  primary:
    'sheen bg-[linear-gradient(180deg,#ffc04d,var(--amber))] text-[#1a1100] shadow-[0_10px_24px_-10px_rgba(255,176,32,0.7)] hover:enabled:-translate-y-px hover:enabled:shadow-[0_14px_30px_-10px_rgba(255,176,32,0.85)]',
  cyan: 'sheen bg-[linear-gradient(180deg,#5ee3f6,var(--cyan))] text-[#03161c] shadow-[0_10px_24px_-10px_rgba(45,212,239,0.7)] hover:enabled:-translate-y-px hover:enabled:shadow-[0_14px_30px_-10px_rgba(45,212,239,0.85)]',
  green:
    'sheen bg-[linear-gradient(180deg,#5fe3b4,var(--green))] text-[#032016] shadow-[0_10px_24px_-10px_rgba(52,211,153,0.7)] hover:enabled:-translate-y-px hover:enabled:shadow-[0_14px_30px_-10px_rgba(52,211,153,0.85)]',
  danger:
    'sheen bg-[linear-gradient(180deg,#ff7986,var(--red))] text-[#250006] shadow-[0_10px_24px_-10px_rgba(255,90,106,0.7)] hover:enabled:-translate-y-px hover:enabled:shadow-[0_14px_30px_-10px_rgba(255,90,106,0.85)]',
  ghost: 'border-line-2 bg-panel-2 text-text hover:enabled:border-[#3a5183] hover:enabled:bg-[#1b2947]',
  outlineRed: 'border-red/55 bg-transparent text-red hover:enabled:border-red hover:enabled:bg-red/10',
};

/** Coloured text, soft background and a faint border of one tone (pills, notices, status tags). */
export const TONE: Record<Tone, string> = {
  red: 'text-red bg-red/14 border-red/30',
  amber: 'text-amber bg-amber/14 border-amber/30',
  cyan: 'text-cyan bg-cyan/13 border-cyan/30',
  green: 'text-green bg-green/14 border-green/30',
  violet: 'text-violet bg-violet/14 border-violet/30',
  muted: 'text-muted bg-muted/10 border-line',
};

/** The panel look: gradient, line border, big radius, shadow. Also for links or blocks styled as cards. */
export const CARD =
  'min-w-0 rounded-card border border-line bg-[linear-gradient(180deg,rgba(22,34,59,0.75),rgba(17,26,46,0.92))] p-3.5 shadow-card xs:p-4';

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
      // a full-width button may wrap its text on a narrow phone instead of overflowing
      className={cx(BTN, BTN_VARIANT[variant], BTN_SIZE[size], block && 'w-full whitespace-normal text-center', className)}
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
    <section className={cx(CARD, className)}>
      {(title || action) && (
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
          {title && <h2 className="text-[13px] font-bold tracking-[0.06em] text-muted uppercase">{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function Pill({ tone = 'muted', dot, pulse, children }: { tone?: Tone; dot?: boolean; pulse?: boolean; children: ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full border px-[9px] py-[3px] text-[11.5px] font-bold whitespace-nowrap transition-colors duration-300',
        TONE[tone],
      )}
    >
      {dot && <span className={cx('size-[7px] rounded-full bg-current', pulse && 'animate-pulse-soft')} />}
      {children}
    </span>
  );
}

export function Chip({ on, onClick, children }: { on?: boolean; onClick?: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={cx(
        'inline-flex min-h-9 items-center gap-1.5 rounded-full border border-line-2 bg-panel px-3 text-[13px] font-semibold text-text transition-[color,background-color,border-color,scale] duration-200 hover:border-muted active:scale-[0.97] pointer-coarse:min-h-10',
        on && 'border-amber bg-amber/14 text-amber hover:border-amber',
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** `compact`: smaller, for a phone header. */
export function SimBadge({ label = 'SIMULATED DATA', compact }: { label?: string; compact?: boolean }) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-dashed border-violet/60 bg-violet/14 px-2.5 py-1 font-mono text-[10.5px] font-bold tracking-[0.08em] whitespace-nowrap text-violet',
        compact && 'gap-1 rounded-md px-1.5 py-px text-[9.5px] tracking-[0.06em]',
      )}
      title="Everything on this screen is made up for the demo"
    >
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
    <div className="relative grid flex-none place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden className="absolute inset-0 -rotate-90">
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
      <div className="relative text-center leading-none">
        <div className="font-mono font-bold" style={{ fontSize: size * 0.24 }}>
          {label}
        </div>
        {sub && <div className="mt-1 text-[11px] text-muted">{sub}</div>}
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
    // scrolls sideways on a narrow phone rather than pushing the page wider
    <div
      className="inline-flex max-w-full gap-1 overflow-x-auto rounded-[14px] border border-line bg-bg-2 p-1"
      role="radiogroup"
      aria-label={label}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={cx(
            'shrink-0 rounded-[10px] px-3 py-[7px] text-[13px] font-semibold whitespace-nowrap text-muted transition-[color,background-color,box-shadow] duration-200 hover:text-text pointer-coarse:min-h-9',
            o.value === value && 'bg-panel-2 text-text shadow-[inset_0_0_0_1px_var(--line-2)]',
          )}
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
    // on touch screens the whole row is a 40px target
    <label className="relative inline-flex cursor-pointer items-center gap-2 py-1 text-[13px] font-semibold text-muted select-none pointer-coarse:min-h-10">
      <input
        type="checkbox"
        className="peer pointer-events-none absolute opacity-0"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span
        aria-hidden
        className="relative h-[18px] w-8 shrink-0 rounded-full bg-line transition-colors duration-300 after:absolute after:top-0.5 after:left-0.5 after:size-3.5 after:rounded-full after:bg-muted after:transition-[translate,background-color,scale] after:duration-300 after:ease-spring active:after:scale-x-110 peer-checked:bg-cyan/13 peer-checked:after:translate-x-3.5 peer-checked:after:bg-cyan peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-cyan"
      />
      {children}
    </label>
  );
}

export function Empty({ icon = '◌', children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid animate-fade-in place-items-center gap-2 rounded-card-sm border border-dashed border-line-2 px-3 py-7 text-center text-sm text-muted">
      <span className="text-[22px]" aria-hidden>
        {icon}
      </span>
      {children}
    </div>
  );
}

export function Notice({ tone = 'muted', children }: { tone?: Tone; children: ReactNode }) {
  // one wrapper, so mixed text and <b> stay one paragraph instead of becoming flex columns
  return (
    <div className={cx('flex animate-fade-in items-start gap-2.5 rounded-xl px-3 py-2.5 text-[13px] leading-[1.45]', TONE[tone])}>
      <div>{children}</div>
    </div>
  );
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
    <div
      className="fixed inset-0 z-[2000] grid animate-fade-in place-items-center bg-[rgba(5,8,16,0.7)] p-4 backdrop-blur-[6px] sm:p-5"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal
        className={cx(CARD, 'grid max-h-[calc(100dvh-32px)] w-[min(420px,100%)] animate-pop gap-3.5 overflow-y-auto')}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}
