'use client';

import { useState } from 'react';
import { Card, Pill, Ring } from '@/components/ui';
import { CAP_LABEL, CASE_STATUS, SEVERITY, mins, mmss, where } from '@/lib/format';
import type { Ambulance, Case } from '@/lib/types';

const GET_READY = ['Trauma team called', 'CT room free', 'Blood ready (O negative)', 'ICU bed made up'];

/** Small uppercase label above the crew notes and the get-ready list. */
const SECTION_LABEL = 'muted text-xs font-bold tracking-[0.06em]';

/** A patient coming here: arrival countdown, crew notes, a get-ready list. */
export function Incoming({ c, amb, now }: { c: Case; amb: Ambulance | undefined; now: number }) {
  const [done, setDone] = useState<Record<string, boolean>>({});
  const driving = c.status === 'to_hospital' && amb?.eta_s != null;
  const st = CASE_STATUS[c.status];
  const sev = SEVERITY[c.severity];
  return (
    <Card title={`Incoming · ${c.id}`} action={<Pill tone={st.tone}>{st.label}</Pill>}>
      <div className="grid grid-cols-1 gap-3">
        <div className="flex items-center gap-4">
          <Ring
            value={driving ? amb!.eta_s! : c.eta_hospital_s ?? 0}
            total={c.eta_hospital_s ?? 1}
            size={96}
            stroke={8}
            tone="green"
            label={driving ? mmss(amb!.eta_s) : '–'}
            sub={driving ? 'to arrive' : 'not moving yet'}
          />
          <div className="min-w-0">
            <Pill tone={sev.tone} dot>
              {sev.label}
            </Pill>
            <p className="muted mt-1.5 text-[13px]">{where(c.km, c.direction)}</p>
            <p className="muted text-[13px]">
              {c.ambulance_id ?? 'Ambulance being found'} · drive about {mins(c.eta_hospital_s)}
            </p>
            {c.needs.length > 0 && <p className="mt-1.5 text-[13px]">Needs: {c.needs.map((n) => CAP_LABEL[n] ?? n).join(', ')}</p>}
          </div>
        </div>
        <div>
          <div className={`${SECTION_LABEL} mb-1.5`}>CREW NOTES</div>
          {c.notes.length ? (
            <div className="flex flex-wrap gap-1.5">
              {c.notes.map((n) => (
                <Pill key={n} tone="cyan">
                  {n}
                </Pill>
              ))}
            </div>
          ) : (
            <p className="muted text-[13px]">None yet. They appear here as the crew taps them.</p>
          )}
        </div>
        <div className="grid grid-cols-1 gap-1.5">
          <div className={SECTION_LABEL}>GET READY</div>
          {GET_READY.map((g) => (
            <label
              key={g}
              className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-[10px] border border-line bg-bg-2 px-3 py-[9px] text-[13.5px]"
            >
              <input
                type="checkbox"
                className="size-[18px] shrink-0 accent-green"
                checked={Boolean(done[g])}
                onChange={(e) => setDone({ ...done, [g]: e.target.checked })}
              />
              <span className={done[g] ? 'text-muted line-through' : ''}>{g}</span>
            </label>
          ))}
        </div>
      </div>
    </Card>
  );
}
