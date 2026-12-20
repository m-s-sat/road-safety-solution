'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { PhoneShell } from '@/components/layout/PhoneShell';
import { Button, Notice, Pill, Segmented } from '@/components/ui';
import { errorText } from '@/lib/api';
import { config, type Lang } from '@/lib/config';
import { SEVERITY, mmss } from '@/lib/format';
import { useGeolocation, useLocationChoice, useNow } from '@/lib/hooks';
import { t, type Key } from '@/lib/i18n';
import { useLive } from '@/lib/live-store';
import { sendReport, useOutbox } from '@/lib/outbox';
import type { Answers, Case, Direction } from '@/lib/types';
import { cx } from '@/lib/cx';
import { LocationLine } from './LocationLine';
import { box, boxTitle, h1, hero, kicker, pair, small, statusTitle, sub, tap } from './styles';

/** A Yes / No / Don't know answer: same shape, colour shows the choice. */
const ynBtn =
  'min-h-[46px] rounded-card-sm border px-1 text-[14px] leading-tight font-bold transition-[background-color,border-color,color] duration-[120ms]';
const ynOff = 'border-line-2 bg-bg-2';
/** Direction buttons: two columns, text left, wraps on a narrow phone. */
const dirBtn = 'min-h-[52px] rounded-card-sm border px-2.5 py-1.5 text-left text-[13px] font-semibold wrap-break-word';
const dirOff = 'border-line-2 bg-bg-2';
const dirOn = 'border-cyan bg-(--cyan-soft) text-cyan';
/** One of the two figures on the "help is coming" card. */
const cell = 'min-w-0 rounded-card-sm border border-line bg-bg-2 p-2.5 text-left wrap-break-word';
const cellValue = 'block font-mono text-[17px] leading-[normal] font-bold';
const cellLabel = 'text-[11.5px] text-muted';

type Tri = boolean | null | undefined; // undefined = not answered yet, null = don't know

const QUESTIONS: { key: keyof Answers; label: Key }[] = [
  { key: 'awake', label: 'awake' },
  { key: 'breathing', label: 'breathing' },
  { key: 'heavy_bleeding', label: 'bleeding' },
  { key: 'trapped', label: 'trapped' },
];

function YesNo({ label, value, onChange, lang }: { label: string; value: Tri; onChange: (v: boolean | null) => void; lang: Lang }) {
  return (
    <div className="grid gap-2" role="radiogroup" aria-label={label}>
      <span className="text-[15px] font-bold">{label}</span>
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          role="radio"
          aria-checked={value === true}
          className={cx(ynBtn, value === true ? 'border-green bg-(--green-soft) text-green' : ynOff)}
          onClick={() => onChange(true)}
        >
          {t('yes', lang)}
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={value === false}
          className={cx(ynBtn, value === false ? 'border-red bg-(--red-soft) text-red' : ynOff)}
          onClick={() => onChange(false)}
        >
          {t('no', lang)}
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={value === null}
          className={cx(ynBtn, value === null ? 'border-muted bg-[rgba(154,168,196,0.14)]' : ynOff)}
          onClick={() => onChange(null)}
        >
          {t('dontKnow', lang)}
        </button>
      </div>
    </div>
  );
}

export function ReportScreen() {
  const [lang, setLang] = useState<Lang>(config.defaultLang);
  const [real, setReal] = useLocationChoice();
  const geo = useGeolocation(false, real);
  const [dir, setDir] = useState<Direction | null>(null);
  const [ans, setAns] = useState<Record<keyof Answers, Tri>>({ awake: undefined, breathing: undefined, heavy_bleeding: undefined, trapped: undefined });
  // the case this phone reported: shown from the server's answer at once, then kept current by the live feed
  const [sent, setSent] = useState<Case | null>(null);
  const caseId = sent?.id ?? null;
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useLive();
  const now = useNow(1000) + live.offset;
  // saved reports are retried by the phone frame (PhoneShell); this shows what happened
  const outbox = useOutbox();
  const queued = outbox.queued;
  // real GPS chosen but no fix yet: the position would still be the demo spot
  const waitingGps = real && geo.demo && !geo.error;

  // a report saved earlier went through: show its case
  const seenSent = useRef(outbox.sent.length);
  useEffect(() => {
    const n = outbox.sent.length;
    const mine = outbox.sent.slice(seenSent.current).filter((x) => x.source === 'report');
    if (mine.length) setSent(mine[mine.length - 1]);
    seenSent.current = n;
  }, [outbox.sent]);

  async function send() {
    if (sending || waitingGps) return;
    setSending(true);
    setError(null);
    const answers: Answers = {
      awake: ans.awake ?? null,
      breathing: ans.breathing ?? null,
      heavy_bleeding: ans.heavy_bleeding ?? null,
      trapped: ans.trapped ?? null,
    };
    try {
      const r = await sendReport({ lat: geo.pos[0], lon: geo.pos[1], direction: dir, answers, source: 'report' });
      if (r.sent) setSent(r.case);
    } catch (e) {
      setError(errorText(e, 'Could not send'));
    } finally {
      setSending(false);
    }
  }

  const c = sent ? live.cases[sent.id] ?? sent : null;
  const amb = c?.ambulance_id ? live.ambulances[c.ambulance_id] : null;
  const hosp = c?.hospital_id ? live.hospitals[c.hospital_id] : null;
  const smsBody = encodeURIComponent(`CRASH ${geo.pos[0].toFixed(5)},${geo.pos[1].toFixed(5)} ${dir ?? ''}`.trim());

  const langSwitch = (
    <Segmented
      label="Language"
      value={lang}
      onChange={setLang}
      options={[
        { value: 'en', label: 'EN' },
        { value: 'te', label: 'తె' },
      ]}
    />
  );

  if (caseId) {
    return (
      <PhoneShell title={t('report', lang)} right={langSwitch}>
        <div className="grid justify-items-center gap-3 rounded-card border border-line bg-panel bg-[radial-gradient(120%_90%_at_50%_0%,rgba(52,211,153,0.12),transparent_60%)] px-3.5 py-[18px] text-center">
          <Pill tone="green" dot pulse>
            {caseId} · sent
          </Pill>
          <div className={statusTitle}>{t('helpComing', lang)}</div>
          {c ? (
            <>
              <Pill tone={SEVERITY[c.severity].tone}>{SEVERITY[c.severity].label}</Pill>
              <div className={pair}>
                <div className={cell}>
                  <b className={cellValue}>{amb?.eta_s != null && c.status === 'en_route' ? mmss(amb.eta_s) : c.ambulance_id ? '…' : '–'}</b>
                  <span className={cellLabel}>{c.ambulance_id ? `${c.ambulance_id} on the way` : 'Finding the fastest ambulance'}</span>
                </div>
                <div className={cell}>
                  <b className={cellValue}>{hosp ? '✓' : '…'}</b>
                  <span className={cellLabel}>{hosp ? `Bed held · ${hosp.name}` : 'Asking hospitals'}</span>
                </div>
              </div>
              <p className={small}>Reported {mmss(now - c.created_at)} ago. {t('noReply', lang)}</p>
            </>
          ) : (
            <p className={sub}>Waiting for the live update…</p>
          )}
        </div>
        <Link href={`/alert?case=${caseId}`}>
          <Button variant="danger" size="lg" block>
            Open first-aid steps →
          </Button>
        </Link>
        <Button className={tap} onClick={() => setSent(null)}>
          Report another crash
        </Button>
      </PhoneShell>
    );
  }

  return (
    <PhoneShell title={t('report', lang)} right={langSwitch}>
      <div className={hero}>
        <span className={cx(kicker, 'text-amber')}>Anyone at the scene</span>
        <h1 className={h1}>{t('report', lang)}</h1>
        <p className={sub}>Four quick taps. “Don&apos;t know” is fine. Your location goes with it.</p>
      </div>

      <div className={box}>
        <span className={boxTitle}>{t('where', lang)}</span>
        <LocationLine geo={geo} real={real} setReal={setReal} />
        <span className="text-[14px] font-bold">{t('whichWay', lang)}</span>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            aria-pressed={dir === 'N'}
            className={cx(dirBtn, dir === 'N' ? dirOn : dirOff)}
            onClick={() => setDir(dir === 'N' ? null : 'N')}
          >
            ↑ {t('north', lang)}
          </button>
          <button
            type="button"
            aria-pressed={dir === 'S'}
            className={cx(dirBtn, dir === 'S' ? dirOn : dirOff)}
            onClick={() => setDir(dir === 'S' ? null : 'S')}
          >
            ↓ {t('south', lang)}
          </button>
        </div>
      </div>

      <div className={box}>
        {QUESTIONS.map((q) => (
          <YesNo key={q.key} label={t(q.label, lang)} lang={lang} value={ans[q.key]} onChange={(v) => setAns({ ...ans, [q.key]: v })} />
        ))}
      </div>

      {queued > 0 && (
        <Notice tone="amber">
          Not sent yet: no network, or the server is not answering. {queued} report{queued > 1 ? 's are' : ' is'} saved on this phone and
          will be sent by itself as soon as it can.
        </Notice>
      )}
      {outbox.refused && <Notice tone="red">The server refused a saved report: {outbox.refused}</Notice>}
      {error && <Notice tone="red">{error}</Notice>}

      <Button variant="danger" size="lg" block onClick={send} disabled={sending || waitingGps}>
        {sending ? 'Sending…' : waitingGps ? 'Waiting for GPS…' : t('send', lang)}
      </Button>
      {config.smsFallbackNumber && (
        <a href={`sms:${config.smsFallbackNumber}?body=${smsBody}`} className="block">
          <Button block className={tap}>
            No data? Send by SMS instead
          </Button>
        </a>
      )}
      <p className={small}>
        Severity is set by fixed rules ({live.rules?.triage ?? 'triage rules'}), not by AI. {config.demoMode && 'Demo mode: nothing here calls 112.'}
      </p>
    </PhoneShell>
  );
}

