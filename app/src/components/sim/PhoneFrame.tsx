'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import s from './sim.module.css';

/** Width the phone screens are designed for. Narrower frames show them scaled down. */
const PHONE_W = 390;

/**
 * A real phone screen of the app, running live inside a small device frame. It is the same
 * page a phone would open, so whatever you tap here really happens. The page is laid out at
 * phone width and scaled to fit, so it looks the way it does on a phone.
 */
export function PhoneFrame({
  src,
  title,
  caption,
  tone = 'cyan',
  height = 640,
}: {
  src: string | null;
  title: string;
  caption?: ReactNode;
  tone?: 'cyan' | 'amber' | 'green' | 'blue';
  height?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: PHONE_W, h: height - 16 });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scale = Math.min(1, size.w / PHONE_W);
  return (
    <figure className={`${s.frameWrap} tone-${tone}`}>
      <figcaption className={s.frameHead}>
        <strong>{title}</strong>
        {src && (
          <a href={src} target="_blank" rel="noreferrer" className={s.frameOpen} title="Open in its own tab, or on a phone">
            Open ↗
          </a>
        )}
      </figcaption>
      <div className={s.device} style={{ height }}>
        <div ref={box} className={s.viewport}>
          {src ? (
            <iframe
              key={src}
              src={src}
              title={title}
              className={s.screen}
              loading="lazy"
              style={{ width: PHONE_W, height: size.h / scale, transform: `scale(${scale})` }}
            />
          ) : (
            <div className={s.screenEmpty}>{caption ?? 'Nothing to show yet'}</div>
          )}
        </div>
      </div>
      {src && caption && <p className={s.frameNote}>{caption}</p>}
    </figure>
  );
}
