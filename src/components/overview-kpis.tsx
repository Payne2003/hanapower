import type { ReactNode } from "react";
import { RollNumber } from "@/components/roll-number";

type Stat = { icon: ReactNode; label: string; value: ReactNode; note: string };

/** Khối tổng quan theo bản mẫu: vòng tròn nổi ở trái (chỉ số chính) và các dòng chỉ số nổi ở phải. */
export function OverviewKpis({ label, value, comparison, stats, ariaLabel }: { label: string; value: ReactNode; comparison: ReactNode; stats: Stat[]; ariaLabel: string }) {
  return (
    <section className="overview-kpis" aria-label={ariaLabel}>
      <div className="overview-total">
        <div className="overview-dial">
          <span>{label}</span>
          <strong><RollNumber value={value} /></strong>
        </div>
        <p className="overview-comparison">{comparison}</p>
      </div>
      <dl className="overview-stats">
        {stats.map((s) => (
          <div key={s.label} className="overview-stat">
            <dt><span className="metric-icon" aria-hidden>{s.icon}</span>{s.label}</dt>
            <dd><strong><RollNumber value={s.value} /></strong><small>{s.note}</small></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
