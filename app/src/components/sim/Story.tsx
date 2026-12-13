'use client';

import Link from 'next/link';
import { RoleIcon } from '@/components/layout/RoleIcon';
import { mmss } from '@/lib/format';
import { useLive } from '@/lib/live-store';
import { STORY, storyTimes } from '@/lib/sim';
import type { Case } from '@/lib/types';
import s from './sim.module.css';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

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
    <ol className={s.story} aria-label={`Story of ${c.id}`}>
      {STORY.map((st, i) => {
        const at = t[st.key];
        const done = at != null;
        const role = ROLE[st.role];
        const took = done ? at - c.created_at : now - c.created_at;
        const target = 'target' in st ? st.target : undefined;
        const late = target != null && took > target;
        return (
          <li key={st.key} className={cx(s.step, `tone-${role.tone}`, done && s.stepDone, i === current && s.stepNow)}>
            <span className={s.stepIcon}>
              <RoleIcon kind={role.icon} size={16} />
            </span>
            <span className={s.stepLabel}>{st.label}</span>
            <span className={cx(s.stepTime, 'mono', target != null && (late ? s.late : done ? s.ok : ''))}>
              {done ? `+${mmss(took)}` : i === current ? `${mmss(took)}…` : '—'}
              {target != null && <small> / ≤{target / 60} min</small>}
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
    steps.push({ label: `Answer the bed request at ${hospName}`, who: 'Hospital desk', state: 'wait', detail: 'Asking the 3 nearest hospitals that can treat this patient…', href: `/hospital?id=${myHosp}`, cta: 'Open hospital desk' });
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
    <ol className={s.guide}>
      {steps.map((st, i) => (
        <li key={i} className={cx(s.gStep, s[`g-${st.state}`])}>
          <span className={s.gMark} aria-hidden>
            {st.state === 'done' ? '✓' : st.state === 'you' ? i + 1 : st.state === 'sim' ? '◆' : '…'}
          </span>
          <div className={s.gBody}>
            <span className={s.gWho}>{st.who}</span>
            <strong>{st.label}</strong>
            <span className={s.gDetail}>{st.detail}</span>
          </div>
          {st.href && st.state !== 'done' && (
            <Link href={st.href} target="_blank" className={s.gCta}>
              {st.cta} ↗
            </Link>
          )}
        </li>
      ))}
    </ol>
  );
}
