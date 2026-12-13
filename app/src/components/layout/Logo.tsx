import Link from 'next/link';
import s from './layout.module.css';

export function Logo({ compact }: { compact?: boolean }) {
  return (
    <Link href="/" className={s.logo} aria-label="GoldenHour home">
      <span className={s.logoMark}>
        <svg width="22" height="22" viewBox="0 0 64 64" aria-hidden>
          <path d="M6 34h12l6-14 10 26 7-16h17" fill="none" stroke="#FFB020" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      {!compact && (
        <span>
          Golden<span className={s.logoAccent}>Hour</span>
        </span>
      )}
    </Link>
  );
}
