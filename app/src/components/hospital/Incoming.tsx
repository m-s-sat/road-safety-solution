'use client';

import { useState } from 'react';
import { Card, Pill, Ring } from '@/components/ui';
import { CAP_LABEL, CASE_STATUS, SEVERITY, mins, mmss, where } from '@/lib/format';
import type { Ambulance, Case } from '@/lib/types';
import s from './hospital.module.css';

const GET_READY = ['Trauma team called', 'CT room free', 'Blood ready (O negative)', 'ICU bed made up'];

/** A patient coming here: arrival countdown, crew notes, a get-ready list. */
export function Incoming({ c, amb, now }: { c: Case; amb: Ambulance | undefined; now: number }) {
  const [done, setDone] = useState<Record<string, boolean>>({});
  const driving = c.status === 'to_hospital' && amb?.eta_s != null;
  const st = CASE_STATUS[c.status];
  const sev = SEVERITY[c.severity];
  return (
    <Card title={`Incoming · ${c.id}`} action={<Pill tone={st.tone}>{st.label}</Pill>}>
      <div className={s.incoming}>
        <div className={s.incomingTop}>
          <Ring
            value={driving ? amb!.eta_s! : c.eta_hospital_s ?? 0}
            total={c.eta_hospital_s ?? 1}
            size={96}
            stroke={8}
            tone="green"
            label={driving ? mmss(amb!.eta_s) : '–'}
            sub={driving ? 'to arrive' : 'not moving yet'}
          />
          <div>
            <Pill tone={sev.tone} dot>
              {sev.label}
            </Pill>
            <p className="muted" style={{ fontSize: 13, marginTop: 6 }}>
              {where(c.km, c.direction)}
            </p>
            <p className="muted" style={{ fontSize: 13 }}>
              {c.ambulance_id ?? 'Ambulance being found'} · drive about {mins(c.eta_hospital_s)}
            </p>
            {c.needs.length > 0 && (
              <p style={{ fontSize: 13, marginTop: 6 }}>Needs: {c.needs.map((n) => CAP_LABEL[n] ?? n).join(', ')}</p>
            )}
          </div>
        </div>
        <div>
          <div className="muted" style={{ fontSize: 12, fontWeight: 700, letterSpacing: '.06em', marginBottom: 6 }}>
            CREW NOTES
          </div>
          {c.notes.length ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {c.notes.map((n) => (
                <Pill key={n} tone="cyan">
                  {n}
                </Pill>
              ))}
            </div>
          ) : (
            <p className="muted" style={{ fontSize: 13 }}>
              None yet. They appear here as the crew taps them.
            </p>
          )}
        </div>
        <div style={{ display: 'grid', gap: 6 }}>
          <div className="muted" style={{ fontSize: 12, fontWeight: 700, letterSpacing: '.06em' }}>
            GET READY
          </div>
          {GET_READY.map((g) => (
            <label key={g} className={s.check}>
              <input type="checkbox" checked={Boolean(done[g])} onChange={(e) => setDone({ ...done, [g]: e.target.checked })} />
              <span className={done[g] ? s.checkDone : ''}>{g}</span>
            </label>
          ))}
        </div>
      </div>
    </Card>
  );
}
