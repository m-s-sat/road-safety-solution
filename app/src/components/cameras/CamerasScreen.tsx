'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navbar } from '@/components/layout/Navbar';
import { LiveMap } from '@/components/map/LiveMap';
import { CameraLayer, RoadLayer } from '@/components/map/layers';
import { Button, Card, Notice, Pill, Segmented } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { clock, where } from '@/lib/format';
import { useLive } from '@/lib/live-store';
import type { LatLon } from '@/lib/types';
import type { RuleStage } from '@/lib/vision/crash-rule';
import { RULE_DEFAULTS } from '@/lib/vision/crash-rule';
import { loadCocoSsd } from '@/lib/vision/detector';
import type { Detector } from '@/lib/vision/types';
import { cx } from '@/lib/cx';
import { FeedView, type FeedAlert, type FeedKind, type FeedStats } from './FeedView';

// page shell (same look on /control, /planning and /cameras)
// stagger: the page's sections arrive one after another
const page = 'stagger mx-auto grid max-w-[1480px] grid-cols-1 gap-[18px] px-3.5 pt-4 pb-10 md:px-6 md:pt-[22px] md:pb-12';
// the video-source switch may not widen the page on a phone: it scrolls inside itself instead
const head = 'flex flex-wrap items-end justify-between gap-4 [&>[role=radiogroup]]:max-w-full [&>[role=radiogroup]]:overflow-x-auto';
const kicker = 'mb-1.5 font-mono text-[12px] font-semibold leading-[normal] tracking-[0.08em] uppercase';
const title = 'text-2xl md:text-[length:clamp(26px,3vw,34px)]';

/* Layout. From 1024 px: feed column | 380 px side column, as before.
   Below that the two column wrappers turn into display: contents, so every card sits in one
   grid and can be ordered: feed, alert, crash rule, cameras, log, then the explainer.
   On tablets the crash rule and camera list share a row; the rest spans both columns. */
const grid = 'grid grid-cols-1 items-start gap-[18px] md:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_380px]';
const col = 'contents lg:grid lg:min-w-0 lg:grid-cols-1 lg:gap-3.5';
const wide = 'md:col-span-2 lg:col-span-1';

const toolbar = 'flex flex-wrap items-center justify-between gap-2.5';
const actions = 'flex flex-wrap items-center gap-2.5';
const hint = 'text-[13px] leading-normal text-muted';
const pair = 'grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr]';
const stage = 'flex items-center gap-2.5 rounded-[10px] border bg-bg-2 px-2.5 py-2 text-[13px]';
const camBtn = 'grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 rounded-card-sm border px-[11px] py-[9px] text-left text-[13.5px]';

const STAGES: { key: RuleStage; label: string }[] = [
  { key: 'watching', label: 'Tracking every vehicle' },
  { key: 'contact', label: 'Two vehicles touch while moving fast' },
  { key: 'still-check', label: `Both stay stopped for ${RULE_DEFAULTS.stillS} s` },
  { key: 'alert', label: 'Alert · an operator confirms' },
];
const ORDER: RuleStage[] = ['watching', 'contact', 'still-check', 'alert'];

type ModelState = { status: 'idle' | 'loading' | 'ready' | 'error'; detector: Detector | null; error?: string };

export function CamerasScreen() {
  const live = useLive();
  const [camId, setCamId] = useState('CAM-2');
  const [kind, setKind] = useState<FeedKind>('sim');
  const [file, setFile] = useState<File | null>(null);
  const [model, setModel] = useState<ModelState>({ status: 'idle', detector: null });
  const [resetKey, setResetKey] = useState(0);
  const [stageKey, setStageKey] = useState(0);
  const [stage, setStage] = useState<RuleStage>('watching');
  const [stats, setStats] = useState<FeedStats | null>(null);
  const [alert, setAlert] = useState<FeedAlert | null>(null);
  const [caseId, setCaseId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [log, setLog] = useState<{ t: number; text: string }[]>([]);

  // undefined until the first snapshot arrives: an alert can still be shown and confirmed
  const cam = live.cameras.find((x) => x.id === camId) ?? live.cameras[0];
  const shownId = cam?.id ?? camId;
  const radius = live.rules?.alert_radius_m ?? 2000;
  const alertCard = useRef<HTMLElement>(null);
  /** the alert a Confirm is being sent for: a second click must not open a second case */
  const confirming = useRef<FeedAlert | null>(null);
  const note = useCallback((text: string) => setLog((l) => [{ t: Date.now() / 1000, text }, ...l].slice(0, 8)), []);

  // the model downloads only when a real video source is chosen
  useEffect(() => {
    if (kind === 'sim' || model.status !== 'idle') return;
    setModel({ status: 'loading', detector: null });
    loadCocoSsd()
      .then((d) => setModel({ status: 'ready', detector: d }))
      .catch((e: unknown) => setModel({ status: 'error', detector: null, error: e instanceof Error ? e.message : 'Model failed to load' }));
  }, [kind, model.status]);

  function restart() {
    confirming.current = null;
    setAlert(null);
    setCaseId(null);
    setError(null);
    setResetKey((k) => k + 1);
  }

  async function confirm() {
    if (!alert || confirming.current === alert) return;
    const a = alert;
    const id = shownId;
    confirming.current = a;
    setSending(true);
    setError(null);
    try {
      const created = await api.cameraCrash(id, a.score);
      if (confirming.current !== a) return; // cleared or another camera picked meanwhile
      setCaseId(created.id);
      note(`${id}: confirmed → ${created.id}`);
    } catch (e) {
      if (confirming.current === a) confirming.current = null; // let the operator try again
      setError(errorText(e));
    } finally {
      setSending(false);
    }
  }

  // the alert card can open below the fold (on a phone, or under the feed): bring it into view
  useEffect(() => {
    if (!alert) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    alertCard.current?.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
  }, [alert]);

  const onAlert = useCallback(
    (a: FeedAlert) => {
      setAlert(a);
      note(`${camId}: possible crash (vehicles #${a.a} and #${a.b}, score ${a.score.toFixed(2)})`);
    },
    [camId, note],
  );
  const onError = useCallback((m: string) => setError(m), []);

  const fit = useMemo<LatLon[]>(() => live.cameras.map((x) => x.pos), [live.cameras]);
  const caption = cam ? `${cam.id} · NH16 km ${cam.km} ${cam.side === 'N' ? 'NB' : 'SB'}` : 'CAMERA';
  const idx = ORDER.indexOf(stage);
  const usingModel = kind !== 'sim';

  return (
    <>
      <Navbar />
      <main className={page}>
        <header className={head}>
          <div>
            <p className={`${kicker} text-violet`}>Vision model · frames stay on this computer</p>
            <h1 className={title}>Highway cameras</h1>
          </div>
          <Segmented
            label="Video source"
            value={kind}
            onChange={(k) => {
              setKind(k);
              setStats(null);
              restart();
            }}
            options={[
              { value: 'sim', label: 'Simulated feed' },
              { value: 'webcam', label: 'Webcam' },
              { value: 'file', label: 'Video file' },
            ]}
          />
        </header>

        <div className={grid}>
          <div className={col}>
            <Card className={cx('grid grid-cols-1 gap-3', wide)}>
              <div className={toolbar}>
                <div className="flex flex-wrap gap-x-3.5 gap-y-1 font-mono text-[12px] font-semibold leading-[normal] text-muted [&_b]:text-text">
                  <span>
                    <b>{stats?.fps ?? '–'}</b> detections/s
                  </span>
                  <span>
                    <b>{stats?.ms ?? '–'}</b> ms each
                  </span>
                  <span>
                    <b>{stats?.vehicles ?? '–'}</b> vehicles
                  </span>
                  <span>
                    <b>{stats?.people ?? '–'}</b> people
                  </span>
                </div>
                {usingModel ? (
                  <Pill tone={model.status === 'ready' ? 'green' : model.status === 'error' ? 'red' : 'amber'} dot pulse={model.status === 'loading'}>
                    {model.status === 'ready' ? model.detector!.name : model.status === 'error' ? 'Model failed' : 'Loading model…'}
                  </Pill>
                ) : (
                  <Pill tone="violet">Simulator boxes · no model</Pill>
                )}
              </div>

              <FeedView
                kind={kind}
                file={file}
                caption={caption}
                detector={usingModel ? model.detector : null}
                resetKey={resetKey}
                stageKey={stageKey}
                onStage={setStage}
                onStats={setStats}
                onAlert={onAlert}
                onError={onError}
              />

              {kind === 'sim' && (
                <>
                  <div className={actions}>
                    <Button variant="danger" onClick={() => setStageKey((k) => k + 1)} disabled={Boolean(alert)}>
                      ⚡ Stage a crash
                    </Button>
                    <Button onClick={restart}>↺ Clear the road</Button>
                  </div>
                  <p className={hint}>
                    Simulated feed: the boxes come from the simulator, so this shows the tracker and the crash rule without a camera. Switch to Webcam or Video file
                    to run the real model.
                  </p>
                </>
              )}
              {kind === 'webcam' && (
                <p className={hint}>
                  Demo with toy cars on a table: roll one into the other, then leave both still for {RULE_DEFAULTS.stillS} s. Cars passing each other do not count.
                  Nothing is recorded or uploaded.
                </p>
              )}
              {kind === 'file' && (
                <div className={actions}>
                  <input
                    className="max-w-full text-[13px] text-muted file:mr-2.5 file:min-h-10 file:cursor-pointer file:rounded-[10px] file:border file:border-line-2 file:bg-panel-2 file:px-3 file:py-[7px] file:font-semibold file:text-text sm:file:min-h-0"
                    type="file"
                    accept="video/*"
                    onChange={(e) => {
                      setFile(e.target.files?.[0] ?? null);
                      restart();
                    }}
                  />
                  <span className={hint}>Use a clip the team has the rights to. It plays only in this browser.</span>
                </div>
              )}
              {model.status === 'error' && usingModel && (
                <Notice tone="red">
                  The model did not load: {model.error}.{' '}
                  <button type="button" className="cursor-pointer border-0 bg-transparent text-inherit underline" onClick={() => setModel({ status: 'idle', detector: null })}>
                    Try again
                  </button>
                </Notice>
              )}
              {error && <Notice tone="red">{error}</Notice>}
            </Card>

            <Card title="How the camera decides" className="order-last md:col-span-2 lg:order-none lg:col-span-1">
              <p className={hint}>
                <b>1. Model:</b> COCO-SSD finds cars, trucks, buses, motorbikes and people in each frame (ready-made, trained on the COCO dataset).{' '}
                <b>2. Tracker:</b> boxes are matched frame to frame by overlap, so each vehicle keeps an id and a speed.{' '}
                <b>3. Rule:</b> two vehicles touch while one was moving fast, then both stay stopped for {RULE_DEFAULTS.stillS} s. Overtaking and slow queues do
                not count. <b>4. Person:</b> an operator looks at the snapshot and confirms before anything is dispatched. Severity then follows the same fixed rules
                as every report.
              </p>
            </Card>
          </div>

          <div className={col}>
            {alert && (
              <section
                ref={alertCard}
                className={cx(
                  'grid gap-3 rounded-card border border-red/60 bg-[linear-gradient(160deg,rgba(255,90,106,0.16),var(--panel)_55%)] p-4 shadow-[0_0_0_4px_rgba(255,90,106,0.06),var(--shadow-card)]',
                  wide,
                )}
                aria-live="assertive"
              >
                <div className={toolbar}>
                  <div className="min-w-0 font-display text-[19px] font-bold leading-[normal] wrap-anywhere">Possible crash · {shownId}</div>
                  <Pill tone="red" dot pulse>
                    score {alert.score.toFixed(2)}
                  </Pill>
                </div>
                <p className={hint}>
                  {cam ? `${where(cam.km, cam.side)}. ` : ''}Vehicles #{alert.a} and #{alert.b} touched at {alert.peak.toFixed(1)} sizes/s and stayed still {RULE_DEFAULTS.stillS} s.
                  The score ranks alerts; it is not a probability.
                </p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="w-full rounded-[10px] border border-line" src={alert.snapshot} alt={`Snapshot from ${shownId} at the moment of the alert`} />
                {caseId ? (
                  <>
                    <Notice tone="green">
                      Case {caseId} opened: ambulance and bed are being booked, and phones within {radius / 1000} km are alerted.
                    </Notice>
                    <div className={pair}>
                      <Link href={`/control?case=${caseId}`}>
                        <Button variant="primary" block>
                          Open in control room →
                        </Button>
                      </Link>
                      <Button onClick={restart}>Watch again</Button>
                    </div>
                  </>
                ) : (
                  <div className={pair}>
                    <Button variant="danger" onClick={() => void confirm()} disabled={sending}>
                      {sending ? 'Sending…' : 'Confirm · start response'}
                    </Button>
                    <Button
                      onClick={() => {
                        note(`${shownId}: marked false alarm`);
                        restart();
                      }}
                    >
                      False alarm
                    </Button>
                  </div>
                )}
                <p className="text-[12px] leading-normal text-muted">
                  The snapshot stays in this browser. The server gets only the camera id and the score.
                </p>
              </section>
            )}

            <Card title="Crash rule">
              <ol className="grid gap-1.5">
                {STAGES.map((st) => {
                  const k = ORDER.indexOf(st.key);
                  return (
                    <li
                      key={st.key}
                      className={cx(stage, k < idx ? 'border-green/40 text-text' : k === idx ? 'border-amber/50 text-amber' : 'border-line text-dim')}
                    >
                      <span aria-hidden>{k < idx ? '✓' : k === idx ? '●' : '○'}</span>
                      {st.label}
                    </li>
                  );
                })}
              </ol>
            </Card>

            <Card title="Cameras on NH16" action={<Pill tone="violet">simulated</Pill>}>
              <div className="grid gap-1.5">
                {live.cameras.map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    className={cx(camBtn, x.id === camId ? 'border-violet bg-[linear-gradient(90deg,var(--violet-soft),var(--bg-2))]' : 'border-line bg-bg-2')}
                    onClick={() => {
                      setCamId(x.id);
                      restart();
                    }}
                  >
                    <span className="font-mono text-[13px] font-bold leading-[normal] text-violet">{x.id}</span>
                    <span>km {x.km} · {x.side === 'N' ? 'northbound' : 'southbound'}</span>
                    {x.id === camId && <span aria-hidden>●</span>}
                  </button>
                ))}
              </div>
              <LiveMap className="mt-2.5 h-[240px] overflow-hidden rounded-card-sm border border-line lg:h-[210px]" fit={fit} fitKey={fit.length} maxFitZoom={12}>
                <RoadLayer road={live.road} />
                <CameraLayer
                  cameras={live.cameras}
                  selectedId={camId}
                  alertId={alert && !caseId ? camId : null}
                  onSelect={(id) => {
                    setCamId(id);
                    restart();
                  }}
                />
              </LiveMap>
            </Card>

            {log.length > 0 && (
              <Card title="Camera log" className={wide}>
                <ul className="grid gap-1 text-[12.5px] text-muted">
                  {log.map((e, i) => (
                    <li key={i} className="grid grid-cols-[64px_minmax(0,1fr)] gap-2">
                      <time className="font-mono text-dim">{clock(e.t)}</time>
                      <span className="wrap-break-word">{e.text}</span>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
        </div>
      </main>
    </>
  );
}
