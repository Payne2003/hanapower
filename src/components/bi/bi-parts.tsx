import Link from "next/link";
import { Info } from "lucide-react";
import { kpiText, vnd, type KpiDef } from "@/lib/sales-ui";
import { cn } from "@/lib/utils";

/** Thẻ chỉ số điều hành: giá trị kỳ này, kỳ so sánh và chênh lệch %; tooltip nêu công thức / nguồn / kỳ / quyền / loại trừ (Metric Registry). */
export function BiKpi({ k, cur, prev, inverse, note }: { k: KpiDef; cur: number | null | undefined; prev?: number | null; inverse?: boolean; note?: string }) {
  const d = cur !== null && cur !== undefined && prev !== null && prev !== undefined && Number(prev) !== 0 ? ((Number(cur) - Number(prev)) / Math.abs(Number(prev))) * 100 : null;
  const good = d === null ? null : inverse ? d <= 0 : d >= 0;
  return (
    <li className="group relative" data-testid={`bi-card-${k.key}`}>
      <div className="flex h-full flex-col gap-1 rounded-xl border bg-card p-3.5 shadow-[var(--shadow-card)]">
        <span className="pr-5 text-xs font-medium text-muted-foreground">{k.label}</span>
        <span className="text-xl font-semibold tabular-nums tracking-tight sm:text-2xl" data-testid={`bi-kpi-${k.key}`}>{kpiText(k, cur ?? null, vnd)}</span>
        {prev !== undefined ? <span className="text-xs" data-testid={`bi-delta-${k.key}`}>
          {d === null ? <span className="text-muted-foreground">{prev === null || prev === undefined ? "Chưa có dữ liệu kỳ so sánh" : Number(prev) === 0 ? "Kỳ so sánh = 0 — không tính %" : ""}</span> : <span className={cn("font-medium", good ? "text-emerald-700" : "text-red-700")}>{d >= 0 ? "▲" : "▼"} {Math.abs(Math.round(d * 10) / 10)}%</span>}
          <span className="text-muted-foreground"> · kỳ so sánh: {kpiText(k, prev ?? null, vnd)}</span></span> : <span className="text-xs text-muted-foreground">{note ?? k.period}</span>}
      </div>
      <span className="absolute right-2 top-2 text-muted-foreground" tabIndex={0} aria-label={`Giải thích ${k.label}`}><Info className="size-3.5" aria-hidden /></span>
      <div role="tooltip" data-testid={`bi-tip-${k.key}`} className="pointer-events-none absolute right-0 top-8 z-20 hidden w-72 rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-[var(--shadow-pop)] group-hover:block group-focus-within:block">
        <p className="font-semibold">{k.label}</p><p className="mt-1">{k.definition}</p><p className="mt-1"><span className="text-muted-foreground">Công thức: </span>{k.formula}</p><p className="mt-1"><span className="text-muted-foreground">Nguồn: </span>{k.source}</p>
        <p className="mt-1"><span className="text-muted-foreground">Thời gian: </span>{k.period}</p>{k.exclusions ? <p className="mt-1"><span className="text-muted-foreground">Loại trừ: </span>{k.exclusions}</p> : null}
        {k.permission ? <p className="mt-1"><span className="text-muted-foreground">Quyền: </span>{k.permission}</p> : null}</div>
    </li>
  );
}

export function PeriodBar({ base, period, compare, from, to }: { base: string; period: string; compare: string; from?: string; to?: string }) {
  const L = [["month", "Tháng này"], ["last_month", "Tháng trước"], ["quarter", "Quý này"], ["last_quarter", "Quý trước"], ["year", "Năm nay"], ["last_year", "Năm trước"]] as const;
  const href = (p: string, c = compare) => `${base}${base.includes("?") ? "&" : "?"}ky=${p}&sosanh=${c}`;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="period-bar">
      <nav aria-label="Kỳ báo cáo" className="flex flex-wrap gap-1 rounded-lg border bg-card p-0.5 text-sm">{L.map(([k, l]) => <Link key={k} href={href(k)} aria-current={period === k ? "page" : undefined} data-testid={`period-${k}`} className={cn("rounded-md px-3 py-1.5", period === k ? "bg-primary-soft font-medium text-primary" : "text-muted-foreground hover:text-foreground")}>{l}</Link>)}</nav>
      <nav aria-label="Kiểu so sánh" className="flex rounded-lg border bg-card p-0.5 text-sm">{[["prev", "So với kỳ trước"], ["yoy", "So với cùng kỳ năm trước"]].map(([k, l]) => <Link key={k} href={href(period, k!)} aria-current={compare === k ? "page" : undefined} data-testid={`compare-${k}`} className={cn("rounded-md px-3 py-1.5", compare === k ? "bg-primary-soft font-medium text-primary" : "text-muted-foreground hover:text-foreground")}>{l}</Link>)}</nav>
      <form action={base.split("?")[0]} className="flex flex-wrap items-center gap-1.5 text-sm"><input type="hidden" name="tab" value={new URLSearchParams(base.split("?")[1] ?? "").get("tab") ?? "tong-quan"} /><input type="hidden" name="ky" value="custom" /><input type="hidden" name="sosanh" value={compare} />
        <label className="sr-only" htmlFor="bi-from">Từ ngày</label><input id="bi-from" type="date" name="tu" defaultValue={period === "custom" ? from : ""} className="h-9 rounded-lg border bg-card px-2" required />
        <label className="sr-only" htmlFor="bi-to">Đến ngày</label><input id="bi-to" type="date" name="den" defaultValue={period === "custom" ? to : ""} className="h-9 rounded-lg border bg-card px-2" required />
        <button className="h-9 rounded-lg border bg-card px-3 font-medium hover:bg-muted" data-testid="period-custom">Áp dụng</button></form>
    </div>
  );
}
export const Section = ({ title, hint, children, testId }: { title: string; hint?: string; children: React.ReactNode; testId?: string }) => (
  <section className="rounded-xl border bg-card p-4" data-testid={testId}><h2 className="text-sm font-semibold">{title}</h2>{hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}<div className="mt-3">{children}</div></section>
);
export const Th = ({ children, right }: { children?: React.ReactNode; right?: boolean }) => <th className={cn("px-3 py-2 text-xs font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap", right ? "text-right" : "text-left")}>{children}</th>;
export const Td = ({ children, right, strong }: { children?: React.ReactNode; right?: boolean; strong?: boolean }) => <td className={cn("px-3 py-2", right && "text-right tabular-nums", strong && "font-medium")}>{children}</td>;
