import { Card, Empty, Pill } from '@/components/ui';
import { CASE_STATUS, SEVERITY, clock, mmss } from '@/lib/format';
import type { Case, Hospital } from '@/lib/types';
import { CaseKind } from '@/components/sim/SimControls';
import s from './control.module.css';

export function CasesTable({
  cases,
  hospitals,
  selectedId,
  onSelect,
  now,
}: {
  cases: Case[];
  hospitals: Record<string, Hospital>;
  selectedId?: string | null;
  onSelect: (id: string) => void;
  now: number;
}) {
  return (
    <Card title={`Cases · ${cases.filter((c) => c.status !== 'closed').length} open`}>
      {cases.length === 0 ? (
        <Empty>No cases yet.</Empty>
      ) : (
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>Case</th>
                <th>Time</th>
                <th>Where</th>
                <th>Severity</th>
                <th>Ambulance</th>
                <th>Hospital</th>
                <th>Status</th>
                <th>Elapsed</th>
              </tr>
            </thead>
            <tbody>
              {cases.map((c) => {
                const end = c.milestones.at_hospital ?? now;
                return (
                  <tr key={c.id} className={c.id === selectedId ? s.trOn : ''} onClick={() => onSelect(c.id)}>
                    <td className="mono">
                      {c.id} <CaseKind c={c} small />
                    </td>
                    <td className="mono muted">{clock(c.created_at)}</td>
                    <td>{c.km != null ? `km ${c.km.toFixed(1)} ${c.direction ?? ''}` : 'off highway'}</td>
                    <td>
                      <Pill tone={SEVERITY[c.severity].tone}>{SEVERITY[c.severity].label}</Pill>
                    </td>
                    <td className="mono">{c.ambulance_id ?? <span className="muted">finding…</span>}</td>
                    <td>{c.hospital_id ? hospitals[c.hospital_id]?.name ?? c.hospital_id : <span className="muted">finding…</span>}</td>
                    <td>
                      <Pill tone={CASE_STATUS[c.status].tone}>{CASE_STATUS[c.status].label}</Pill>
                    </td>
                    <td className="mono">{mmss(end - c.created_at)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
