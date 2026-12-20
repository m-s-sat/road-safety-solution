'use client';

import { useEffect, useRef, useState } from 'react';
import { useLatest } from '@/lib/hooks';
import { CrashRule, type CameraAlert, type RuleStage } from '@/lib/vision/crash-rule';
import { SIM_H, SIM_W, SimTraffic } from '@/lib/vision/sim-traffic';
import { Tracker, type Track } from '@/lib/vision/tracker';
import type { Box, Detector } from '@/lib/vision/types';

const layer = 'absolute inset-0 size-full object-contain';

export type FeedKind = 'sim' | 'webcam' | 'file';

export interface FeedStats {
  fps: number;
  ms: number;
  vehicles: number;
  people: number;
}

export interface FeedAlert extends CameraAlert {
  /** JPEG of the moment, kept in this browser only. */
  snapshot: string;
}

const SIM_EVERY_MS = 100; // the simulator "detects" 10 times a second, like a real camera box

/**
 * One camera feed and its detection loop. Frames go through detector → tracker → crash rule,
 * and the boxes are drawn on an overlay. One inference runs at a time: if the model is
 * slower than the video, frames are skipped rather than queued, so the alert is never late
 * because of a backlog.
 */
export function FeedView({
  kind,
  file,
  caption,
  detector,
  resetKey,
  stageKey,
  onStage,
  onStats,
  onAlert,
  onError,
}: {
  kind: FeedKind;
  file: File | null;
  caption: string;
  detector: Detector | null;
  resetKey: number;
  stageKey: number;
  onStage: (stage: RuleStage) => void;
  onStats: (stats: FeedStats) => void;
  onAlert: (alert: FeedAlert) => void;
  onError: (message: string) => void;
}) {
  const srcCanvas = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const tracker = useRef(new Tracker());
  const rule = useRef(new CrashRule());
  const sim = useRef<SimTraffic | null>(null);
  const [size, setSize] = useState<[number, number]>([SIM_W, SIM_H]);
  const [live, setLive] = useState(false);
  const cb = useLatest({ onStage, onStats, onAlert, onError, caption });

  // operator dismissed or confirmed an alert: start watching again
  useEffect(() => {
    tracker.current.reset();
    rule.current.reset();
    sim.current?.reset();
    cb.current.onStage('watching');
  }, [resetKey, cb]);

  useEffect(() => {
    if (stageKey === 0) return;
    // no clean spot in the lane this instant (rare): try again as the traffic moves on
    let tries = 0;
    let id: ReturnType<typeof setTimeout> | undefined;
    const attempt = () => {
      const s = sim.current;
      if (!s || s.stageCrash() || s.crashed || ++tries >= 20) return;
      id = setTimeout(attempt, 250);
    };
    attempt();
    return () => clearTimeout(id);
  }, [stageKey]);

  useEffect(() => {
    const needsModel = kind !== 'sim';
    if (needsModel && !detector) return;
    if (kind === 'file' && !file) return;

    let alive = true;
    let raf = 0;
    let stream: MediaStream | null = null;
    let url: string | null = null;
    let busy = false;
    let tracks: Track[] = [];
    let lastStage: RuleStage = 'watching';
    let frames = 0;
    let msSum = 0;
    let statsAt = performance.now();
    const tr = tracker.current;
    const rl = rule.current;
    tr.reset();
    rl.reset();
    cb.current.onStage('watching');

    const source = (): HTMLCanvasElement | HTMLVideoElement => (kind === 'sim' ? srcCanvas.current! : video.current!);

    const process = (boxes: Box[], ms: number) => {
      const t = performance.now() / 1000;
      tracks = tr.update(boxes, t);
      const alert = rl.update(tracks, t);
      frames++;
      msSum += ms;
      if (rl.stage !== lastStage) {
        lastStage = rl.stage;
        cb.current.onStage(rl.stage);
      }
      if (alert) {
        draw();
        cb.current.onAlert({ ...alert, snapshot: snapshot(source(), overlay.current!) });
      }
      const now = performance.now();
      if (now - statsAt >= 1000) {
        cb.current.onStats({
          fps: Math.round((frames * 1000) / (now - statsAt)),
          ms: Math.round(msSum / Math.max(1, frames)),
          vehicles: tracks.filter((x) => x.vehicle).length,
          people: tracks.filter((x) => x.label === 'person').length,
        });
        frames = 0;
        msSum = 0;
        statsAt = now;
      }
    };

    const draw = () => {
      const o = overlay.current;
      if (!o) return;
      const ctx = o.getContext('2d')!;
      ctx.clearRect(0, 0, o.width, o.height);
      const k = o.width / 960;
      const tNow = performance.now() / 1000;
      ctx.lineWidth = 2.5 * k;
      ctx.font = `600 ${Math.round(13 * k)}px ui-monospace, monospace`;
      const watched = rl.involved;
      for (const x of tracks) {
        if (tNow - x.lastSeen > 0.3) continue;
        const color = watched.has(x.id)
          ? rl.stage === 'alert'
            ? '#ff5a6a'
            : '#ffb020'
          : x.label === 'person'
            ? '#34d399'
            : x.speed > rl.opts.moving
              ? '#2dd4ef'
              : '#9aa8c4';
        const b = x.box;
        ctx.strokeStyle = color;
        ctx.strokeRect(b.x, b.y, b.w, b.h);
        const text = `${x.label} #${x.id} · ${x.speed.toFixed(1)}/s`;
        const tw = ctx.measureText(text).width + 8 * k;
        ctx.fillStyle = color;
        ctx.fillRect(b.x, b.y - 18 * k, tw, 18 * k);
        ctx.fillStyle = '#05080f';
        ctx.fillText(text, b.x + 4 * k, b.y - 5 * k);
      }
    };

    async function start() {
      try {
        if (kind === 'sim') {
          const c = srcCanvas.current!;
          c.width = SIM_W;
          c.height = SIM_H;
          overlay.current!.width = SIM_W;
          overlay.current!.height = SIM_H;
          setSize([SIM_W, SIM_H]);
          const traffic = new SimTraffic();
          sim.current = traffic;
          const ctx = c.getContext('2d')!;
          let prev = performance.now();
          let lastDetect = 0;
          const loop = (now: number) => {
            if (!alive) return;
            traffic.step(Math.min(0.05, (now - prev) / 1000));
            prev = now;
            traffic.draw(ctx, cb.current.caption);
            if (now - lastDetect >= SIM_EVERY_MS) {
              lastDetect = now;
              const t0 = performance.now();
              process(traffic.detections(), performance.now() - t0);
            }
            draw();
            raf = requestAnimationFrame(loop);
          };
          setLive(true);
          raf = requestAnimationFrame(loop);
          return;
        }

        sim.current = null;
        const v = video.current!;
        if (kind === 'webcam') {
          stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 960 }, facingMode: 'environment' }, audio: false });
          if (!alive) return stream.getTracks().forEach((t) => t.stop());
          v.srcObject = stream;
        } else {
          url = URL.createObjectURL(file!);
          v.src = url;
          v.loop = true;
        }
        v.muted = true;
        await v.play();
        if (!alive) return;
        const w = v.videoWidth || 960;
        const h = v.videoHeight || 540;
        overlay.current!.width = w;
        overlay.current!.height = h;
        setSize([w, h]);
        setLive(true);
        const loop = () => {
          if (!alive) return;
          if (!busy && v.readyState >= 2) {
            busy = true;
            const t0 = performance.now();
            detector!
              .detect(v)
              .then((boxes) => alive && process(boxes, performance.now() - t0))
              .catch((e: unknown) => alive && cb.current.onError(e instanceof Error ? e.message : 'The model failed on this frame'))
              .finally(() => {
                busy = false;
              });
          }
          draw();
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch (e) {
        if (!alive) return;
        const msg = e instanceof DOMException && e.name === 'NotAllowedError' ? 'Camera permission was refused.' : e instanceof Error ? e.message : 'Could not start the feed';
        cb.current.onError(msg);
      }
    }

    void start();
    return () => {
      alive = false;
      setLive(false);
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      const v = video.current;
      if (v) {
        v.pause();
        v.srcObject = null;
        v.removeAttribute('src');
      }
      if (url) URL.revokeObjectURL(url);
    };
  }, [kind, file, detector, cb]);

  return (
    <div className="relative w-full overflow-hidden rounded-[14px] border border-line bg-[#05080f]" style={{ aspectRatio: `${size[0]} / ${size[1]}` }}>
      {kind === 'sim' ? <canvas ref={srcCanvas} className={layer} /> : <video ref={video} className={layer} playsInline muted />}
      <canvas ref={overlay} className={layer} />
      {live && (
        <span className="absolute top-2 right-2 inline-flex items-center gap-1.5 rounded-lg bg-[rgba(5,8,15,0.7)] px-[9px] py-1 font-mono text-[11px] font-bold leading-[normal] text-red sm:top-3 sm:right-3">
          <i className="size-2 animate-blink rounded-full bg-red" /> LIVE · not recorded
        </span>
      )}
      {!live && (
        <div className="absolute inset-0 grid place-items-center p-5 text-center text-[14px] text-muted">
          {kind === 'file' && !file ? 'Choose a video file to play it through the model.' : kind !== 'sim' && !detector ? 'Waiting for the model…' : 'Starting…'}
        </div>
      )}
    </div>
  );
}

function snapshot(src: HTMLCanvasElement | HTMLVideoElement, over: HTMLCanvasElement): string {
  const c = document.createElement('canvas');
  c.width = over.width;
  c.height = over.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  ctx.drawImage(over, 0, 0);
  return c.toDataURL('image/jpeg', 0.7);
}
