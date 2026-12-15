import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatDate, formatDateTime } from "@/lib/dates";
import { FORECAST_CAT, HEALTH, LOST_REASONS, vnd, type OppRow } from "@/lib/opp-ui";
import { EmptyState, Alert } from "@/components/ui/alert";
import { AdjustForm, SnapshotForm, TargetForm } from "@/components/opportunities/forecast-forms";
import { cn } from "@/lib/utils";

const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap";
const td = "px-3 py-2";
const TBL = "overflow-x-auto rounded-xl border bg-card";
const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap";
type Opt = [string, string];
type J = Record<string, unknown>;

function Card({ title, hint, children, testId }: { title: string; hint?: string; children: React.ReactNode; testId?: string }) {
  return <section className="min-w-0 rounded-xl border bg-card p-4" data-testid={testId}><h3 className="text-sm font-semibold">{title}</h3>{hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}<div className="mt-3 overflow-x-auto">{children}</div></section>;
}
function Bar({ pct, color = "var(--primary)" }: { pct: number; color?: string }) {
  return <div className="h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden><div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: color }} /></div>;
}

// ----------------------------------------------------------------------------------------------------------------------------
type FRow = { key: string; label: string; n: number; pipeline: number; best_case: number; commit: number; closed: number; weighted: number; base: number; conservative: number; optimistic: number; contract_value: number; collected: number };
type FView = { from: string; to: string; period: string; group: string; rows: FRow[]; target: number | null; closed: number; gap: number | null; coverage: number | null; qualified_pipeline: number; adjustment: number; can_adjust: boolean; note: string;
  adjustments: { id: string; amount: number; category: string; reason: string; by: string | null; at: string }[] };
const PERIODS: Opt[] = [["month", "Tháng"], ["quarter", "Quý"], ["year", "Năm"]];
const GROUPS: Opt[] = [["owner", "Nhân viên"], ["dept", "Phòng ban"], ["stage", "Giai đoạn"], ["industry", "Ngành"], ["source", "Nguồn"], ["none", "Toàn doanh nghiệp"]];

export async function ForecastView({ sp, canView, canAdjust, people }: { sp: Record<string, string | undefined>; canView: boolean; canAdjust: boolean; people: Opt[] }) {
  if (!canView) return <Alert tone="info" data-testid="forecast-denied">Bạn không có quyền xem dự báo doanh thu.</Alert>;
  const period = ["month", "quarter", "year"].includes(sp.ky ?? "") ? sp.ky! : "month";
  const start = sp.ngay && /^\d{4}-\d{2}-\d{2}$/.test(sp.ngay) ? sp.ngay : null;
  const group = GROUPS.some(([k]) => k === sp.nhom) ? sp.nhom! : "owner";
  const supabase = await createSupabaseServerClient();
  const [{ data, error }, { data: snaps }] = await Promise.all([
    supabase.rpc("forecast_view", { p_period: period, p_start: start, p_group: group }),
    supabase.from("forecast_snapshots").select("id, taken_on, label, kind, totals").order("taken_on", { ascending: false }).order("taken_at", { ascending: false }).limit(12),
  ]);
  if (error) return <Alert tone="error">Không tải được dự báo: {error.message}</Alert>;
  const f = data as FView;
  const cmpId = sp.sa && /^[0-9a-f-]{36}$/i.test(sp.sa) ? sp.sa : null;
  const cmp = cmpId ? ((await supabase.rpc("forecast_compare", { p_a: cmpId, p_b: null })).data as { a: { taken_on: string; label: string | null }; added: J[]; removed: J[]; slipped: J[]; changed: J[]; weighted_a: number; weighted_b: number } | null) : null;
  const sum = (k: keyof FRow) => f.rows.reduce((s, r) => s + Number(r[k] ?? 0), 0);
  const adj = Number(f.adjustment ?? 0);
  const link = (o: Record<string, string>) => { const q = new URLSearchParams({ bd: "du-bao", ky: period, nhom: group, ...(start ? { ngay: start } : {}), ...o }); return `/co-hoi?${q}`; };
  const base = sum("base"), cons = sum("conservative"), opt = sum("optimistic");
  return (
    <div className="flex flex-col gap-4" data-testid="forecast-view">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">Kỳ:</span>{PERIODS.map(([k, l]) => <Link key={k} href={link({ ky: k })} aria-current={period === k ? "true" : undefined} className={cn("rounded-lg border px-3 py-1.5", period === k ? "bg-primary-soft font-medium text-primary" : "bg-card hover:bg-muted")}>{l}</Link>)}
        <span className="ml-2 font-medium">Nhóm theo:</span>{GROUPS.map(([k, l]) => <Link key={k} href={link({ nhom: k })} aria-current={group === k ? "true" : undefined} className={cn("rounded-lg border px-3 py-1.5", group === k ? "bg-primary-soft font-medium text-primary" : "bg-card hover:bg-muted")}>{l}</Link>)}
        <span className="text-xs text-muted-foreground">{formatDate(f.from)} – {formatDate(f.to)}</span>
      </div>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" data-testid="forecast-tiles">
        {[["Closed Won trong kỳ", vnd(f.closed), "fc-closed"], ["Dự báo cơ sở (Closed + kỳ vọng, chưa gồm điều chỉnh)", vnd(base), "fc-base"], ["Thận trọng (Closed + Commit)", vnd(cons), "fc-cons"], ["Lạc quan (Closed + Best + Pipeline)", vnd(opt), "fc-opt"],
          ["Chỉ tiêu", f.target !== null ? vnd(f.target) : "Chưa đặt", "fc-target"], ["Khoảng cách tới chỉ tiêu", f.gap !== null ? vnd(f.gap) : "—", "fc-gap"], ["Coverage (pipeline đủ điều kiện / còn thiếu)", f.coverage !== null ? `${f.coverage}x` : "Không áp dụng", "fc-coverage"], ["Điều chỉnh của quản lý", vnd(adj), "fc-adj"]]
          .map(([l, v, id]) => <div key={id} className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">{l}</p><p className="mt-0.5 text-lg font-semibold tabular-nums" data-testid={id}>{v}</p></div>)}
      </div>
      {f.target !== null && f.target > 0 ? <div><Bar pct={(f.closed / f.target) * 100} color="var(--chart-green)" /><p className="mt-1 text-xs text-muted-foreground">Đạt {Math.round((f.closed / f.target) * 100)}% chỉ tiêu bằng Closed Won.</p></div> : null}
      <p className="text-xs text-muted-foreground">{f.note} Mỗi cơ hội chỉ nằm trong một nhóm dự báo, không đếm trùng; điều chỉnh của quản lý được cộng riêng và lưu lịch sử.</p>
      {f.rows.length === 0 ? <EmptyState title="Chưa có cơ hội nào trong kỳ" description="Dự báo lấy các cơ hội đang mở có ngày dự kiến chốt trong kỳ và các cơ hội đã thắng trong kỳ." /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="forecast-table"><thead><tr><th className={th}>{GROUPS.find(([k]) => k === group)?.[1]}</th><th className={cn(th, "text-right")}>Số CH</th><th className={cn(th, "text-right")}>Pipeline</th><th className={cn(th, "text-right")}>Best Case</th><th className={cn(th, "text-right")}>Commit</th>
          <th className={cn(th, "text-right")}>Closed Won</th><th className={cn(th, "text-right")}>Kỳ vọng (có trọng số)</th><th className={cn(th, "text-right")}>Cơ sở</th><th className={cn(th, "text-right")}>HĐ đã ký</th><th className={cn(th, "text-right")}>Đã thu</th></tr></thead>
          <tbody className="divide-y">{f.rows.map((r) => <tr key={r.key + r.label}><td className={cn(td, "font-medium")}>{r.label}</td><td className={cn(td, "text-right tabular-nums")}>{r.n}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(r.pipeline)}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(r.best_case)}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(r.commit)}</td>
            <td className={cn(td, "text-right tabular-nums")}>{vnd(r.closed)}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(r.weighted)}</td><td className={cn(td, "text-right font-medium tabular-nums")}>{vnd(r.base)}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(r.contract_value)}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(r.collected)}</td></tr>)}</tbody>
          <tfoot><tr className="border-t bg-muted/30 font-medium"><td className={td}>Tổng</td><td className={cn(td, "text-right tabular-nums")}>{sum("n")}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(sum("pipeline"))}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(sum("best_case"))}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(sum("commit"))}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(sum("closed"))}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(sum("weighted"))}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(base)}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(sum("contract_value"))}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(sum("collected"))}</td></tr></tfoot></table></div>)}
      <p className="text-xs text-muted-foreground">Cột “HĐ đã ký” và “Đã thu” chỉ để đối chiếu: doanh thu ghi nhận kế toán chưa có nghiệp vụ riêng nên không hiển thị.</p>

      <Card title="Snapshot dự báo" hint="Chụp lại pipeline tại một thời điểm để so sánh về sau (hệ thống cũng tự chụp mỗi ngày khi có người truy cập)." testId="snapshots">
        {canAdjust ? <div className="mb-3"><SnapshotForm /></div> : null}
        {(snaps ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Chưa có snapshot.</p> : (
          <ul className="divide-y text-sm">{(snaps ?? []).map((s) => { const t = (s.totals ?? {}) as J; return (
            <li key={s.id as string} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5"><span className="text-xs text-muted-foreground">{formatDate(s.taken_on as string)}</span><span>{(s.label as string) || (s.kind === "auto" ? "Tự động" : "Thủ công")}</span>
              <span className="text-xs text-muted-foreground">{Number(t.count ?? 0)} cơ hội · mở {vnd(Number(t.open_value ?? 0))} · có trọng số {vnd(Number(t.weighted ?? 0))}</span><Link href={link({ sa: s.id as string })} className="ml-auto text-primary hover:underline">So sánh với hiện tại</Link></li>); })}</ul>)}
        {cmp ? (
          <div className="mt-4 rounded-lg border bg-muted/20 p-3 text-sm" data-testid="snapshot-compare"><p className="font-medium">So với snapshot ngày {formatDate(cmp.a.taken_on)}: có trọng số {vnd(cmp.weighted_a)} → {vnd(cmp.weighted_b)} ({cmp.weighted_b - cmp.weighted_a >= 0 ? "+" : ""}{vnd(cmp.weighted_b - cmp.weighted_a)})</p>
            <ul className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
              <li><strong>Cơ hội mới ({cmp.added.length})</strong>: {cmp.added.slice(0, 6).map((x) => `${x.code} ${vnd(Number(x.value))}`).join("; ") || "—"}</li>
              <li><strong>Đã rời pipeline ({cmp.removed.length})</strong>: {cmp.removed.slice(0, 6).map((x) => `${x.code} (${x.now === "won" ? "thắng" : x.now === "lost" ? "thua" : "khác"})`).join("; ") || "—"}</li>
              <li><strong>Dời ngày chốt ({cmp.slipped.length})</strong>: {cmp.slipped.slice(0, 6).map((x) => `${x.code} ${x.from ? formatDate(String(x.from)) : "—"}→${x.to ? formatDate(String(x.to)) : "—"}`).join("; ") || "—"}</li>
              <li><strong>Đổi giá trị / xác suất / nhóm ({cmp.changed.length})</strong>: {cmp.changed.slice(0, 6).map((x) => `${x.code}`).join(", ") || "—"}</li></ul></div>) : null}
      </Card>

      <Card title="Điều chỉnh của quản lý" hint="Bắt buộc ghi lý do; không sửa đè dữ liệu gốc của cơ hội." testId="adjustments">
        {f.adjustments.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có điều chỉnh trong kỳ.</p> : <ul className="divide-y text-sm">{f.adjustments.map((a) => <li key={a.id} className="py-1.5"><span className="tabular-nums font-medium">{a.amount >= 0 ? "+" : ""}{vnd(a.amount)}</span> <span className={cn(chip, FORECAST_CAT[a.category]?.tone)}>{FORECAST_CAT[a.category]?.label ?? a.category}</span> — {a.reason}<span className="block text-xs text-muted-foreground">{a.by ?? "—"} · {formatDateTime(a.at)}</span></li>)}</ul>}
        {f.can_adjust ? <div className="mt-3"><AdjustForm period={period} start={f.from} /></div> : null}
      </Card>
      {f.can_adjust ? <Card title="Chỉ tiêu doanh số" hint="Chỉ tiêu theo kỳ cho toàn doanh nghiệp hoặc từng nhân viên; dùng cho coverage và khoảng cách."><TargetForm period={period} start={f.from} people={people} /></Card> : null}
    </div>
  );
}

// ----------------------------------------------------------------------------------------------------------------------------
export function CalendarView({ rows, month, hrefFor, openHref }: { rows: OppRow[]; month: string; hrefFor: (m: string) => string; openHref: (id: string) => string }) {
  const [y = 2026, m = 1] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)); const days = new Date(Date.UTC(y, m, 0)).getUTCDate(); const lead = (first.getUTCDay() + 6) % 7;
  const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7), next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
  const by = new Map<string, OppRow[]>();
  for (const r of rows) { const k = r.stage_kind === "won" || r.stage_kind === "lost" ? r.closed_on : r.expected_close_date; if (k && k.startsWith(month)) by.set(k, [...(by.get(k) ?? []), r]); }
  const unscheduled = rows.filter((r) => r.stage_kind === "open" && !r.expected_close_date).length;
  const cells = Array.from({ length: lead + days }, (_, i) => (i < lead ? null : i - lead + 1));
  return (
    <div className="flex flex-col gap-3" data-testid="calendar-view">
      <div className="flex items-center gap-3 text-sm"><Link href={hrefFor(prev)} className="rounded-lg border bg-card px-3 py-1.5 hover:bg-muted" aria-label="Tháng trước">‹</Link><strong data-testid="cal-month">Tháng {m}/{y}</strong><Link href={hrefFor(next)} className="rounded-lg border bg-card px-3 py-1.5 hover:bg-muted" aria-label="Tháng sau">›</Link>
        <span className="text-xs text-muted-foreground">Ngày dự kiến chốt (cơ hội mở) và ngày đóng (thắng / thua){unscheduled ? ` · ${unscheduled} cơ hội chưa có ngày dự kiến chốt` : ""}</span></div>
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border bg-border text-xs">
        {["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((d) => <div key={d} className="bg-muted px-2 py-1.5 text-center font-medium">{d}</div>)}
        {cells.map((d, i) => { const key = d ? `${month}-${String(d).padStart(2, "0")}` : ""; const list = d ? by.get(key) ?? [] : []; return (
          <div key={i} className="min-h-24 bg-card p-1.5" data-testid={d ? "cal-day" : undefined} data-date={key || undefined}>{d ? <><p className="mb-1 text-muted-foreground">{d}</p>
            <ul className="flex flex-col gap-1">{list.slice(0, 3).map((r) => <li key={r.id}><Link href={openHref(r.id)} className="block truncate rounded px-1.5 py-0.5 text-white" style={{ background: r.stage_color }} title={`${r.code} · ${r.name} · ${vnd(r.value)}`}>{r.name}</Link></li>)}{list.length > 3 ? <li className="text-muted-foreground">+{list.length - 3} cơ hội</li> : null}</ul></> : null}</div>); })}
      </div>
    </div>
  );
}

export function TimelineView({ rows, openHref, today }: { rows: OppRow[]; openHref: (id: string) => string; today: string }) {
  const list = rows.filter((r) => r.stage_kind === "open" || r.stage_kind === "hold").slice(0, 60);
  if (!list.length) return <EmptyState title="Không có cơ hội đang mở để hiển thị" />;
  const t = (d: string) => new Date(d).getTime();
  const starts = list.map((r) => t(r.created_at.slice(0, 10))), ends = list.map((r) => t(r.expected_close_date ?? today));
  const min = Math.min(...starts, t(today)), max = Math.max(...ends, t(today), min + 86400000 * 30), span = max - min;
  const pct = (ms: number) => ((ms - min) / span) * 100;
  return (
    <div className="flex flex-col gap-2" data-testid="timeline-view">
      <p className="text-xs text-muted-foreground">Mỗi thanh: từ ngày tạo đến ngày dự kiến chốt (hoặc hôm nay nếu chưa có). Vạch đỏ là hôm nay. Hiển thị tối đa 60 cơ hội đang mở.</p>
      <div className={cn(TBL, "p-3")}><div className="relative flex flex-col gap-1.5">
        <div className="pointer-events-none absolute inset-y-0 w-px bg-red-500" style={{ left: `calc(12rem + (100% - 12rem) * ${pct(t(today)) / 100})` }} aria-hidden />
        {list.map((r) => { const s = pct(t(r.created_at.slice(0, 10))), e = Math.max(pct(t(r.expected_close_date ?? today)), s + 1.5); return (
          <div key={r.id} className="flex items-center gap-2 text-xs" data-testid="timeline-row"><Link href={openHref(r.id)} className="w-48 shrink-0 truncate hover:underline" title={r.name}>{r.name}</Link>
            <div className="relative h-5 flex-1 rounded bg-muted/40"><div className={cn("absolute h-5 rounded", r.overdue && "ring-2 ring-red-500")} style={{ left: `${s}%`, width: `${e - s}%`, background: r.stage_color }} title={`${r.stage_name} · ${vnd(r.value)}`} /></div></div>); })}
      </div></div>
    </div>
  );
}

// ----------------------------------------------------------------------------------------------------------------------------
export type Report = {
  from: string; to: string; funnel: { name: string; entered: number; kind: string }[]; by_stage: { name: string; count: number; value: number; weighted: number }[]; stage_aging: { name: string; avg_days: number; n: number }[];
  by_owner: { label: string; open_n: number; open_value: number; weighted: number; won: number; won_value: number; lost: number }[]; by_dept: { label: string; open_n: number; open_value: number; weighted: number }[];
  by_industry: { label: string; open_n: number; open_value: number }[]; by_source: { label: string; n: number; open_n: number; open_value: number; won: number }[]; by_product: { label: string; n: number; value: number }[];
  win_loss: { won: number; lost: number; won_value: number; lost_value: number; win_rate: number | null; lost_reasons: { code: string; count: number; value: number }[]; win_reasons: { reason: string; count: number }[]; by_competitor: { competitor: string; lost: number }[]; by_owner: { owner: string; won: number; lost: number; rate: number | null }[] };
  cycle: { avg_days: number | null; n: number }; slippage: { count: number; avg_days: number | null; opportunities: number }; overdue: number; stale: number; health: { class: string; count: number; value: number }[];
  top_deals: { id: string; code: string; name: string; account: string; value: number; stage: string; owner: string | null; probability: number }[]; top_owners: { owner: string; won_value: number; won: number }[];
  discount: { won_avg_pct: number | null; lost_avg_pct: number | null }; profit: { open_profit: number; won_profit: number } | null; quality: Record<string, number>;
};
function Tbl({ head, rows, testId }: { head: string[]; rows: (string | number)[][]; testId?: string }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">Chưa có dữ liệu.</p>;
  return <div className={TBL}><table className="w-full text-sm" data-testid={testId}><thead><tr>{head.map((h, i) => <th key={h} className={cn(th, i > 0 && "text-right")}>{h}</th>)}</tr></thead><tbody className="divide-y">{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={cn(td, j > 0 && "text-right tabular-nums")}>{c}</td>)}</tr>)}</tbody></table></div>;
}
export function ReportBody({ r, costOk }: { r: Report; costOk: boolean }) {
  const maxFun = Math.max(1, ...r.funnel.map((f) => f.entered));
  const wl = r.win_loss;
  return (
    <div className="flex flex-col gap-4" data-testid="report-body">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[["Win rate", wl.win_rate !== null ? `${wl.win_rate}%` : "Chưa có dữ liệu"], ["Thắng / Thua", `${wl.won} / ${wl.lost}`], ["Chu kỳ bán TB", r.cycle.avg_days !== null ? `${r.cycle.avg_days} ngày` : "Chưa có dữ liệu"], ["Trễ hạn chốt / Lâu không hoạt động", `${r.overdue} / ${r.stale}`]]
        .map(([l, v]) => <div key={l} className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">{l}</p><p className="mt-0.5 text-lg font-semibold tabular-nums">{v}</p></div>)}</div>
      <Card title="Phễu bán hàng" hint="Số cơ hội (tạo trong kỳ) đã từng đi vào mỗi giai đoạn." testId="funnel">
        <ul className="flex flex-col gap-1.5">{r.funnel.map((f) => <li key={f.name} className="grid grid-cols-[11rem_1fr_3rem] items-center gap-2 text-sm"><span className="truncate">{f.name}</span><Bar pct={(f.entered / maxFun) * 100} color={f.kind === "won" ? "var(--chart-green)" : f.kind === "lost" ? "var(--chart-rose)" : "var(--primary)"} /><span className="text-right tabular-nums">{f.entered}</span></li>)}</ul></Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Pipeline theo giai đoạn (đang mở)"><Tbl head={["Giai đoạn", "Số CH", "Giá trị", "Có trọng số"]} rows={r.by_stage.map((s) => [s.name, s.count, vnd(s.value), vnd(s.weighted)])} /></Card>
        <Card title="Thời gian trung bình ở mỗi giai đoạn" hint="Tính từ các lần chuyển giai đoạn trong kỳ."><Tbl head={["Giai đoạn", "Ngày TB", "Số lần"]} rows={r.stage_aging.map((s) => [s.name, s.avg_days, s.n])} /></Card>
        <Card title="Theo nhân viên"><Tbl head={["Nhân viên", "Đang mở", "Giá trị mở", "Đã thắng", "Giá trị thắng", "Thua"]} rows={r.by_owner.map((o) => [o.label, o.open_n, vnd(o.open_value), o.won, vnd(o.won_value), o.lost])} /></Card>
        <Card title="Theo phòng ban"><Tbl head={["Phòng ban", "Đang mở", "Giá trị", "Có trọng số"]} rows={r.by_dept.map((o) => [o.label, o.open_n, vnd(o.open_value), vnd(o.weighted)])} /></Card>
        <Card title="Theo ngành"><Tbl head={["Ngành", "Đang mở", "Giá trị"]} rows={r.by_industry.map((o) => [o.label, o.open_n, vnd(o.open_value)])} /></Card>
        <Card title="Theo nguồn"><Tbl head={["Nguồn", "Tổng", "Đang mở", "Giá trị mở", "Đã thắng"]} rows={r.by_source.map((o) => [o.label, o.n, o.open_n, vnd(o.open_value), o.won])} /></Card>
        <Card title="Theo nhóm sản phẩm / dịch vụ (đang mở)"><Tbl head={["Nhóm", "Số CH", "Giá trị dòng"]} rows={r.by_product.map((o) => [o.label, o.n, vnd(o.value)])} /></Card>
        <Card title="Sức khỏe cơ hội đang mở"><Tbl head={["Phân loại", "Số CH", "Giá trị"]} rows={r.health.map((h) => [HEALTH[h.class]?.label ?? "Chưa đủ dữ liệu", h.count, vnd(h.value)])} /></Card>
      </div>
      <Card title="Phân tích thắng / thua" testId="winloss">
        <div className="grid gap-4 lg:grid-cols-2">
          <div><p className="mb-1 text-sm font-medium">Lý do thua</p><Tbl head={["Lý do", "Số CH", "Giá trị"]} rows={wl.lost_reasons.map((l) => [LOST_REASONS[l.code] ?? l.code, l.count, vnd(l.value)])} /></div>
          <div><p className="mb-1 text-sm font-medium">Lý do thắng</p><Tbl head={["Lý do", "Số CH"]} rows={wl.win_reasons.map((l) => [l.reason, l.count])} /></div>
          <div><p className="mb-1 text-sm font-medium">Thua vào đối thủ</p><Tbl head={["Đối thủ", "Số CH thua"]} rows={wl.by_competitor.map((l) => [l.competitor, l.lost])} /></div>
          <div><p className="mb-1 text-sm font-medium">Tỷ lệ thắng theo nhân viên (cơ hội đóng trong kỳ)</p><Tbl head={["Nhân viên", "Thắng", "Thua", "Tỷ lệ"]} rows={wl.by_owner.map((l) => [l.owner, l.won, l.lost, l.rate !== null ? `${l.rate}%` : "—"])} /></div>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">Chiết khấu trung bình: thắng {r.discount.won_avg_pct ?? "—"}% · thua {r.discount.lost_avg_pct ?? "—"}%. Dời ngày chốt: {r.slippage.count} lần trên {r.slippage.opportunities} cơ hội{r.slippage.avg_days !== null ? ` (TB +${r.slippage.avg_days} ngày)` : ""}.</p></Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Top cơ hội giá trị lớn (đang mở)"><div className={TBL}><table className="w-full text-sm"><tbody className="divide-y">{r.top_deals.map((d) => <tr key={d.id}><td className={td}><Link href={`/co-hoi/${d.id}`} className="font-medium text-primary hover:underline">{d.code} · {d.name}</Link><span className="block text-xs text-muted-foreground">{d.account} · {d.stage} · {d.owner ?? "Chưa giao"}</span></td><td className={cn(td, "text-right tabular-nums")}>{vnd(d.value)}<span className="block text-xs text-muted-foreground">{Number(d.probability)}%</span></td></tr>)}</tbody></table></div></Card>
        <Card title="Nhân viên có giá trị thắng cao nhất (kỳ)"><Tbl head={["Nhân viên", "Số CH thắng", "Giá trị thắng"]} rows={r.top_owners.map((o) => [o.owner ?? "—", o.won, vnd(o.won_value)])} />
          {costOk && r.profit ? <p className="mt-3 text-sm">Lợi nhuận gộp dự kiến: đang mở {vnd(r.profit.open_profit)} · đã thắng trong kỳ {vnd(r.profit.won_profit)}</p> : null}</Card>
      </div>
      <Card title="Chất lượng dữ liệu (cơ hội đang mở)" testId="quality"><ul className="grid gap-1 text-sm sm:grid-cols-2">{[["Đang mở", r.quality.open], ["Thiếu ngày dự kiến chốt", r.quality.no_close_date], ["Thiếu bước tiếp theo", r.quality.no_next_step], ["Thiếu người liên hệ", r.quality.no_contact], ...Object.entries(r.quality).filter(([k]) => !["open", "no_close_date", "no_next_step", "no_contact"].includes(k)).map(([k, v]) => [k, v])]
        .map(([l, v]) => <li key={String(l)} className="flex justify-between gap-2 border-b py-1"><span className="text-muted-foreground">{l}</span><span className="tabular-nums">{v as number}</span></li>)}</ul></Card>
    </div>
  );
}
export async function AnalyticsView({ from, to, costOk }: { from?: string; to?: string; costOk: boolean }) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("opportunity_report", { p_from: from || null, p_to: to || null });
  if (error) return <Alert tone="error">Không tải được báo cáo: {error.message}</Alert>;
  return <ReportBody r={data as Report} costOk={costOk} />;
}

