import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Filter } from "lucide-react";
import { Avatar } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/dates";
import { CLASS, INFLUENCE, KPIS, LEVELS, PRIORITY, QUICK_VIEWS, ROLES, STATUS, STATUSES, type ContactRow, type KpiDef, type Kpis } from "@/lib/contact-ui";
import { contactParams, type ContactQuery } from "@/lib/contacts";

const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap";

function kpiValue(k: KpiDef, d: Kpis): string {
  const v = d[k.field];
  if (v === null || v === undefined) return k.kind === "pct" ? "Chưa có dữ liệu" : "—";
  if (k.kind === "pct") return `${v}%`;
  return Number(v).toLocaleString("vi-VN");
}

/** Thẻ KPI: số lấy từ CSDL; chỉ hiện so sánh khi có kỳ trước thật. Bấm vào để lọc danh sách. */
export function KpiStrip({ shown, data, q }: { shown: string[]; data: Kpis; q: ContactQuery }) {
  const list = shown.map((s) => KPIS.find((k) => k.key === s)).filter((k): k is KpiDef => Boolean(k));
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6" data-testid="kpi-strip" aria-label="Chỉ số liên hệ">
      {list.map((k) => {
        const cmp = k.cmp ? (data[k.cmp] as number | null | undefined) : null;
        const href = k.link !== undefined ? `/lien-he${contactParams({ view: k.link }) || "?loc="}` : "/lien-he?loc=";
        const active = k.link !== undefined && q.view === k.link && !q.q;
        return (
          <li key={k.key}>
            <Link href={k.link !== undefined ? href : "/lien-he/bao-cao"} className="block h-full rounded-xl" data-testid={`kpi-link-${k.key}`} aria-label={`${k.label}: ${kpiValue(k, data)}${k.link !== undefined ? ". Bấm để lọc danh sách" : ". Bấm để xem báo cáo"}`}>
              <div className={cn("flex h-full flex-col gap-1 rounded-xl border bg-card p-3.5 shadow-[var(--shadow-card)] transition-shadow hover:shadow-[var(--shadow-pop)]", active && "border-primary ring-1 ring-primary")}>
                <span className="text-xs font-medium text-muted-foreground">{k.label}</span>
                <span className="text-xl font-semibold tabular-nums tracking-tight sm:text-2xl" data-testid={`kpi-${k.key}`}>{kpiValue(k, data)}</span>
                {cmp !== null && cmp !== undefined ? (
                  <span className={cn("inline-flex items-center gap-0.5 text-xs", Number(cmp) >= 0 ? "text-emerald-700" : "text-red-700")} data-testid={`kpi-cmp-${k.key}`}>
                    {Number(cmp) >= 0 ? <ArrowUpRight className="size-3" aria-hidden /> : <ArrowDownRight className="size-3" aria-hidden />}{cmp > 0 ? "+" : ""}{cmp}% so với tháng trước
                  </span>
                ) : <span className="text-xs text-muted-foreground">{k.cmp ? "Chưa có kỳ trước để so sánh" : " "}</span>}
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function QuickViewChips({ q, counts }: { q: ContactQuery; counts: Record<string, number> }) {
  return (
    <nav aria-label="Góc nhìn nhanh" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" data-testid="quick-views">
      {QUICK_VIEWS.map((v) => {
        const n = v.key === "" ? counts.all : counts[v.key];
        const on = q.view === v.key;
        return (
          <Link key={v.key || "all"} href={`/lien-he${contactParams({ ...q, view: v.key, page: 1 }) || "?loc="}`} aria-current={on ? "true" : undefined} data-testid={`qv-${v.key || "all"}`}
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
type Opt = [string, string];

/** Bộ lọc nâng cao: biểu mẫu GET (chạy không cần JavaScript), kết hợp AND / OR. */
export function FilterPanel({ q, people, accounts, industries, depts, sources, labels, activeCount }: {
  q: ContactQuery; people: Opt[]; accounts: Opt[]; industries: Opt[]; depts: Opt[]; sources: Opt[]; labels: Opt[]; activeCount: number;
}) {
  return (
    <details className="group rounded-xl border bg-card" data-testid="filter-panel">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 text-sm font-medium [&::-webkit-details-marker]:hidden"><Filter className="size-4" aria-hidden />Bộ lọc nâng cao{activeCount ? <span className={cn(chip, "bg-primary-soft text-primary")} data-testid="filter-active-count">{activeCount} điều kiện</span> : null}</summary>
      <form method="get" action="/lien-he" className="grid gap-3 border-t p-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {q.q ? <input type="hidden" name="q" value={q.q} /> : null}
        {q.view ? <input type="hidden" name="loc" value={q.view} /> : null}
        {q.display !== "bang" ? <input type="hidden" name="bd" value={q.display} /> : null}
        {q.archived ? <input type="hidden" name="lt" value="1" /> : null}
        {q.colsExplicit ? <input type="hidden" name="cot" value={q.cols.join(",")} /> : null}
        <F label="Công ty"><select name="cty" defaultValue={q.account} className={sel}><option value="">Tất cả</option>{accounts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Ngành nghề"><select name="nganh" defaultValue={q.industry} className={sel}><option value="">Tất cả</option>{industries.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Phòng ban (của liên hệ)"><input name="pb" defaultValue={q.department} className={inp} placeholder="VD: Mua hàng" /></F>
        <F label="Chức danh"><input name="cd" defaultValue={q.title} className={inp} placeholder="VD: Giám đốc" /></F>
        <F label="Cấp quản lý"><select name="cap" defaultValue={q.level} className={sel}><option value="">Tất cả</option>{Object.entries(LEVELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Nhân viên phụ trách"><select name="nguoi" defaultValue={q.owner} className={sel}><option value="">Tất cả</option><option value="toi">Của tôi</option><option value="none">Chưa giao</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Nhóm kinh doanh (phòng ban người phụ trách)"><select name="nhom" defaultValue={q.team} className={sel}><option value="">Tất cả</option>{depts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Nguồn liên hệ"><select name="nguon" defaultValue={q.source} className={sel}><option value="">Tất cả</option>{sources.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Vai trò mua hàng (Buying Committee)"><select name="vt" defaultValue={q.role} className={sel}><option value="">Tất cả</option>{Object.entries(ROLES).map(([k, r]) => <option key={k} value={k}>{r.short}</option>)}</select></F>
        <F label="Mức ảnh hưởng"><select name="ah" defaultValue={q.influence} className={sel}><option value="">Tất cả</option>{Object.entries(INFLUENCE).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}</select></F>
        <F label="Trạng thái vòng đời"><select name="tt" defaultValue={q.statuses[0] ?? ""} className={sel}><option value="">Tất cả</option>{STATUSES.filter((s) => s.key !== "archived").map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></F>
        <F label="Mức ưu tiên"><select name="ut" defaultValue={q.priority} className={sel}><option value="">Tất cả</option>{Object.entries(PRIORITY).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</select></F>
        <F label="Phân loại quan hệ"><select name="hang" defaultValue={q.cls} className={sel}><option value="">Tất cả</option>{Object.entries(CLASS).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</select></F>
        <F label="Nhãn"><select name="nhan" defaultValue={q.label} className={sel}><option value="">Tất cả</option>{labels.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></F>
        <F label="Khu vực (tỉnh / thành)"><input name="tinh" defaultValue={q.province} className={inp} /></F>
        <F label="Điểm tương tác từ"><input name="dt_tu" inputMode="numeric" defaultValue={q.engMin} className={inp} /></F>
        <F label="Điểm tương tác đến"><input name="dt_den" inputMode="numeric" defaultValue={q.engMax} className={inp} /></F>
        <F label="Điểm ảnh hưởng từ"><input name="ah_tu" inputMode="numeric" defaultValue={q.infMin} className={inp} /></F>
        <F label="Điểm ảnh hưởng đến"><input name="ah_den" inputMode="numeric" defaultValue={q.infMax} className={inp} /></F>
        <F label="Tạo từ ngày"><input type="date" name="tao_tu" defaultValue={q.createdFrom} className={inp} /></F>
        <F label="Tạo đến ngày"><input type="date" name="tao_den" defaultValue={q.createdTo} className={inp} /></F>
        <F label="Tương tác từ ngày"><input type="date" name="tt_tu" defaultValue={q.interactFrom} className={inp} /></F>
        <F label="Tương tác đến ngày"><input type="date" name="tt_den" defaultValue={q.interactTo} className={inp} /></F>
        <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm sm:col-span-2 lg:col-span-4">
          <legend className="sr-only">Điều kiện nhanh</legend>
          <label className="flex items-center gap-1.5"><input type="checkbox" name="ccs" value="1" defaultChecked={q.uncared} className="size-4 accent-[var(--primary)]" />Lâu chưa được chăm sóc</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" name="lh" value="1" defaultChecked={q.appointment} className="size-4 accent-[var(--primary)]" />Có lịch hẹn hôm nay</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" name="td" value="1" defaultChecked={q.duplicate} className="size-4 accent-[var(--primary)]" />Nghi trùng lặp</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" name="co" value="1" defaultChecked={q.hasOpp} className="size-4 accent-[var(--primary)]" />Đang có cơ hội kinh doanh</label>
        </fieldset>
        <F label="Kết hợp các điều kiện"><select name="kq" defaultValue={q.mode} className={sel} data-testid="filter-mode"><option value="and">Thỏa TẤT CẢ (AND)</option><option value="or">Thỏa MỘT TRONG (OR)</option></select></F>
        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-3">
          <button type="submit" className="inline-flex h-9 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover" data-testid="filter-apply">Áp dụng</button>
          <Link href="/lien-he?loc=" className="inline-flex h-9 items-center rounded-lg border bg-card px-4 text-sm font-medium hover:bg-muted" data-testid="filter-clear">Xóa lọc</Link>
        </div>
      </form>
    </details>
  );
}

export function ContactCards({ rows, openHref, selectedId, today }: { rows: ContactRow[]; openHref: Record<string, string>; selectedId: string | null; today: string }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="contact-cards">
      {rows.map((r) => (
        <li key={r.id} data-card-id={r.id} className={cn("rounded-xl border bg-card p-3.5 shadow-[var(--shadow-card)]", selectedId === r.id && "border-primary ring-1 ring-primary")}>
          <div className="flex items-start gap-3"><Avatar name={r.full_name} className="size-10 text-sm" />
            <div className="min-w-0 flex-1">
              <Link href={openHref[r.id]!} replace scroll={false} data-open data-testid="open-contact-card" className="block truncate font-semibold hover:text-primary hover:underline">{r.full_name}</Link>
              <p className="truncate text-xs text-muted-foreground">{r.code}{r.job_title ? ` · ${r.job_title}` : ""}</p>
              <p className="truncate text-xs text-muted-foreground">{r.account_name ?? "Chưa gắn công ty"}</p>
            </div></div>
          <div className="mt-2 flex flex-wrap gap-1.5"><span className={cn(chip, STATUS[r.status]?.tone)}>{STATUS[r.status]?.label}</span>
            {r.relationship_class ? <span className={cn(chip, CLASS[r.relationship_class]?.tone)}>{CLASS[r.relationship_class]?.label}</span> : <span className={cn(chip, "bg-muted text-muted-foreground")}>Chưa đủ dữ liệu</span>}
            {r.is_primary ? <span className={cn(chip, "bg-emerald-50 text-emerald-700")}>Đại diện chính</span> : null}{r.is_decision_maker ? <span className={cn(chip, "bg-violet-50 text-violet-700")}>Ra quyết định</span> : null}</div>
          <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs"><dt className="text-muted-foreground">Điện thoại</dt><dd className="text-right tabular-nums">{r.phone ?? "—"}</dd>
            <dt className="text-muted-foreground">Phụ trách</dt><dd className="text-right">{r.owner_name ?? "Chưa giao"}</dd>
            <dt className="text-muted-foreground">Cơ hội</dt><dd className="text-right">{r.opp_count}</dd>
            <dt className="text-muted-foreground">Tương tác</dt><dd className={cn("text-right", r.uncared && "text-amber-700")}>{r.last_interaction ? formatDate(r.last_interaction.slice(0, 10)) : "Chưa có"}</dd>
            {r.next_care_date ? <><dt className="text-muted-foreground">Chăm sóc tiếp</dt><dd className={cn("text-right", r.next_care_date < today && "font-medium text-red-700")}>{formatDate(r.next_care_date)}</dd></> : null}</dl>
        </li>
      ))}
    </ul>
  );
}

/** Organization View: nhóm theo công ty → phòng ban (theo dữ liệu thật của liên hệ; không suy diễn cấp bậc từ chức danh). */
export function OrgView({ rows, openHref, selectedId, total }: { rows: ContactRow[]; openHref: Record<string, string>; selectedId: string | null; total: number }) {
  const byCo = new Map<string, { name: string; id: string | null; depts: Map<string, ContactRow[]> }>();
  for (const r of rows) {
    const key = r.account_id ?? "none";
    const co = byCo.get(key) ?? { name: r.account_name ?? "Chưa gắn công ty", id: r.account_id, depts: new Map() };
    const d = r.department?.trim() || "Chưa ghi phòng ban";
    co.depts.set(d, [...(co.depts.get(d) ?? []), r]);
    byCo.set(key, co);
  }
  const companies = [...byCo.values()].sort((a, b) => a.name.localeCompare(b.name, "vi"));
  return (
    <div className="flex flex-col gap-3" data-testid="org-view">
      <p className="text-xs text-muted-foreground">Nhóm theo công ty và phòng ban do người dùng khai báo.{total > rows.length ? ` Chỉ hiển thị ${rows.length}/${total} liên hệ đầu theo bộ lọc.` : ""} Quan hệ báo cáo thật xem ở tab “Sơ đồ quan hệ” của từng liên hệ.</p>
      {companies.map((co) => (
        <section key={co.id ?? "none"} className="rounded-xl border bg-card p-3.5 shadow-[var(--shadow-card)]" data-testid="org-company">
          <h3 className="text-sm font-semibold">{co.id ? <Link href={`/tai-khoan/${co.id}`} className="text-primary hover:underline">{co.name}</Link> : co.name}<span className="ml-2 text-xs font-normal text-muted-foreground">{[...co.depts.values()].reduce((s, l) => s + l.length, 0)} liên hệ</span></h3>
          <div className="mt-2 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {[...co.depts.entries()].sort((a, b) => a[0].localeCompare(b[0], "vi")).map(([dept, list]) => (
              <div key={dept} className="rounded-lg border bg-muted/30 p-2.5" data-testid="org-dept">
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{dept}</p>
                <ul className="flex flex-col gap-1.5">{list.map((r) => (
                  <li key={r.id} data-card-id={r.id} className={cn("flex items-center gap-2 rounded-md bg-card px-2 py-1.5", selectedId === r.id && "ring-1 ring-primary")}>
                    <Avatar name={r.full_name} className="size-7 text-[10px]" />
                    <div className="min-w-0 flex-1"><Link href={openHref[r.id]!} replace scroll={false} data-open className="block truncate text-sm font-medium hover:text-primary hover:underline">{r.full_name}</Link><span className="block truncate text-xs text-muted-foreground">{r.job_title ?? "Chưa ghi chức danh"}{r.management_level ? ` · ${LEVELS[r.management_level] ?? ""}` : ""}</span></div>
                    {r.is_decision_maker ? <span className={cn(chip, "bg-violet-50 text-violet-700")}>QĐ</span> : null}
                  </li>))}</ul>
              </div>))}
          </div>
        </section>
      ))}
    </div>
  );
}
