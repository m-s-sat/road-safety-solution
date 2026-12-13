'use client';

import { useEffect, useState } from 'react';
import { Button, Pill } from '@/components/ui';
import { api } from '@/lib/api';
import type { Lang } from '@/lib/config';
import { speak, stopSpeaking, useCanSpeak } from '@/lib/speech';
import type { FirstAidCard as Card, Severity } from '@/lib/types';
import s from './phone.module.css';

/**
 * First-aid steps for the severity, one at a time, read aloud. The text comes only from the
 * cards on the server (checked by a doctor before real use); nothing here is generated.
 */
export function FirstAidCard({ severity, lang }: { severity: Severity; lang: Lang }) {
  const [card, setCard] = useState<Card | null>(null);
  const [i, setI] = useState(0);
  const [voice, setVoice] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const speakable = useCanSpeak();

  useEffect(() => {
    let stale = false;
    setError(null);
    api
      .firstAid(severity, lang)
      .then((c) => {
        if (stale) return;
        setCard(c);
        setI(0);
      })
      .catch(() => !stale && setError('First-aid steps could not load and none are saved on this phone yet.'));
    return () => {
      stale = true;
    };
  }, [severity, lang]);

  const step = card?.steps[i];
  const speakLang = card?.fallback ? 'en' : lang;
  useEffect(() => {
    if (step && voice) speak(step, speakLang);
  }, [step, voice, speakLang]);
  useEffect(() => stopSpeaking, []);

  if (error) return <div className={s.aid}>{error}</div>;
  if (!card || !step) return <div className={s.aid}>Loading first-aid steps…</div>;

  return (
    <section className={s.aid} aria-live="polite">
      <div className={s.aidHead}>
        <strong style={{ fontFamily: 'var(--font-display)' }}>{card.title}</strong>
        {speakable && (
          <Button size="sm" onClick={() => (voice ? (stopSpeaking(), setVoice(false)) : setVoice(true))}>
            {voice ? '🔊 Reading aloud' : '🔈 Read aloud'}
          </Button>
        )}
      </div>
      <div className={s.dots} aria-hidden>
        {card.steps.map((_, k) => (
          <i key={k} className={k <= i ? s.on : ''} />
        ))}
      </div>
      <div>
        <div className={s.stepNum}>
          STEP {i + 1} OF {card.steps.length}
        </div>
        <p className={s.step}>{step}</p>
      </div>
      <div className={s.aidNav}>
        <Button onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0}>
          ← Back
        </Button>
        <Button onClick={() => speak(step, speakLang)} disabled={!speakable}>
          ↻ Repeat
        </Button>
        <Button variant="danger" onClick={() => setI(Math.min(card.steps.length - 1, i + 1))} disabled={i === card.steps.length - 1}>
          Next →
        </Button>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {card.draft && <Pill tone="amber">DRAFT · not yet checked by a doctor</Pill>}
        {card.fallback && <Pill tone="muted">Shown in English: no {lang} card yet</Pill>}
        {card.source && <span className={s.small}>Source: {card.source}</span>}
      </div>
    </section>
  );
}
