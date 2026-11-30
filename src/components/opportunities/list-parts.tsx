import Link from "next/link";
import { Filter, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { vnd, FORECAST_CAT, HEALTH, KPIS, OPP_PRIORITY, OPP_TYPES, QUICK_VIEWS, type KpiDef, type OppKpis, type StageTotal } from "@/lib/opp-ui";
import { oppParams, type OppQuery } from "@/lib/opportunities";

const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap";

function kpiValue(k: KpiDef, d: OppKpis): string {
  const v = d[k.field];
  if (v === null || v === undefined) return k.kind === "count" ? "—" : "Chưa có dữ liệu";
  if (k.kind === "money") return vnd(Number(v), true);
  if (k.kind === "pct") return `${v}%`;
  if (k.kind === "days") return `${v} ngày`;
  if (k.kind === "ratio") return `${v}×`;
  return Number(v).toLocaleString("vi-VN");
}

/** Thẻ KPI: số lấy từ CSDL; tooltip nêu công thức, thời gian thống kê và nguồn dữ liệu; bấm để xem danh sách tương ứng (drill-down). */
export function KpiStrip({ shown, data, q }: { shown: string[]; data: OppKpis; q: OppQuery }) {
  const list = shown.map((s) => KPIS.find((k) => k.key === s)).filter((k): k is KpiDef => Boolean(k));
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6" data-testid="kpi-strip" aria-label="Chỉ số kinh doanh">
      {list.map((k) => {
        const href = k.link !== undefined ? `/co-hoi${oppParams({ view: k.link }) || "?loc="}` : k.to ? `/co-hoi${oppParams({ display: k.to as never })}` : null;
        const active = k.link !== undefined && q.view === k.link && !q.q;
        const body = (
          <div className={cn("flex h-full flex-col gap-1 rounded-xl border bg-card p-3.5 shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-pop)]", active && "border-primary ring-1 ring-primary")}>
            <span className="flex items-start justify-between gap-1 text-xs font-medium text-muted-foreground">{k.label}</span>
            <span className="text-xl font-semibold tabular-nums tracking-tight sm:text-2xl" data-testid={`kpi-${k.key}`}>{kpiValue(k, data)}</span>
            <span className="text-xs text-muted-foreground">{k.period}</span>
          </div>
        );
        return (
          <li key={k.key} className="group relative">
            {href ? <Link href={href} className="block h-full rounded-xl" data-testid={`kpi-link-${k.key}`} aria-label={`${k.label}: ${kpiValue(k, data)}. Bấm để xem danh sách tương ứng`}>{body}</Link> : <div data-testid={`kpi-link-${k.key}`}>{body}</div>}
            <span className="absolute right-2 top-2 text-muted-foreground" tabIndex={0} aria-label={`Giải thích ${k.label}`}><Info className="size-3.5" aria-hidden /></span>
            <div role="tooltip" data-testid={`kpi-tip-${k.key}`} className="pointer-events-none absolute right-0 top-8 z-20 hidden w-72 rounded-lg border bg-popover p-3 text-xs text-popover-foreground shadow-[var(--shadow-pop)] group-focus-within:block group-hover:block">
              <p className="font-semibold">{k.label}</p><p className="mt-1"><span className="text-muted-foreground">Công thức: </span>{k.formula}</p>
              <p className="mt-1"><span className="text-muted-foreground">Thời gian: </span>{k.period}</p><p className="mt-1"><span className="text-muted-foreground">Nguồn: </span>{k.source}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Biểu đồ Sales Pipeline: số cơ hội, giá trị và doanh thu kỳ vọng theo giai đoạn của quy trình (theo bộ lọc hiện tại); bấm cột để lọc theo giai đoạn. */
export function PipelineChart({ stages, q }: { stages: StageTotal[]; q: OppQuery }) {
  const open = stages.filter((s) => s.kind === "open" || s.kind === "hold");
  const max = Math.max(1, ...open.map((s) => Number(s.value)));
  if (open.every((s) => s.count === 0)) return null;
  return (
    <section className="rounded-xl border bg-card p-4 shadow-[var(--shadow-card)]" aria-label="Biểu đồ Sales Pipeline" data-testid="pipeline-chart">
      <h2 className="text-sm font-semibold">Sales Pipeline theo giai đoạn</h2>
      <ol className="mt-3 flex items-end gap-1.5 overflow-x-auto pb-1">
        {open.map((s) => (
          <li key={s.stage_id} className="flex min-w-16 flex-1 flex-col items-center gap-1 text-center">
            <span className="text-[11px] tabular-nums text-muted-foreground">{vnd(s.value, true)}</span>
            <Link href={`/co-hoi${oppParams({ ...q, stages: [s.stage_id], page: 1, display: "bang" }) || "?loc="}`} aria-label={`${s.name}: ${s.count} cơ hội, ${vnd(s.value, true)}`} data-testid="pipeline-bar" className="flex h-28 w-full items-end rounded-t hover:opacity-80">
              <span className="block w-full rounded-t" style={{ height: `${s.count ? Math.max(6, (Number(s.value) / max) * 100) : 0}%`, background: s.color }} />
            </Link>
            <span className="text-xs font-semibold tabular-nums">{s.count}</span>
            <span className="line-clamp-2 text-[11px] leading-tight text-muted-foreground">{s.name}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function QuickViewChips({ q, counts }: { q: OppQuery; counts: Record<string, number> }) {
  return (
    <nav aria-label="Góc nhìn nhanh" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" data-testid="quick-views">
      {QUICK_VIEWS.map((v) => {
        const n = v.key === "" ? counts.all : counts[v.key];
        const on = q.view === v.key;
        return (
          <Link key={v.key || "all"} href={`/co-hoi${oppParams({ ...q, view: v.key, page: 1 }) || "?loc="}`} aria-current={on ? "true" : undefined} data-testid={`qv-${v.key || "all"}`}
            className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-xs font-medium hover:bg-muted", on ? "border-primary bg-primary-soft text-primary" : "bg-card")}>
            {v.label}<span className="tabular-nums text-muted-foreground" data-testid={`qv-count-${v.key || "all"}`}>{n ?? 0}</span>
          </Link>
        );
      })}
    </nav>
  );
}

const sel = "select-chevron h-9 w-full rounded-lg border border-input bg-card px-2.5 pr-7 text-sm";
const inp = "h-9 w-full rounded-lg border border-input bg-card px-2.5 text-sm";
function F({ label, children }: { label: string; children: React.ReactNode }) { return <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">{label}{children}</label>; }
type Opt = [string, string];

/** Bộ lọc nâng cao: biểu mẫu GET (chạy không cần JavaScript), kết hợp AND / OR. */
export function FilterPanel({ q, people, accounts, industries, depts, sources, labels, stages, products, categories, costOk, activeCount }: {
  q: OppQuery; people: Opt[]; accounts: Opt[]; industries: Opt[]; depts: Opt[]; sources: Opt[]; labels: Opt[]; stages: Opt[]; products: Opt[]; categories: Opt[]; costOk: boolean; activeCount: number;
}) {
  return (
    <details className="group rounded-xl border bg-card" data-testid="filter-panel">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 text-sm font-medium [&::-webkit-details-marker]:hidden"><Filter className="size-4" aria-hidden />Bộ lọc nâng cao{activeCount ? <span className={cn(chip, "bg-primary-soft text-primary")} data-testid="filter-active-count">{activeCount} điều kiện</span> : null}</summary>
      <form method="get" action="/co-hoi" className="grid gap-3 border-t p-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {q.q ? <input type="hidden" name="q" value={q.q} /> : null}{q.view ? <input type="hidden" name="loc" value={q.view} /> : null}
        {q.display !== "bang" ? <input type="hidden" name="bd" value={q.display} /> : null}{q.archived ? <input type="hidden" name="lt" value="1" /> : null}{q.colsExplicit ? <input type="hidden" name="cot" value={q.cols.join(",")} /> : null}
        <F label="Khách hàng"><select name="kh" defaultValue={q.account} className={sel}><option value="">Tất cả</option>{accounts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Giai đoạn"><select name="gd" defaultValue={q.stages[0] ?? ""} className={sel}><option value="">Tất cả</option>{stages.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Nhóm trạng thái"><select name="tt" defaultValue={q.kind} className={sel}><option value="">Tất cả</option><option value="open">Đang mở</option><option value="won">Đã thắng</option><option value="lost">Đã thua</option><option value="hold">Tạm hoãn</option></select></F>
        <F label="Loại cơ hội"><select name="loai" defaultValue={q.type} className={sel}><option value="">Tất cả</option>{Object.entries(OPP_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Nguồn cơ hội"><select name="nguon" defaultValue={q.source} className={sel}><option value="">Tất cả</option>{sources.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Nhân viên phụ trách"><select name="nguoi" defaultValue={q.owner} className={sel}><option value="">Tất cả</option><option value="toi">Của tôi</option><option value="none">Chưa giao</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Phòng ban (người phụ trách)"><select name="pb" defaultValue={q.dept} className={sel}><option value="">Tất cả</option>{depts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Ngành nghề khách hàng"><select name="nganh" defaultValue={q.industry} className={sel}><option value="">Tất cả</option>{industries.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Sản phẩm / dịch vụ"><select name="sp" defaultValue={q.product} className={sel}><option value="">Tất cả</option>{products.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Nhóm sản phẩm"><select name="nsp" defaultValue={q.category} className={sel}><option value="">Tất cả</option>{categories.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Mức ưu tiên"><select name="ut" defaultValue={q.priority} className={sel}><option value="">Tất cả</option>{Object.entries(OPP_PRIORITY).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</select></F>
        <F label="Forecast Category"><select name="fc" defaultValue={q.forecast} className={sel}><option value="">Tất cả</option>{Object.entries(FORECAST_CAT).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</select></F>
        <F label="Deal Health"><select name="sk" defaultValue={q.health} className={sel}><option value="">Tất cả</option>{Object.entries(HEALTH).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</select></F>
        <F label="Nhãn"><select name="nhan" defaultValue={q.label} className={sel}><option value="">Tất cả</option>{labels.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Giá trị từ (₫)"><input name="gt_tu" inputMode="numeric" defaultValue={q.valueMin} className={inp} /></F><F label="Giá trị đến (₫)"><input name="gt_den" inputMode="numeric" defaultValue={q.valueMax} className={inp} /></F>
        {costOk ? <F label="Lợi nhuận từ (₫)"><input name="ln_tu" inputMode="numeric" defaultValue={q.profitMin} className={inp} /></F> : null}{costOk ? <F label="Lợi nhuận đến (₫)"><input name="ln_den" inputMode="numeric" defaultValue={q.profitMax} className={inp} /></F> : null}
        <F label="Xác suất từ (%)"><input name="xs_tu" inputMode="numeric" defaultValue={q.probMin} className={inp} /></F><F label="Xác suất đến (%)"><input name="xs_den" inputMode="numeric" defaultValue={q.probMax} className={inp} /></F>
        <F label="Dự kiến chốt từ"><input type="date" name="chot_tu" defaultValue={q.closeFrom} className={inp} /></F><F label="Dự kiến chốt đến"><input type="date" name="chot_den" defaultValue={q.closeTo} className={inp} /></F>
        <F label="Chốt thực tế từ"><input type="date" name="dong_tu" defaultValue={q.closedFrom} className={inp} /></F><F label="Chốt thực tế đến"><input type="date" name="dong_den" defaultValue={q.closedTo} className={inp} /></F>
        <F label="Tạo từ ngày"><input type="date" name="tao_tu" defaultValue={q.createdFrom} className={inp} /></F><F label="Tạo đến ngày"><input type="date" name="tao_den" defaultValue={q.createdTo} className={inp} /></F>
        <F label="Tương tác từ ngày"><input type="date" name="tt_tu" defaultValue={q.activityFrom} className={inp} /></F><F label="Tương tác đến ngày"><input type="date" name="tt_den" defaultValue={q.activityTo} className={inp} /></F>
        <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm sm:col-span-2 lg:col-span-4"><legend className="sr-only">Điều kiện nhanh</legend>
          {([["qh", "Quá hạn dự kiến chốt", q.overdue], ["kh0", "Không có hoạt động gần đây", q.stale], ["cbg", "Chưa có báo giá", q.noQuote], ["cqd", "Chưa có người ra quyết định", q.noDm], ["pd", "Cần phê duyệt", q.needsApproval], ["sc", "Sắp chốt (7 ngày)", q.near]] as [string, string, boolean][]).map(([n, l, v]) => (
            <label key={n} className="flex items-center gap-1.5"><input type="checkbox" name={n} value="1" defaultChecked={v} className="size-4 accent-[var(--primary)]" />{l}</label>))}
        </fieldset>
        <F label="Kết hợp các điều kiện"><select name="kq" defaultValue={q.mode} className={sel} data-testid="filter-mode"><option value="and">Thỏa TẤT CẢ (AND)</option><option value="or">Thỏa MỘT TRONG (OR)</option></select></F>
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-3">
          <button type="submit" className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover" data-testid="filter-apply">Áp dụng</button>
          <Link href="/co-hoi?loc=" className="inline-flex h-9 items-center rounded-lg border bg-card px-4 text-sm font-medium hover:bg-muted" data-testid="filter-clear">Xóa lọc</Link>
        </div>
      </form>
    </details>
  );
}
