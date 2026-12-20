import Link from 'next/link';
import { Navbar } from '@/components/layout/Navbar';
import { DESK_LINKS, PHONE_LINKS, type RoleTone } from '@/components/layout/links';
import { EngineStats } from '@/components/home/EngineStats';
import { RoleIcon } from '@/components/layout/RoleIcon';
import { cx } from '@/lib/cx';

/** Hero buttons: full width on phones, side by side from sm up. */
const CTA =
  'inline-flex min-h-[50px] items-center justify-center rounded-2xl px-[22px] text-center font-bold transition-[translate,box-shadow,border-color,background-color] duration-300 ease-smooth active:translate-y-px';
const CTA_ALT = cx(CTA, 'border border-line-2 bg-panel hover:border-[#3a5183] hover:bg-panel-2');

const GROUP_TITLE = 'mb-3 text-[13px] tracking-[0.08em] text-muted uppercase';

/** Role cards: one column on phones and desktops, two columns on tablets (where the groups are stacked). They arrive one by one. */
const CARDS = 'stagger grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1';
const CARD =
  'grid min-w-0 content-start gap-1 rounded-card border border-line px-[18px] py-4 ' +
  'bg-[linear-gradient(180deg,rgba(22,34,59,0.75),rgba(17,26,46,0.92))] lift';
const CARD_TITLE = 'font-display text-[17px] leading-[normal] font-bold';

/** tone-* class per role colour, written out in full so Tailwind generates every one of them. */
const TONE: Record<RoleTone, string> = {
  brand: 'tone-brand',
  amber: 'tone-amber',
  blue: 'tone-blue',
  cyan: 'tone-cyan',
  green: 'tone-green',
  red: 'tone-red',
  violet: 'tone-violet',
};
const CARD_NOTE = 'text-[13.5px] text-muted';

export default function Home() {
  return (
    <>
      <Navbar />
      <main className="mx-auto grid w-full max-w-[1180px] grid-cols-1 gap-10 px-4 pt-8 pb-16 wrap-break-word sm:px-6 md:pt-14">
        {/* the hero arrives line by line */}
        <section className="stagger grid max-w-[860px] grid-cols-1 gap-[18px]">
          <p className="font-mono text-xs leading-[normal] font-semibold tracking-[0.1em] text-amber uppercase">
            Road Safety Hackathon 2027 · Theme 3 · prototype
          </p>
          <h1 className="text-[32px] leading-[1.04] tracking-[-0.03em] sm:text-5xl lg:text-6xl">
            Book the ambulance <span className="text-amber [text-shadow:0_0_30px_rgba(255,176,32,0.45)]">and</span> the hospital bed, at the
            same moment.
          </h1>
          <p className="max-w-[720px] text-base leading-[1.6] text-muted sm:text-[17px]">
            A crash is reported or detected. The fastest ambulance is asked first and has a short time to accept; at the same moment the nearest hospital
            that can treat the patient is asked to hold a bed, then the next one if it says no or does not answer in time. People nearby get spoken first
            aid, and only those who say they&apos;re going get a route.
          </p>
          <div className="mt-1.5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Link
              href="/demo"
              className={cx(
                CTA,
                'sheen bg-[linear-gradient(180deg,#ffc04d,var(--amber))] text-[#1a1100] shadow-[0_14px_30px_-12px_rgba(255,176,32,0.75)] hover:-translate-y-0.5 hover:shadow-[0_20px_38px_-12px_rgba(255,176,32,0.9)]',
              )}
            >
              Open the live demo →
            </Link>
            <Link href="/control" className={CTA_ALT}>
              Control room
            </Link>
            <Link href="/report" className={CTA_ALT}>
              Report a crash (phone)
            </Link>
          </div>
        </section>

        {/* phones and tablets: the two groups stacked; lg and up: side by side */}
        <section className="grid animate-rise grid-cols-1 gap-7 [animation-delay:200ms] lg:grid-cols-2">
          <div className="min-w-0">
            <h2 className={GROUP_TITLE}>Laptop screens</h2>
            <div className={CARDS}>
              {DESK_LINKS.map((l) => (
                // each laptop screen in its own role colour: top edge and icon
                <Link
                  key={l.href}
                  href={l.href}
                  className={cx(CARD, 'border-t-2 border-t-tone hover:border-t-tone', TONE[l.tone])}
                >
                  <strong className={cx(CARD_TITLE, 'inline-flex items-center gap-2 [&>svg]:shrink-0 [&>svg]:text-tone')}>
                    <RoleIcon kind={l.icon} size={18} /> {l.label}
                  </strong>
                  <small className="font-mono text-[10.5px] leading-[normal] font-semibold tracking-[0.06em] text-tone uppercase">{l.who}</small>
                  <span className={CARD_NOTE}>{l.note}</span>
                </Link>
              ))}
            </div>
          </div>
          <div className="min-w-0">
            <h2 className={GROUP_TITLE}>Phone screens</h2>
            <div className={CARDS}>
              {PHONE_LINKS.map((l) => (
                <Link key={l.href} href={l.href} className={CARD}>
                  <strong className={CARD_TITLE}>
                    {/* muted like the note: the old `.card span` rule outranked its amber `.icon` class */}
                    <span className={CARD_NOTE}>{l.icon}</span> {l.label}
                  </strong>
                  <span className={CARD_NOTE}>{l.note}</span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        <EngineStats />

        <p className="animate-fade-in text-[12.5px] leading-[1.6] text-dim [animation-delay:500ms]">
          Cases marked SIMULATED are made up and played by the simulator; LIVE TEST cases are started and answered by the team; REAL cases come
          from a phone report, ride mode or a camera. Every hospital,
          ambulance and phone is simulated. Map data © OpenStreetMap contributors. Severity uses fixed rules; first-aid cards are
          drafts until a doctor checks them.
        </p>
      </main>
    </>
  );
}
