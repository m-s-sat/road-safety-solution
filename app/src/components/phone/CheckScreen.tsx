'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { PhoneShell } from '@/components/layout/PhoneShell';
import { Button, Notice, Pill, Ring, Toggle } from '@/components/ui';
import { errorText } from '@/lib/api';
import { config } from '@/lib/config';
import { CrashDetector, type Stage, type Why } from '@/lib/crash-detector';
import { useGeolocation, useLatest, useLocationChoice } from '@/lib/hooks';
import { sendReport, useOutbox } from '@/lib/outbox';
import { cx } from '@/lib/cx';
import { LocationLine } from './LocationLine';
import { box, h1, hero, kicker, small, spreadWrap, sub, tap, toggleTap, wrapText } from './styles';

/** The speed dial: a round panel with two dashed inner rings; ripples cyan while ride mode is on. */
const radar =
  'relative mx-auto my-1.5 grid size-[220px] place-items-center rounded-full border bg-[radial-gradient(circle,rgba(45,212,239,0.12),transparent_65%)] before:absolute before:inset-[26px] before:rounded-full before:border before:border-dashed before:border-line-2 after:absolute after:inset-[62px] after:rounded-full after:border after:border-dashed after:border-line-2';
/** One detector stage: dim until reached, amber while current, green-edged once done. */
const stageItem = 'flex items-center gap-2.5 rounded-[10px] border bg-bg-2 px-2.5 py-2 text-[13.5px]';

const ASK_S = 30;

const STAGES: { key: Stage; label: string }[] = [
  { key: 'moving', label: 'Moving at vehicle speed' },
  { key: 'impact', label: 'Sharp impact' },
  { key: 'still-check', label: 'Crash model agrees · checking stillness' },
  { key: 'triggered', label: '“Are you OK?”' },
];
const ORDER: Stage[] = ['idle', 'moving', 'impact', 'still-check', 'triggered'];

type DeviceMotionCtor = typeof DeviceMotionEvent & { requestPermission?: () => Promise<'granted' | 'denied'> };

const noop = () => () => {};
/** GPS and the motion sensor exist only on HTTPS pages (and localhost): not on the laptop's http address. */
function useInsecure(): boolean {
  return useSyncExternalStore(
    noop,
    () => !window.isSecureContext,
    () => false,
  );
}

/** Real GPS chosen but no fix yet: wait this long for one before sending the report anyway. */
const GPS_WAIT_MS = 10_000;

/** Ride mode: the phone watches for a crash and asks "Are you OK?" before sending anything. */
export function CheckScreen() {
  const [on, setOn] = useState(false);
  const [real, setReal] = useLocationChoice();
  const geo = useGeolocation(on, real);
  const [stage, setStage] = useState<Stage>('idle');
  const [g, setG] = useState(1);
  const [why, setWhy] = useState<Why | null>(null);
  const [left, setLeft] = useState(ASK_S);
  const [result, setResult] = useState<{ caseId?: string; queued?: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [noSensor, setNoSensor] = useState(false);
  const insecure = useInsecure();
  const det = useRef<CrashDetector | null>(null);
  const geoRef = useRef(geo);
  geoRef.current = geo;
  const realRef = useLatest(real);
  const sendingRef = useRef(false);
  const outbox = useOutbox();

  if (!det.current) det.current = new CrashDetector((w) => setWhy(w));

  // a crash report saved with no network went out later (PhoneShell retries it): say so
  const seenSent = useRef(outbox.sent.length);
  useEffect(() => {
    const n = outbox.sent.length;
    const mine = outbox.sent.slice(seenSent.current).filter((c) => c.source === 'detector');
    if (mine.length) setResult({ caseId: mine[mine.length - 1].id });
    seenSent.current = n;
  }, [outbox.sent]);

  // feed GPS speed to the detector
  useEffect(() => {
    if (on && geo.speedKmh != null) det.current!.speed(geo.speedKmh);
  }, [on, geo.speedKmh]);

  // motion sensor
  useEffect(() => {
    if (!on) return;
    const d = det.current!;
    let got = false;
    setNoSensor(false);
    const onMotion = (e: DeviceMotionEvent) => {
      const a = e.accelerationIncludingGravity;
      if (a?.x == null || a.y == null || a.z == null) return;
      got = true;
      d.motion(a.x, a.y, a.z, e.timeStamp);
    };
    window.addEventListener('devicemotion', onMotion);
    const id = setInterval(() => {
      setStage(d.stage);
      setG(d.lastG);
    }, 250);
    // no readings at all: a laptop, a refused permission, or a page not on HTTPS
    const check = setTimeout(() => !got && setNoSensor(true), 3000);
    return () => {
      window.removeEventListener('devicemotion', onMotion);
      clearInterval(id);
      clearTimeout(check);
    };
  }, [on]);

  // keep the screen on while ride mode is on: a locked phone stops the page and its sensors
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let alive = true;
    let lock: WakeLockSentinel | null = null;
    const get = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock
        .request('screen')
        .then((l) => (alive ? (lock = l) : void l.release()))
        .catch(() => undefined); // low battery or not allowed: the screen may lock
    };
    get();
    document.addEventListener('visibilitychange', get); // the browser drops the lock when the page is hidden
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', get);
      void lock?.release();
    };
  }, [on]);

  // 30-second "Are you OK?" countdown, then send
  useEffect(() => {
    if (!why) return;
    setLeft(ASK_S);
    const started = Date.now();
    const id = setInterval(() => {
      const l = ASK_S - Math.floor((Date.now() - started) / 1000);
      setLeft(l);
      if (l <= 0) {
        clearInterval(id);
        void report();
      }
    }, 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [why]);

  async function start() {
    setError(null);
    const DM = (typeof DeviceMotionEvent !== 'undefined' ? DeviceMotionEvent : undefined) as DeviceMotionCtor | undefined;
    if (DM?.requestPermission) {
      try {
        if ((await DM.requestPermission()) !== 'granted') setError('Motion sensor refused. Only the demo button will work.');
      } catch {
        setError('Motion sensor not available. Only the demo button will work.');
      }
    }
    det.current!.reset();
    setOn(true);
  }

  function imOk() {
    setWhy(null);
    det.current!.reset();
    setStage(det.current!.stage);
  }

  async function report() {
    if (sendingRef.current) return; // the countdown and "Send help now" at the same moment
    sendingRef.current = true;
    setSending(true);
    setWhy(null);
    try {
      // real GPS chosen but no fix yet: give it a few seconds rather than send the demo spot
      for (let waited = 0; realRef.current && geoRef.current.demo && !geoRef.current.error && waited < GPS_WAIT_MS; waited += 500) {
        await new Promise((r) => setTimeout(r, 500));
      }
      const p = geoRef.current.pos;
      const r = await sendReport({
        lat: p[0],
        lon: p[1],
        direction: null,
        answers: { awake: null, breathing: null, heavy_bleeding: null, trapped: null },
        source: 'detector',
      });
      setResult(r.sent ? { caseId: r.case.id } : { queued: r.queued });
    } catch (e) {
      setError(errorText(e, 'Could not send'));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  const idx = ORDER.indexOf(stage);

  return (
    <PhoneShell title="Ride mode">
      <div className={hero}>
        <span className={cx(kicker, 'text-cyan')}>Crash detector · runs on the phone</span>
        <h1 className={h1}>Ride safe. We&apos;re watching for a crash.</h1>
        <p className={sub}>
          Keep this screen open (it stays on in ride mode), then put the phone away before you ride. Nobody should touch a phone while
          riding or driving.
        </p>
      </div>

      {insecure && (
        <Notice tone="amber">
          This page is not on HTTPS, so the browser gives it no GPS and no motion sensor. Open the app&apos;s HTTPS address to test ride
          mode on a phone. The demo button still works here.
        </Notice>
      )}

      <div className={cx(radar, on ? 'animate-radar border-cyan' : 'border-line-2')}>
        <div className="relative z-1 text-center">
          <b className="block font-mono text-[40px] leading-[normal] font-bold">
            {on ? (geo.speedKmh != null ? Math.round(geo.speedKmh) : '–') : 'off'}
          </b>
          <span className="muted text-[12px]">
            {on ? `km/h · ${g.toFixed(1)} g` : 'ride mode'}
          </span>
        </div>
      </div>

      <div className={box}>
        <div className={cx(spreadWrap, toggleTap)}>
          <Toggle checked={on} onChange={(v) => (v ? void start() : setOn(false))}>
            Ride mode {on ? 'on' : 'off'}
          </Toggle>
          <Pill tone="violet">{det.current.model.name.split(' (')[0]}</Pill>
        </div>
        <ol className="grid gap-1.5">
          {STAGES.map((st) => {
            const k = ORDER.indexOf(st.key);
            return (
              <li
                key={st.key}
                className={cx(stageItem, k < idx ? 'border-green/40 text-text' : k === idx ? 'border-amber/50 text-amber' : 'border-line text-dim')}
              >
                <span aria-hidden>{k < idx ? '✓' : k === idx ? '●' : '○'}</span>
                {st.label}
              </li>
            );
          })}
        </ol>
        <p className={small}>All four must happen in a row. A pothole or a dropped phone stops at step 2 or 3.</p>
        {on && geo.speedKmh == null && (
          <p className={small}>
            {real
              ? 'Step 1 waits for GPS speed (20 km/h or more): it starts once you are riding.'
              : 'The demo spot has no speed, so a real knock cannot pass step 1. Use “Use my GPS” while riding, or the demo button.'}
          </p>
        )}
        {on && noSensor && !insecure && (
          <p className={cx(small, 'text-amber')}>No motion sensor readings from this device, so only the demo button can trigger a crash here.</p>
        )}
      </div>

      {config.demoMode && (
        <Button
          variant="ghost"
          className={cx(tap, wrapText)}
          onClick={() => {
            if (!on) void start();
            det.current!.simulate(62);
            setStage(det.current!.stage);
          }}
        >
          ⚡ Demo: simulate an impact at 62 km/h
        </Button>
      )}

      <div className={box}>
        <LocationLine geo={geo} real={real} setReal={setReal} />
      </div>

      {sending && <Notice tone="cyan">Sending the crash report…</Notice>}
      {error && <Notice tone="red">{error}</Notice>}
      {result?.caseId && (
        <Notice tone="green">
          Crash reported as {result.caseId}. Help is on the way.{' '}
          <Link href={`/alert?case=${result.caseId}`} className="underline">
            First-aid steps →
          </Link>
        </Notice>
      )}
      {result?.queued && outbox.queued > 0 && (
        <Notice tone="amber">Not sent yet: no network, or the server is not answering. The report is saved on this phone and sends by itself as soon as it can.</Notice>
      )}

      {why && (
        <div
          className="fixed inset-0 z-[1500] grid place-items-center overflow-y-auto bg-[radial-gradient(circle_at_50%_35%,rgba(255,90,106,0.28),rgba(10,16,32,0.97)_60%)] px-6 pt-[max(24px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))]"
          role="alertdialog"
          aria-labelledby="ok-title"
        >
          <div className="grid w-[min(400px,100%)] justify-items-center gap-[18px] text-center">
            <Ring value={left} total={ASK_S} size={150} stroke={10} tone="red" label={Math.max(0, left)} sub="seconds" />
            <div id="ok-title" className="font-display text-[34px] leading-[normal] font-bold">
              Are you OK?
            </div>
            <p className={sub}>
              Looks like a crash at {why.speedKmh} km/h ({why.peakG} g, then still). If you don&apos;t answer, we send for help.
            </p>
            <Button variant="green" size="lg" block onClick={imOk}>
              I&apos;m OK · cancel
            </Button>
            <Button variant="danger" size="lg" block onClick={() => void report()}>
              Send help now
            </Button>
          </div>
        </div>
      )}
    </PhoneShell>
  );
}
