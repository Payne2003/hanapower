import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Filter } from "lucide-react";
import { Avatar } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/dates";
import { KPIS, PRIORITY, QUICK_VIEWS, SEGMENTS, STAGE, STAGES, TIER, TYPES, vnd, type AccountRow, type KpiDef, type Kpis } from "@/lib/account-ui";
import { accountParams, type AccountQuery } from "@/lib/accounts";

const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap";

function kpiValue(k: KpiDef, d: Kpis): string {
  const v = d[k.field];
  if (v === null || v === undefined) return k.kind === "pct" ? "Chưa có dữ liệu" : "—";
  if (k.kind === "money") return vnd(v as number, true);
  if (k.kind === "pct") return `${v}%`;
  return Number(v).toLocaleString("vi-VN");
}

/** Thẻ KPI: số lấy từ CSDL; chỉ hiện so sánh kỳ trước khi có dữ liệu thật để so sánh. Bấm vào để lọc danh sách. */
export function KpiStrip({ shown, data, q }: { shown: string[]; data: Kpis; q: AccountQuery }) {
  const moneyOk = Boolean(data.money_ok);
  const list = shown.map((s) => KPIS.find((k) => k.key === s)).filter((k): k is KpiDef => Boolean(k) && (moneyOk || !k!.money));
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6" data-testid="kpi-strip" aria-label="Chỉ số khách hàng">
      {list.map((k) => {
        const cmp = k.cmp ? (data[k.cmp] as number | null | undefined) : null;
        const href = `/tai-khoan${k.link !== undefined ? accountParams({ view: k.link }) || "?loc=" : k.sort ? accountParams({ sort: k.sort, dir: "desc" }) : ""}`;
        const active = k.link !== undefined && q.view === k.link && !q.q;
        const body = (
          <div className={cn("flex h-full flex-col gap-1 rounded-xl border bg-card p-3.5 shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-pop)]", active && "border-primary ring-1 ring-primary")}>
            <span className="text-xs font-medium text-muted-foreground">{k.label}</span>
            <span className="text-xl font-semibold tabular-nums tracking-tight sm:text-2xl" data-testid={`kpi-${k.key}`}>{kpiValue(k, data)}</span>
            {cmp !== null && cmp !== undefined ? (
              <span className={cn("inline-flex items-center gap-0.5 text-xs", Number(cmp) >= 0 ? "text-emerald-700" : "text-red-700")} data-testid={`kpi-cmp-${k.key}`}>
                {Number(cmp) >= 0 ? <ArrowUpRight className="size-3" aria-hidden /> : <ArrowDownRight className="size-3" aria-hidden />}{cmp > 0 ? "+" : ""}{cmp}% so với tháng trước
              </span>
            ) : <span className="text-xs text-muted-foreground">{k.cmp ? "Chưa có kỳ trước để so sánh" : " "}</span>}
          </div>
        );
        return <li key={k.key}><Link href={href} className="block h-full rounded-xl" data-testid={`kpi-link-${k.key}`} aria-label={`${k.label}: ${kpiValue(k, data)}. Bấm để lọc danh sách`}>{body}</Link></li>;
      })}
    </ul>
  );
}

export function QuickViewChips({ q, counts }: { q: AccountQuery; counts: Record<string, number> }) {
  return (
    <nav aria-label="Góc nhìn nhanh" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" data-testid="quick-views">
      {QUICK_VIEWS.map((v) => {
        const n = v.key === "" ? counts.all : counts[v.key];
        const on = q.view === v.key;
        return (
          <Link key={v.key || "all"} href={`/tai-khoan${accountParams({ ...q, view: v.key, page: 1 }) || "?loc="}`} aria-current={on ? "true" : undefined} data-testid={`qv-${v.key || "all"}`}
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
function F({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">{label}{children}</label>;
}

/** Bộ lọc nâng cao: biểu mẫu GET (hoạt động không cần JavaScript), kết hợp AND / OR. */
export function FilterPanel({ q, people, industries, depts, moneyOk, activeCount }: { q: AccountQuery; people: [string, string][]; industries: [string, string][]; depts: [string, string][]; moneyOk: boolean; activeCount: number }) {
  return (
    <details className="group rounded-xl border bg-card" open={activeCount > 0 && false} data-testid="filter-panel">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 text-sm font-medium [&::-webkit-details-marker]:hidden"><Filter className="size-4" aria-hidden />Bộ lọc nâng cao{activeCount ? <span className={cn(chip, "bg-primary-soft text-primary")} data-testid="filter-active-count">{activeCount} điều kiện</span> : null}</summary>
      <form method="get" action="/tai-khoan" className="grid gap-3 border-t p-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {q.q ? <input type="hidden" name="q" value={q.q} /> : null}
        {q.view ? <input type="hidden" name="loc" value={q.view} /> : null}
        {q.display !== "bang" ? <input type="hidden" name="bd" value={q.display} /> : null}
        {q.archived ? <input type="hidden" name="lt" value="1" /> : null}
        {q.colsExplicit ? <input type="hidden" name="cot" value={q.cols.join(",")} /> : null}
        <F label="Loại tài khoản"><select name="loai" defaultValue={q.types[0] ?? ""} className={sel}><option value="">Tất cả</option>{Object.entries(TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Trạng thái / giai đoạn"><select name="gd" defaultValue={q.stages[0] ?? ""} className={sel}><option value="">Tất cả</option>{STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></F>
        <F label="Phân khúc"><select name="pk" defaultValue={q.segment} className={sel}><option value="">Tất cả</option>{Object.entries(SEGMENTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Ngành nghề"><select name="nganh" defaultValue={q.industry} className={sel}><option value="">Tất cả</option>{industries.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Nhân viên phụ trách"><select name="nguoi" defaultValue={q.owner} className={sel}><option value="">Tất cả</option><option value="toi">Của tôi</option><option value="none">Chưa giao</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Phòng ban phụ trách"><select name="pb" defaultValue={q.dept} className={sel}><option value="">Tất cả</option>{depts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Mức ưu tiên"><select name="ut" defaultValue={q.priority} className={sel}><option value="">Tất cả</option>{Object.entries(PRIORITY).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</select></F>
        <F label="Phân nhóm theo điểm"><select name="hang" defaultValue={q.tier} className={sel}><option value="">Tất cả</option>{Object.entries(TIER).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</select></F>
        <F label="Khu vực (tỉnh / thành)"><input name="tinh" defaultValue={q.province} className={inp} /></F>
        <F label="Điểm từ"><input name="d_tu" inputMode="numeric" defaultValue={q.scoreMin} className={inp} /></F>
        <F label="Điểm đến"><input name="d_den" inputMode="numeric" defaultValue={q.scoreMax} className={inp} /></F>
        <F label="Giá trị hợp đồng từ (₫)"><input name="hd_tu" inputMode="numeric" defaultValue={q.valMin} className={inp} /></F>
        <F label="Giá trị hợp đồng đến (₫)"><input name="hd_den" inputMode="numeric" defaultValue={q.valMax} className={inp} /></F>
        {moneyOk ? <F label="Doanh thu từ (₫)"><input name="dt_tu" inputMode="numeric" defaultValue={q.revMin} className={inp} /></F> : null}
        {moneyOk ? <F label="Doanh thu đến (₫)"><input name="dt_den" inputMode="numeric" defaultValue={q.revMax} className={inp} /></F> : null}
        {moneyOk ? <F label="Công nợ từ (₫)"><input name="cn_tu" inputMode="numeric" defaultValue={q.debtMin} className={inp} /></F> : null}
        {moneyOk ? <F label="Công nợ đến (₫)"><input name="cn_den" inputMode="numeric" defaultValue={q.debtMax} className={inp} /></F> : null}
        <F label="Tạo từ ngày"><input type="date" name="tao_tu" defaultValue={q.createdFrom} className={inp} /></F>
        <F label="Tạo đến ngày"><input type="date" name="tao_den" defaultValue={q.createdTo} className={inp} /></F>
        <F label="Tương tác từ ngày"><input type="date" name="tt_tu" defaultValue={q.interactFrom} className={inp} /></F>
        <F label="Tương tác đến ngày"><input type="date" name="tt_den" defaultValue={q.interactTo} className={inp} /></F>
        <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm sm:col-span-2 lg:col-span-3">
          <legend className="sr-only">Điều kiện nhanh</legend>
          <label className="flex items-center gap-1.5"><input type="checkbox" name="ccs" value="1" defaultChecked={q.uncared} className="size-4 accent-[var(--primary)]" />Chưa được chăm sóc</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" name="hh" value="1" defaultChecked={q.expiring} className="size-4 accent-[var(--primary)]" />Sắp hết hạn hợp đồng (30 ngày)</label>
          {moneyOk ? <label className="flex items-center gap-1.5"><input type="checkbox" name="qh" value="1" defaultChecked={q.overdue} className="size-4 accent-[var(--primary)]" />Có công nợ quá hạn</label> : null}
        </fieldset>
        <F label="Kết hợp các điều kiện"><select name="kq" defaultValue={q.mode} className={sel} data-testid="filter-mode"><option value="and">Thỏa TẤT CẢ (AND)</option><option value="or">Thỏa MỘT TRONG (OR)</option></select></F>
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
          <button type="submit" className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover" data-testid="filter-apply">Áp dụng</button>
          <Link href="/tai-khoan?loc=" className="inline-flex h-9 items-center rounded-lg border bg-card px-4 text-sm font-medium hover:bg-muted" data-testid="filter-clear">Xóa lọc</Link>
        </div>
      </form>
    </details>
  );
}

export function AccountCards({ rows, openHref, selectedId }: { rows: AccountRow[]; openHref: Record<string, string>; selectedId: string | null }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="account-cards">
      {rows.map((r) => (
        <li key={r.id} data-card-id={r.id} className={cn("rounded-xl border bg-card p-3.5 shadow-[var(--shadow-card)]", selectedId === r.id && "border-primary ring-1 ring-primary")}>
          <div className="flex items-start gap-3"><Avatar name={r.short_name || r.name} className="size-10 text-sm" />
            <div className="min-w-0 flex-1">
              <Link href={openHref[r.id]!} replace scroll={false} data-open data-testid="open-account-card" className="block truncate font-semibold hover:text-primary hover:underline">{r.name}</Link>
              <p className="truncate text-xs text-muted-foreground">{r.code} · {TYPES[r.type]}{r.industry_name ? ` · ${r.industry_name}` : ""}</p>
            </div></div>
          <div className="mt-2 flex flex-wrap gap-1.5"><span className={cn(chip, STAGE[r.stage]?.tone)}>{STAGE[r.stage]?.label}</span>{r.scored && r.tier ? <span className={cn(chip, TIER[r.tier]?.tone)}>{TIER[r.tier]?.label} · {r.score}</span> : <span className={cn(chip, "bg-muted text-muted-foreground")}>Chưa đủ dữ liệu</span>}</div>
          <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs"><dt className="text-muted-foreground">Phụ trách</dt><dd className="text-right">{r.owner_name ?? "Chưa giao"}</dd>
            <dt className="text-muted-foreground">Hợp đồng</dt><dd className="text-right">{r.contract_count} · {vnd(r.contract_value, true)}</dd>
            {r.money_ok ? <><dt className="text-muted-foreground">Công nợ</dt><dd className={cn("text-right", r.debt_overdue ? "font-medium text-red-700" : "")}>{vnd(r.debt, true)}</dd></> : null}
            <dt className="text-muted-foreground">Tương tác</dt><dd className="text-right">{r.last_interaction ? formatDate(r.last_interaction.slice(0, 10)) : "Chưa có"}</dd></dl>
        </li>
      ))}
    </ul>
  );
}
