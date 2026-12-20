'use client';

import { useState } from 'react';
import { cx } from '@/lib/cx';
import { startFreshSession, useSessionId, withSession } from '@/lib/session';

/**
 * This browser's private demo world: nobody else sees its cases. To play a role on a phone
 * (driver, hospital desk, person nearby) in the same demo, open the copied link there.
 */
export function SessionShare({ className }: { className?: string }) {
  const sid = useSessionId();
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  if (!sid) return null;
  const link = `${window.location.origin}${withSession('/demo', sid)}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link); // needs https or localhost
      setCopied('yes');
    } catch {
      setCopied('no'); // the link is shown below to copy by hand
    }
  };

  return (
    <div className={cx('grid gap-2 rounded-[10px] border border-line bg-panel-2/60 px-2.5 py-2.5 text-[12.5px] leading-[1.45]', className)}>
      <p className="text-muted">
        <b className="text-text">Your private demo.</b> Only screens with your link see its cases. To play a role on a
        phone, open the link there.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={copy}
          className="rounded-lg border border-line-2 bg-panel px-2.5 py-1.5 font-semibold hover:border-cyan hover:text-cyan"
        >
          {copied === 'yes' ? 'Link copied ✓' : 'Copy phone link'}
        </button>
        <button
          type="button"
          onClick={() => {
            if (window.confirm('Start a new, empty demo? This one stays reachable only through its link.')) startFreshSession();
          }}
          className="rounded-lg px-2 py-1.5 text-muted hover:text-text"
        >
          Start over
        </button>
        <code className="font-mono text-[11px] text-dim" title="Your demo's code">
          {sid.slice(0, 6)}
        </code>
      </div>
      {copied === 'no' && <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="w-full rounded-md bg-bg px-2 py-1 font-mono text-[11px]" />}
    </div>
  );
}
