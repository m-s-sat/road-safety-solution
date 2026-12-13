'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navbar } from '@/components/layout/Navbar';
import { LiveMap } from '@/components/map/LiveMap';
import { CameraLayer, RoadLayer } from '@/components/map/layers';
import { Button, Card, Notice, Pill, Segmented } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { clock, where } from '@/lib/format';
import { useLive } from '@/lib/live-store';
import type { LatLon } from '@/lib/types';
import type { RuleStage } from '@/lib/vision/crash-rule';
import { RULE_DEFAULTS } from '@/lib/vision/crash-rule';
import { loadCocoSsd } from '@/lib/vision/detector';
import type { Detector } from '@/lib/vision/types';
import { FeedView, type FeedAlert, type FeedKind, type FeedStats } from './FeedView';
import c from '../control/control.module.css';
import s from './cameras.module.css';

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

  const cam = live.cameras.find((x) => x.id === camId) ?? live.cameras[0];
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
    setAlert(null);
    setCaseId(null);
    setError(null);
    setResetKey((k) => k + 1);
  }

  async function confirm() {
    if (!alert || !cam) return;
    setSending(true);
    setError(null);
    try {
      const created = await api.cameraCrash(cam.id, alert.score);
      setCaseId(created.id);
      note(`${cam.id}: confirmed → ${created.id}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not reach the server');
    } finally {
      setSending(false);
    }
  }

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
      <main className={c.page}>
        <header className={c.head}>
          <div>
            <p className={c.kicker} style={{ color: 'var(--violet)' }}>
              Vision model · frames stay on this computer
            </p>
            <h1>Highway cameras</h1>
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

        <div className={s.grid}>
          <div className={s.col}>
            <Card className={s.feedCard}>
              <div className={s.toolbar}>
                <div className={s.stats}>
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
                  <div className={s.actions}>
                    <Button variant="danger" onClick={() => setStageKey((k) => k + 1)} disabled={Boolean(alert)}>
                      ⚡ Stage a crash
                    </Button>
                    <Button onClick={restart}>↺ Clear the road</Button>
                  </div>
                  <p className={s.hint}>
                    Simulated feed: the boxes come from the simulator, so this shows the tracker and the crash rule without a camera. Switch to Webcam or Video file
                    to run the real model.
                  </p>
                </>
              )}
              {kind === 'webcam' && (
                <p className={s.hint}>
                  Demo with toy cars on a table: roll one into the other, then leave both still for {RULE_DEFAULTS.stillS} s. Cars passing each other do not count.
                  Nothing is recorded or uploaded.
                </p>
              )}
              {kind === 'file' && (
                <div className={s.actions}>
                  <input
                    className={s.file}
                    type="file"
                    accept="video/*"
                    onChange={(e) => {
                      setFile(e.target.files?.[0] ?? null);
                      restart();
                    }}
                  />
                  <span className={s.hint}>Use a clip the team has the rights to. It plays only in this browser.</span>
                </div>
              )}
              {model.status === 'error' && usingModel && (
                <Notice tone="red">
                  The model did not load: {model.error}.{' '}
                  <button type="button" style={{ textDecoration: 'underline', background: 'none', border: 0, color: 'inherit', cursor: 'pointer' }} onClick={() => setModel({ status: 'idle', detector: null })}>
                    Try again
                  </button>
                </Notice>
              )}
              {error && <Notice tone="red">{error}</Notice>}
            </Card>

            <Card title="How the camera decides">
              <p className={s.hint}>
                <b>1. Model:</b> COCO-SSD finds cars, trucks, buses, motorbikes and people in each frame (ready-made, trained on the COCO dataset).{' '}
                <b>2. Tracker:</b> boxes are matched frame to frame by overlap, so each vehicle keeps an id and a speed.{' '}
                <b>3. Rule:</b> two vehicles touch while one was moving fast, then both stay stopped for {RULE_DEFAULTS.stillS} s. Overtaking and slow queues do
                not count. <b>4. Person:</b> an operator looks at the snapshot and confirms before anything is dispatched. Severity then follows the same fixed rules
                as every report.
              </p>
            </Card>
          </div>

          <div className={s.col}>
            {alert && cam && (
              <section className={s.alert} aria-live="assertive">
                <div className={s.toolbar}>
                  <div className={s.alertTitle}>Possible crash · {cam.id}</div>
                  <Pill tone="red" dot pulse>
                    score {alert.score.toFixed(2)}
                  </Pill>
                </div>
                <p className={s.hint}>
                  {where(cam.km, cam.side)}. Vehicles #{alert.a} and #{alert.b} touched at {alert.peak.toFixed(1)} sizes/s and stayed still {RULE_DEFAULTS.stillS} s.
                  The score ranks alerts; it is not a probability.
                </p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className={s.snap} src={alert.snapshot} alt={`Snapshot from ${cam.id} at the moment of the alert`} />
                {caseId ? (
                  <>
                    <Notice tone="green">
                      Case {caseId} opened: ambulance and bed are being booked, and phones within 2 km are alerted.
                    </Notice>
                    <div className={s.pair}>
                      <Link href={`/control?case=${caseId}`}>
                        <Button variant="primary" block>
                          Open in control room →
                        </Button>
                      </Link>
                      <Button onClick={restart}>Watch again</Button>
                    </div>
                  </>
                ) : (
                  <div className={s.pair}>
                    <Button variant="danger" onClick={confirm} disabled={sending}>
                      {sending ? 'Sending…' : 'Confirm · start response'}
                    </Button>
                    <Button
                      onClick={() => {
                        note(`${cam.id}: marked false alarm`);
                        restart();
                      }}
                    >
                      False alarm
                    </Button>
                  </div>
                )}
                <p className={s.hint} style={{ fontSize: 12 }}>
                  The snapshot stays in this browser. The server gets only the camera id and the score.
                </p>
              </section>
            )}

            <Card title="Crash rule">
              <ol className={s.stages}>
                {STAGES.map((st) => {
                  const k = ORDER.indexOf(st.key);
                  return (
                    <li key={st.key} className={k < idx ? s.done : k === idx ? s.now : ''}>
                      <span aria-hidden>{k < idx ? '✓' : k === idx ? '●' : '○'}</span>
                      {st.label}
                    </li>
                  );
                })}
              </ol>
            </Card>

            <Card title="Cameras on NH16" action={<Pill tone="violet">simulated</Pill>}>
              <div className={s.cams}>
                {live.cameras.map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    className={`${s.cam} ${x.id === camId ? s.camOn : ''}`}
                    onClick={() => {
                      setCamId(x.id);
                      restart();
                    }}
                  >
                    <span className={s.camId}>{x.id}</span>
                    <span>km {x.km} · {x.side === 'N' ? 'northbound' : 'southbound'}</span>
                    {x.id === camId && <span aria-hidden>●</span>}
                  </button>
                ))}
              </div>
              <LiveMap className={s.miniMap} fit={fit} fitKey={fit.length} maxFitZoom={12}>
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
              <Card title="Camera log">
                <ul className={s.log}>
                  {log.map((e, i) => (
                    <li key={i}>
                      <time>{clock(e.t)}</time>
                      <span>{e.text}</span>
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
