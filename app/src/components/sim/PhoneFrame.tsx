'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { toneClass } from '@/components/dash/styles';
import { cx } from '@/lib/cx';
import { useSessionId, withSession } from '@/lib/session';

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
  // the frame shares this browser's demo world; "Open" carries its id, so it also works on a phone
  const sid = useSessionId();

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scale = Math.min(1, size.w / PHONE_W);
  return (
    // never wider than the phone design plus the bezel, so a wide box does not show an empty strip
    <figure className={cx('mx-auto grid w-full max-w-[406px] min-w-0 gap-2', toneClass[tone])}>
      <figcaption className="flex items-center justify-between gap-2 text-[13px]">
        <strong className="inline-flex min-w-0 items-center gap-2 font-display text-tone before:size-2 before:shrink-0 before:rounded-full before:bg-tone before:shadow-[0_0_10px_var(--tone)] before:content-['']">
          {title}
        </strong>
        {src && (
          <a
            href={withSession(src, sid)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-10 shrink-0 items-center text-xs text-muted hover:text-text lg:min-h-0"
            title="Open in its own tab, or on a phone"
          >
            Open ↗
          </a>
        )}
      </figcaption>
      <div
        className="relative rounded-[30px] border border-line-2 bg-[#060a14] p-2 shadow-[0_0_0_1px_rgba(0,0,0,0.6),0_0_26px_-6px_var(--tone),0_30px_60px_-30px_rgba(0,0,0,0.9)]"
        style={{ height }}
      >
        <div ref={box} className="relative size-full min-w-0 overflow-hidden rounded-[23px] bg-bg">
          {src ? (
            <iframe
              key={src}
              src={src}
              title={title}
              className="absolute top-0 left-0 block origin-top-left border-0 bg-bg"
              loading="lazy"
              style={{ width: PHONE_W, height: size.h / scale, transform: `scale(${scale})` }}
            />
          ) : (
            <div className="grid size-full place-items-center p-6 text-center text-[13px] text-muted">{caption ?? 'Nothing to show yet'}</div>
          )}
        </div>
      </div>
      {src && caption && <p className="text-xs leading-[1.45] text-muted">{caption}</p>}
    </figure>
  );
}
