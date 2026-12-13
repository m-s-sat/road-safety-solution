'use client';

import { useEffect, useState } from 'react';
import { Button, Pill } from '@/components/ui';
import { api } from '@/lib/api';
import type { Lang } from '@/lib/config';
import { cx } from '@/lib/cx';
import { speak, stopSpeaking, useCanSpeak } from '@/lib/speech';
import type { FirstAidCard as Card, Severity } from '@/lib/types';
import { small, tap, wrapText } from './styles';

/** The step card: red-tinted panel. */
const aid =
  'grid gap-3.5 rounded-card border border-red/45 bg-[linear-gradient(160deg,rgba(255,90,106,0.12),var(--panel)_55%)] p-4';
/** Back / Repeat / Next share three narrow columns on a small phone: tighter sides, wrap if needed. */
const navBtn = cx(tap, wrapText, 'px-2!');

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

  if (error) return <div className={aid}>{error}</div>;
  if (!card || !step) return <div className={aid}>Loading first-aid steps…</div>;

  return (
    <section className={aid} aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="font-display">{card.title}</strong>
        {speakable && (
          <Button size="sm" className={tap} onClick={() => (voice ? (stopSpeaking(), setVoice(false)) : setVoice(true))}>
            {voice ? '🔊 Reading aloud' : '🔈 Read aloud'}
          </Button>
        )}
      </div>
      <div className="flex gap-1.5" aria-hidden>
        {card.steps.map((_, k) => (
          <i key={k} className={cx('h-1 w-[22px] rounded-[3px]', k <= i ? 'bg-red' : 'bg-line-2')} />
        ))}
      </div>
      <div>
        <div className="font-mono text-[12px] leading-[normal] font-bold text-muted">
          STEP {i + 1} OF {card.steps.length}
        </div>
        <p className="min-h-[3.9em] font-display text-[22px] leading-[1.3] font-semibold wrap-break-word">{step}</p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Button className={navBtn} onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0}>
          ← Back
        </Button>
        <Button className={navBtn} onClick={() => speak(step, speakLang)} disabled={!speakable}>
          ↻ Repeat
        </Button>
        <Button
          variant="danger"
          className={navBtn}
          onClick={() => setI(Math.min(card.steps.length - 1, i + 1))}
          disabled={i === card.steps.length - 1}
        >
          Next →
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {card.draft && <Pill tone="amber">DRAFT · not yet checked by a doctor</Pill>}
        {card.fallback && <Pill tone="muted">Shown in English: no {lang} card yet</Pill>}
        {card.source && <span className={small}>Source: {card.source}</span>}
      </div>
    </section>
  );
}
