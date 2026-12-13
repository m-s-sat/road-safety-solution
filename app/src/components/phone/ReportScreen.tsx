'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PhoneShell } from '@/components/layout/PhoneShell';
import { Button, Notice, Pill, Segmented } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { config, type Lang } from '@/lib/config';
import { SEVERITY, mmss } from '@/lib/format';
import { useGeolocation, useLocationChoice, useNow } from '@/lib/hooks';
import { t, type Key } from '@/lib/i18n';
import { useLive } from '@/lib/live-store';
import { flushOutbox, queuedCount, sendReport } from '@/lib/outbox';
import type { Answers, Direction } from '@/lib/types';
import { LocationLine } from './LocationLine';
import s from './phone.module.css';

type Tri = boolean | null | undefined; // undefined = not answered yet, null = don't know

const QUESTIONS: { key: keyof Answers; label: Key }[] = [
  { key: 'awake', label: 'awake' },
  { key: 'breathing', label: 'breathing' },
  { key: 'heavy_bleeding', label: 'bleeding' },
  { key: 'trapped', label: 'trapped' },
];

function YesNo({ label, value, onChange, lang }: { label: string; value: Tri; onChange: (v: boolean | null) => void; lang: Lang }) {
  return (
    <div className={s.q} role="radiogroup" aria-label={label}>
      <span className={s.qLabel}>{label}</span>
      <div className={s.yn}>
        <button type="button" role="radio" aria-checked={value === true} className={`${s.ynBtn} ${value === true ? s.ynYes : ''}`} onClick={() => onChange(true)}>
          {t('yes', lang)}
        </button>
        <button type="button" role="radio" aria-checked={value === false} className={`${s.ynBtn} ${value === false ? s.ynNo : ''}`} onClick={() => onChange(false)}>
          {t('no', lang)}
        </button>
        <button type="button" role="radio" aria-checked={value === null} className={`${s.ynBtn} ${value === null ? s.ynUnknown : ''}`} onClick={() => onChange(null)}>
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
  const [caseId, setCaseId] = useState<string | null>(null);
  const [queued, setQueued] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useLive();
  const now = useNow(1000) + live.offset;

  // send anything left from a no-network moment as soon as we can
  useEffect(() => {
    setQueued(queuedCount());
    const retry = () =>
      flushOutbox().then((sent) => {
        if (sent.length) setCaseId(sent[sent.length - 1].id);
        setQueued(queuedCount());
      });
    retry();
    window.addEventListener('online', retry);
    const id = setInterval(retry, 15000);
    return () => {
      window.removeEventListener('online', retry);
      clearInterval(id);
    };
  }, []);

  async function send() {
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
      if (r.sent) setCaseId(r.case.id);
      else setQueued(r.queued);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not send');
    } finally {
      setSending(false);
    }
  }

  const c = caseId ? live.cases[caseId] : null;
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
        <div className={s.status}>
          <Pill tone="green" dot pulse>
            {caseId} · sent
          </Pill>
          <div className={s.statusTitle}>{t('helpComing', lang)}</div>
          {c ? (
            <>
              <Pill tone={SEVERITY[c.severity].tone}>{SEVERITY[c.severity].label}</Pill>
              <div className={s.pair}>
                <div className={s.cell}>
                  <b>{amb?.eta_s != null && c.status === 'en_route' ? mmss(amb.eta_s) : c.ambulance_id ? '…' : '–'}</b>
                  <span>{c.ambulance_id ? `${c.ambulance_id} on the way` : 'Finding the fastest ambulance'}</span>
                </div>
                <div className={s.cell}>
                  <b>{hosp ? '✓' : '…'}</b>
                  <span>{hosp ? `Bed held · ${hosp.name}` : 'Asking hospitals'}</span>
                </div>
              </div>
              <p className={s.small}>Reported {mmss(now - c.created_at)} ago. {t('noReply', lang)}</p>
            </>
          ) : (
            <p className={s.sub}>Waiting for the live update…</p>
          )}
        </div>
        <Link href={`/alert?case=${caseId}`}>
          <Button variant="danger" size="lg" block>
            Open first-aid steps →
          </Button>
        </Link>
        <Button onClick={() => setCaseId(null)}>Report another crash</Button>
      </PhoneShell>
    );
  }

  return (
    <PhoneShell title={t('report', lang)} right={langSwitch}>
      <div className={s.hero}>
        <span className={s.kicker}>Anyone at the scene</span>
        <h1 className={s.h1}>{t('report', lang)}</h1>
        <p className={s.sub}>Four quick taps. “Don&apos;t know” is fine. Your location goes with it.</p>
      </div>

      <div className={s.box}>
        <span className={s.boxTitle}>{t('where', lang)}</span>
        <LocationLine geo={geo} real={real} setReal={setReal} />
        <span className={s.qLabel} style={{ fontSize: 14 }}>
          {t('whichWay', lang)}
        </span>
        <div className={s.dir}>
          <button type="button" className={`${s.dirBtn} ${dir === 'N' ? s.dirOn : ''}`} onClick={() => setDir(dir === 'N' ? null : 'N')}>
            ↑ {t('north', lang)}
          </button>
          <button type="button" className={`${s.dirBtn} ${dir === 'S' ? s.dirOn : ''}`} onClick={() => setDir(dir === 'S' ? null : 'S')}>
            ↓ {t('south', lang)}
          </button>
        </div>
      </div>

      <div className={s.box}>
        {QUESTIONS.map((q) => (
          <YesNo key={q.key} label={t(q.label, lang)} lang={lang} value={ans[q.key]} onChange={(v) => setAns({ ...ans, [q.key]: v })} />
        ))}
      </div>

      {queued > 0 && (
        <Notice tone="amber">
          No network. {queued} report{queued > 1 ? 's are' : ' is'} saved on this phone and will be sent the moment the signal comes back.
        </Notice>
      )}
      {error && <Notice tone="red">{error}</Notice>}

      <Button variant="danger" size="lg" block onClick={send} disabled={sending}>
        {sending ? 'Sending…' : t('send', lang)}
      </Button>
      {config.smsFallbackNumber && (
        <a href={`sms:${config.smsFallbackNumber}?body=${smsBody}`} style={{ display: 'block' }}>
          <Button block>No data? Send by SMS instead</Button>
        </a>
      )}
      <p className={s.small}>
        Severity is set by fixed rules ({live.rules?.triage ?? 'triage rules'}), not by AI. {config.demoMode && 'Demo mode: nothing here calls 112.'}
      </p>
    </PhoneShell>
  );
}

