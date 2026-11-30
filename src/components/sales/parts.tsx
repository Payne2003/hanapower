import Link from "next/link";
import { Filter, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { kpiText, vnd, type FilterDef, type KpiDef, type ListCfg } from "@/lib/sales-ui";
import { listParams, type ListQuery } from "@/lib/sales-list";

const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap";
const fld = "h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm";

/** Thẻ KPI: số lấy từ CSDL; tooltip nêu công thức, kỳ, nguồn, quyền và phần loại trừ (Metric Registry); bấm để lọc danh sách (drill-down). */
export function SalesKpiStrip({ shown, kpis, data, q, cfg, tid }: { shown: string[]; kpis: KpiDef[]; data: Record<string, unknown>; q: ListQuery; cfg: ListCfg; tid: string }) {
  const list = shown.map((s) => kpis.find((k) => k.key === s)).filter((k): k is KpiDef => Boolean(k) && (!k!.permission || data.cost_ok !== false || k!.permission !== cfg.costPerm));
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6" data-testid={tid} aria-label="Chỉ số">
      {list.map((k) => {
        const href = k.link !== undefined ? `${cfg.path}${listParams({ view: k.link === "all" ? "" : k.link }, {}, cfg) || "?loc="}` : null;
        const active = k.link !== undefined && k.link !== "all" && q.view === k.link && !q.q;
        const body = (
          <div className={cn("flex h-full flex-col gap-1 rounded-xl border bg-card p-3.5 shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-pop)]", active && "border-primary ring-1 ring-primary")}>
            <span className="pr-5 text-xs font-medium text-muted-foreground">{k.label}</span>
            <span className="text-xl font-semibold tabular-nums tracking-tight sm:text-2xl" data-testid={`kpi-${k.key}`}>{kpiText(k, data[k.key], vnd)}</span>
            <span className="text-xs text-muted-foreground">{k.period}</span>
          </div>
        );
        return (
          <li key={k.code} className="group relative">
            {href ? <Link href={href} className="block h-full rounded-xl" data-testid={`kpi-link-${k.key}`} aria-label={`${k.label}: ${kpiText(k, data[k.key], vnd)}. Bấm để xem danh sách tương ứng`}>{body}</Link> : <div data-testid={`kpi-link-${k.key}`}>{body}</div>}
            <span className="absolute right-2 top-2 text-muted-foreground" tabIndex={0} aria-label={`Giải thích ${k.label}`}><Info className="size-3.5" aria-hidden /></span>
            <div role="tooltip" data-testid={`kpi-tip-${k.key}`} className="pointer-events-none absolute right-0 top-8 z-20 hidden w-72 rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-[var(--shadow-pop)] group-focus-within:block group-hover:block">
              <p className="font-semibold">{k.label}</p><p className="mt-1">{k.definition}</p>
              <p className="mt-1"><span className="text-muted-foreground">Công thức: </span>{k.formula}</p><p className="mt-1"><span className="text-muted-foreground">Thời gian: </span>{k.period}</p><p className="mt-1"><span className="text-muted-foreground">Nguồn: </span>{k.source}</p>
              {k.exclusions ? <p className="mt-1"><span className="text-muted-foreground">Loại trừ: </span>{k.exclusions}</p> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function SalesQuickViews({ q, counts, cfg }: { q: ListQuery; counts: Record<string, number>; cfg: ListCfg }) {
  return (
    <nav aria-label="Góc nhìn nhanh" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" data-testid="quick-views">
      {cfg.quick.map((v) => {
        const on = q.view === v.key;
        return (
          <Link key={v.key || "all"} href={`${cfg.path}${listParams({ ...q, view: v.key, page: 1 }, {}, cfg) || "?loc="}`} aria-current={on ? "true" : undefined} data-testid={`qv-${v.key || "all"}`}
            className={cn("inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm", on ? "border-primary bg-primary-soft font-medium text-primary" : "bg-card hover:bg-muted")}>
            {v.label}<span className="tabular-nums text-muted-foreground" data-testid={`qv-count-${v.key || "all"}`}>{counts[v.key || "all"] ?? 0}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** Bộ lọc nâng cao dùng chung: GET form (giữ nguyên truy vấn, kết hợp AND / OR); mọi điều kiện kiểm tra lại ở CSDL. */
export function SalesFilterPanel({ q, cfg, filters, activeCount }: { q: ListQuery; cfg: ListCfg; filters: FilterDef[]; activeCount: number }) {
  return (
    <details className="group rounded-xl border bg-card" data-testid="filter-panel" open={activeCount > 0 ? undefined : undefined}>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 text-sm font-medium [&::-webkit-details-marker]:hidden"><Filter className="size-4" aria-hidden />Bộ lọc nâng cao{activeCount ? <span className={cn(chip, "bg-primary-soft text-primary")} data-testid="filter-active-count">{activeCount} điều kiện</span> : null}</summary>
      <form method="get" action={cfg.path} className="grid gap-3 border-t p-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {q.q ? <input type="hidden" name="q" value={q.q} /> : null}{q.view ? <input type="hidden" name="loc" value={q.view} /> : null}{q.colsExplicit ? <input type="hidden" name="cot" value={q.cols.join(",")} /> : null}
        {filters.map((d) => (
          <label key={d.name} className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">{d.label}
            {d.type === "select" ? <select name={`f_${d.name}`} defaultValue={q.f[d.name] ?? ""} className={cn(fld, "select-chevron pr-7")}><option value="">Tất cả</option>{d.options?.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              : d.type === "multi" ? <select name={`f_${d.name}`} defaultValue={q.f[d.name]?.split(",")[0] ?? ""} className={cn(fld, "select-chevron pr-7")}><option value="">Tất cả</option>{d.options?.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              : <input name={`f_${d.name}`} type={d.type === "date" ? "date" : "text"} inputMode={d.type === "number" ? "numeric" : undefined} defaultValue={q.f[d.name] ?? ""} className={fld} />}
          </label>
        ))}
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Kết hợp điều kiện<select name="kq" defaultValue={q.mode} className={cn(fld, "select-chevron pr-7")} data-testid="filter-mode"><option value="and">Tất cả điều kiện (AND)</option><option value="or">Một trong các điều kiện (OR)</option></select></label>
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4"><button type="submit" className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover" data-testid="filter-apply">Áp dụng</button>
          <Link href={`${cfg.path}?loc=`} className="inline-flex h-9 items-center rounded-lg border bg-card px-3 text-sm hover:bg-muted" data-testid="filter-clear">Xóa bộ lọc</Link></div>
      </form>
    </details>
  );
}
