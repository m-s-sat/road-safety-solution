'use client';

import Link from 'next/link';
import { toneClass } from '@/components/dash/styles';
import { RoleIcon } from '@/components/layout/RoleIcon';
import { cx } from '@/lib/cx';
import { mmss } from '@/lib/format';
import { useLive } from '@/lib/live-store';
import { useSessionId, withSession } from '@/lib/session';
import { STORY, storyTimes } from '@/lib/sim';
import type { Case } from '@/lib/types';

/*
 * The story strip. Phones: one row that scrolls sideways, snapping step by step.
 * sm: four steps a row. xl: all eight in one row.
 */
const story =
  '-mx-3.5 flex snap-x snap-mandatory scroll-px-3.5 gap-2 overflow-x-auto px-3.5 pb-1 sm:mx-0 sm:grid sm:grid-cols-4 sm:overflow-visible sm:px-0 sm:pb-0 xl:grid-cols-8';
const step =
  'relative grid w-[42%] min-w-[136px] shrink-0 snap-start content-start gap-[5px] rounded-[14px] border bg-panel px-[11px] pt-[11px] pb-2.5 transition-[opacity,border-color,background-color] duration-300 sm:w-auto sm:min-w-0';
const stepWait = 'border-line opacity-55';
const stepDone = 'border-tone/45 bg-[linear-gradient(180deg,var(--tone-soft),transparent_80%)]';
// the step happening now breathes: animate-breathe swells this ring into a glow and back.
// A plain box-shadow (not a shadow-* utility) so it has the same two layers as the keyframe.
const stepNow = 'animate-breathe border-tone [box-shadow:0_0_0_1px_var(--tone),0_0_4px_-6px_var(--tone)]';
// a done step gets a tick in its top right corner
const tick = "after:absolute after:top-[9px] after:right-2.5 after:text-xs after:font-extrabold after:text-tone after:content-['✓']";

/* the live test guide: a step's look, and its round mark, by state */
const gStep = {
  done: 'border-line opacity-80',
  you: 'border-green/60 shadow-[0_0_18px_-8px_var(--green)]',
  sim: 'border-line',
  wait: 'border-line',
} as const;
const gMark = {
  done: 'bg-green text-[#062015]',
  you: 'animate-[blink_1.4s_ease-in-out_infinite] border-[1.5px] border-green bg-(--green-soft) text-green',
  sim: 'bg-(--violet-soft) text-violet',
  wait: 'bg-line text-muted',
} as const;

const ROLE = {
  control: { icon: 'control', tone: 'blue' },
  ambulance: { icon: 'ambulance', tone: 'cyan' },
  hospital: { icon: 'hospital', tone: 'green' },
  people: { icon: 'people', tone: 'amber' },
} as const;

/** One case as a story, left to right: each step lights up the moment it happens. */
export function StoryStrip({ c, now }: { c: Case; now: number }) {
  const t = storyTimes(c);
  const closed = c.status === 'closed';
  const current = closed ? -1 : STORY.findIndex((st) => t[st.key] == null);
  return (
    <ol className={story} aria-label={`Story of ${c.id}`}>
      {STORY.map((st, i) => {
        const at = t[st.key];
        const done = at != null;
        const role = ROLE[st.role];
        const took = done ? at - c.created_at : now - c.created_at;
        const target = 'target' in st ? st.target : undefined;
        const late = target != null && took > target;
        return (
          <li key={st.key} className={cx(step, toneClass[role.tone], done ? stepDone : i === current ? stepNow : stepWait)}>
            <span className={cx('grid size-7 place-items-center rounded-[9px] bg-(--tone-soft) text-tone', done && tick)}>
              <RoleIcon kind={role.icon} size={16} />
            </span>
            <span className="text-[12.5px] leading-tight font-semibold">{st.label}</span>
            <span className={cx('mono text-xs', target != null && late ? 'text-red' : target != null && done ? 'text-green' : 'text-muted')}>
              {done ? `+${mmss(took)}` : i === current ? `${mmss(took)}…` : '—'}
              {target != null && <small className="text-dim"> / ≤{target / 60} min</small>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

type Step = { label: string; who: string; state: 'done' | 'you' | 'sim' | 'wait'; detail: string; href?: string; cta?: string };

/**
 * For a live test case: what each tester does, where, and whether it happened. The roles the
 * team does not play are answered by the simulator, and the guide says so.
 */
export function LiveTestGuide({ c, now }: { c: Case; now: number }) {
  const live = useLive();
  const sid = useSessionId(); // links open this same demo world, on this computer or a phone
  const myAmb = live.manual.ambulance;
  const myHosp = live.manual.hospital;
  const hospName = live.hospitals[myHosp]?.name ?? myHosp;
  const myOffer = c.offers.find((o) => o.ambulance_id === myAmb);
  const myAsk = [...c.asks].reverse().find((a) => a.hospital_id === myHosp);
  const realHelpers = c.helpers.filter((h) => !h.sim);

  const steps: Step[] = [];
  // 1. the ambulance
  if (c.ambulance_id === myAmb) {
    steps.push({ label: `Accept the job on ${myAmb}'s phone`, who: 'Ambulance driver', state: 'done', detail: `Accepted · ${myAmb} is on its way` });
  } else if (myOffer?.status === 'pending') {
    steps.push({
      label: `Accept the job on ${myAmb}'s phone`,
      who: 'Ambulance driver',
      state: 'you',
      detail: `Offer waiting · ${mmss(myOffer.deadline - now)} left, then it goes to the next ambulance`,
      href: `/driver?id=${myAmb}`,
      cta: 'Open driver phone',
    });
  } else if (c.ambulance_id) {
    steps.push({ label: 'Ambulance accepted', who: 'Ambulance driver', state: 'sim', detail: `${c.ambulance_id} took it (simulated driver)${myOffer ? ` · ${myAmb}: ${myOffer.status}` : ''}` });
  } else {
    steps.push({ label: `Accept the job on ${myAmb}'s phone`, who: 'Ambulance driver', state: 'wait', detail: 'Finding the fastest free ambulance…', href: `/driver?id=${myAmb}`, cta: 'Open driver phone' });
  }
  // 2. the bed
  if (myAsk?.status === 'held') {
    steps.push({ label: `Hold a bed at ${hospName}`, who: 'Hospital desk', state: 'done', detail: 'Bed held · the crew is told where to go' });
  } else if (myAsk?.status === 'pending') {
    steps.push({
      label: `Answer the bed request at ${hospName}`,
      who: 'Hospital desk',
      state: 'you',
      detail: `Asked · ${mmss(myAsk.deadline - now)} left to answer`,
      href: `/hospital?id=${myHosp}`,
      cta: 'Open hospital desk',
    });
  } else if (c.hospital_id) {
    steps.push({ label: 'Bed held', who: 'Hospital desk', state: 'sim', detail: `${live.hospitals[c.hospital_id]?.name ?? c.hospital_id} held a bed (simulated desk)` });
  } else {
    steps.push({ label: `Answer the bed request at ${hospName}`, who: 'Hospital desk', state: 'wait', detail: 'Asking the nearest hospitals that can treat this patient, one at a time…', href: `/hospital?id=${myHosp}`, cta: 'Open hospital desk' });
  }
  // 3. a person nearby
  steps.push(
    realHelpers.length
      ? { label: 'Tap “I’m going” on the nearby alert', who: 'Person nearby', state: 'done', detail: `${realHelpers.length} real person going · route shown only to them` }
      : {
          label: 'Tap “I’m going” on the nearby alert',
          who: 'Person nearby',
          state: c.status === 'closed' ? 'sim' : 'you',
          detail: `Optional · ${c.alerted} phones alerted, ${c.helpers.filter((h) => h.sim).length} simulated people going`,
          href: `/alert?case=${c.id}`,
          cta: 'Open the alert',
        },
  );
  // 4. on board
  const mine = c.ambulance_id === myAmb;
  steps.push(
    c.onboard
      ? { label: 'Patient on board', who: 'Ambulance crew', state: 'done', detail: 'The hospital sees the crew notes' }
      : {
          label: 'Press “Patient on board”',
          who: 'Ambulance crew',
          state: mine ? 'you' : c.ambulance_id ? 'sim' : 'wait',
          detail: mine ? (c.status === 'on_scene' ? 'At the scene: add notes, then press it' : 'After the ambulance reaches the scene') : 'The simulated crew does this',
          href: mine ? `/driver?id=${myAmb}` : undefined,
          cta: mine ? 'Open driver phone' : undefined,
        },
  );
  // 5. hand-over
  steps.push(
    c.status === 'closed'
      ? { label: 'Handed over at the hospital', who: 'Hospital', state: 'done', detail: 'Case closed · times saved to the case log' }
      : { label: 'Drive to the held bed', who: 'Ambulance', state: 'wait', detail: 'The simulator drives the ambulance (or share live GPS on the driver phone)' },
  );

  return (
    // a container: the button moves under the text when the card is narrow (phones, tablets)
    <ol className="@container grid gap-2">
      {steps.map((st, i) => (
        <li
          key={i}
          className={cx(
            'grid grid-cols-[30px_minmax(0,1fr)] items-center gap-2.5 rounded-xl border bg-panel-2 px-3 py-2.5 @xs:grid-cols-[30px_minmax(0,1fr)_auto]',
            gStep[st.state],
          )}
        >
          <span className={cx('grid size-7 place-items-center rounded-full font-mono text-[13px] leading-[normal] font-bold', gMark[st.state])} aria-hidden>
            {st.state === 'done' ? '✓' : st.state === 'you' ? i + 1 : st.state === 'sim' ? '◆' : '…'}
          </span>
          <div className="grid min-w-0 gap-0.5">
            <span className="font-mono text-[10.5px] leading-[normal] font-semibold tracking-[0.06em] text-dim uppercase">{st.who}</span>
            <strong className="text-[13.5px]">{st.label}</strong>
            <span className="text-xs text-muted">{st.detail}</span>
          </div>
          {st.href && st.state !== 'done' && (
            <Link
              href={withSession(st.href, sid)}
              target="_blank"
              className="col-start-2 inline-flex min-h-10 items-center justify-self-start rounded-[9px] bg-green px-2.5 py-[7px] text-xs font-bold whitespace-nowrap text-[#062015] hover:brightness-110 lg:min-h-0 @xs:col-start-auto"
            >
              {st.cta} ↗
            </Link>
          )}
        </li>
      ))}
    </ol>
  );
}
