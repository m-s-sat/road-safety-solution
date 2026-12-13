import { Card, Empty, Pill } from '@/components/ui';
import { cx } from '@/lib/cx';
import { CASE_STATUS, SEVERITY, clock, mmss } from '@/lib/format';
import type { Case, Hospital } from '@/lib/types';
import { CaseKind } from '@/components/sim/SimControls';

const th = 'border-b border-line px-2.5 py-2 text-left text-[11.5px] font-bold tracking-[0.05em] whitespace-nowrap text-dim uppercase';
const td = 'border-b border-line/60 p-2.5';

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
        // the table keeps its width and scrolls sideways inside the card on small screens
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-[13.5px]">
            <thead>
              <tr>
                <th className={th}>Case</th>
                <th className={th}>Time</th>
                <th className={th}>Where</th>
                <th className={th}>Severity</th>
                <th className={th}>Ambulance</th>
                <th className={th}>Hospital</th>
                <th className={th}>Status</th>
                <th className={th}>Elapsed</th>
              </tr>
            </thead>
            <tbody>
              {cases.map((c) => {
                const end = c.milestones.at_hospital ?? now;
                return (
                  <tr
                    key={c.id}
                    className={cx(
                      // a new case fades in as it arrives
                      'animate-fade-in cursor-pointer transition-colors duration-[120ms]',
                      c.id === selectedId ? 'bg-(--amber-soft)' : 'hover:bg-[rgba(255,255,255,0.025)]',
                    )}
                    onClick={() => onSelect(c.id)}
                  >
                    <td className={cx(td, 'mono whitespace-nowrap')}>
                      {c.id} <CaseKind c={c} small />
                    </td>
                    <td className={cx(td, 'mono muted')}>{clock(c.created_at)}</td>
                    <td className={td}>{c.km != null ? `km ${c.km.toFixed(1)} ${c.direction ?? ''}` : 'off highway'}</td>
                    <td className={td}>
                      <Pill tone={SEVERITY[c.severity].tone}>{SEVERITY[c.severity].label}</Pill>
                    </td>
                    <td className={cx(td, 'mono')}>{c.ambulance_id ?? <span className="muted">finding…</span>}</td>
                    <td className={td}>{c.hospital_id ? hospitals[c.hospital_id]?.name ?? c.hospital_id : <span className="muted">finding…</span>}</td>
                    <td className={td}>
                      <Pill tone={CASE_STATUS[c.status].tone}>{CASE_STATUS[c.status].label}</Pill>
                    </td>
                    <td className={cx(td, 'mono')}>{mmss(end - c.created_at)}</td>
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
