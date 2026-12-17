import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Archive, BarChart3, Download, FileSpreadsheet, KanbanSquare, LayoutGrid, Plus, Settings2, Table2 } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadLookups } from "@/lib/entities";
import { DEFAULT_COLS, STAGES, UUID_RE, vnd, type AccountRow } from "@/lib/account-ui";
import { accountParams, getAccountList, getAccountViews, getKpis, getPrefs, parseAccountQuery } from "@/lib/accounts";
import { PageHeader } from "@/components/ui/page-header";
import { ExcelDailyPicker } from "@/components/excel-daily-picker";
import { EmptyState } from "@/components/ui/alert";
import { NoAccess } from "@/components/data-table";
import { Pager } from "@/components/hr/ui";
import { KanbanBoard, type KanbanColumn } from "@/components/kanban-board";
import { AccountForm } from "@/components/accounts/customer-forms";
import { AccountTable } from "@/components/accounts/account-table";
import { Customer360 } from "@/components/accounts/customer360";
import { PanelShell } from "@/components/accounts/panel-shell";
import { AccountCards, FilterPanel, KpiStrip, QuickViewChips } from "@/components/accounts/list-parts";
import { ColumnPicker, KpiPicker, SearchBox, ViewsMenu } from "@/components/accounts/toolbar";
import { cn } from "@/lib/utils";
import { CreateDialog } from "@/components/create-dialog";

export const metadata: Metadata = { title: "Tài khoản khách hàng" };
type SP = Record<string, string | undefined>;

const btn = "inline-flex h-10 items-center gap-2 rounded-lg border bg-card px-3.5 text-sm font-medium hover:bg-muted";

export default async function AccountsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [ctx, sp] = await Promise.all([requireContext(), searchParams]);
  if (!can(ctx, "crm.view")) return <div className="mx-auto max-w-3xl"><PageHeader title="Tài khoản khách hàng" /><div className="mt-5"><NoAccess what="Tài khoản khách hàng" /></div></div>;
  const prefs = await getPrefs();
  // Chế độ xem mặc định của riêng người dùng: chỉ áp dụng khi mở trang trống (không có tham số nào)
  if (Object.keys(sp).length === 0 && prefs.defaultView) redirect(`/tai-khoan?${prefs.defaultView}`);

  const q = parseAccountQuery(sp, ctx.user_id, prefs.columns ?? DEFAULT_COLS);
  const [list, kpis, L, views] = await Promise.all([getAccountList(q), getKpis(), loadLookups(["people", "industries", "departments"]), getAccountViews(ctx.user_id)]);
  const canWrite = can(ctx, "crm.manage");
  const caps = { write: canWrite, assign: can(ctx, "crm.assign"), archive: can(ctx, "crm.archive"), export: can(ctx, "crm.export") };
  const moneyOk = Boolean(kpis.money_ok);
  const rows = list.rows;
  const selectedId = sp.chon && UUID_RE.test(sp.chon) ? sp.chon : null;
  const selectedTab = sp.tab ?? "tong-quan";
  const here = accountParams(q, {}, prefs.columns ?? DEFAULT_COLS);
  const P = (over: Partial<typeof q>, extra: Record<string, string | undefined> = {}) => `/tai-khoan${accountParams({ ...q, page: 1, ...over }, extra, prefs.columns ?? DEFAULT_COLS) || "?loc="}`;
  const openHref = (id: string, t?: string) => `/tai-khoan${accountParams(q, { chon: id, tab: t && t !== "tong-quan" ? t : undefined }, prefs.columns ?? DEFAULT_COLS)}`;
  const rowHrefs = Object.fromEntries(rows.map((r) => [r.id, openHref(r.id, selectedTab)]));
  const sortLinks = Object.fromEntries(["name", ...["code", "type", "stage", "priority", "owner", "score", "revenue", "debt", "contracts", "projects", "interaction", "care", "created", "updated", "industry", "province", "value"]]
    .map((k) => [k, P({ sort: k, dir: q.sort === k && q.dir === "asc" ? "desc" : "asc" })]));
  const activeFilters = [q.types.length, q.stages.length, q.owner, q.dept, q.segment, q.priority, q.industry, q.province, q.tier, q.revMin, q.revMax, q.debtMin, q.debtMax, q.valMin, q.valMax,
    q.scoreMin, q.scoreMax, q.createdFrom, q.createdTo, q.interactFrom, q.interactTo, q.uncared, q.expiring, q.overdue].filter(Boolean).length;
  const exportHref = `/tai-khoan/xuat${here}`;
  const closeHref = `/tai-khoan${here || "?loc="}`;

  let industries: [string, string][] = [];
  let sources: [string, string][] = [];
  if (sp.tao === "1" && canWrite) {
    const supabase = await createSupabaseServerClient();
    const [{ data: ind }, { data: src }] = await Promise.all([supabase.from("industries").select("id, name").eq("is_active", true).order("name"), supabase.from("lead_sources").select("id, name").order("name")]);
    industries = (ind ?? []).map((r) => [r.id as string, r.name as string]);
    sources = (src ?? []).map((r) => [r.id as string, r.name as string]);
  } else industries = (L.industries ?? []);

  const kanbanCols: KanbanColumn[] = STAGES.map((s) => ({
    value: s.key, label: s.label, color: s.color,
    cards: rows.filter((r: AccountRow) => r.type === "customer" && r.stage === s.key).map((r) => ({
      id: r.id, title: r.name, sub: `${r.code} · ${r.owner_name ?? "Chưa giao"}`,
      meta: [r.scored && r.score !== null ? `Điểm ${r.score}` : "Chưa đủ dữ liệu", r.money_ok ? vnd(r.revenue, true) : null].filter(Boolean).join(" · "), href: openHref(r.id, selectedTab),
    })),
  }));
  const selectedRow = selectedId ? rows.find((r) => r.id === selectedId) : undefined;
  const modeLink = (m: "bang" | "kanban" | "the", label: string, icon: React.ReactNode) => (
    <Link href={P({ display: m })} aria-current={q.display === m ? "true" : undefined} data-testid={`mode-${m}`} className={cn("inline-flex h-10 items-center gap-1.5 px-3", q.display === m ? "bg-primary-soft text-primary" : "hover:bg-muted")}>{icon}{label}</Link>
  );

  return (
    <div className="mx-auto flex max-w-[110rem] flex-col gap-4" data-testid="accounts-page">
      <PageHeader title="Tài khoản khách hàng" eyebrow={q.archived ? "Đã lưu trữ" : "Customer 360"} description="Trung tâm quản lý khách hàng: số liệu, vòng đời, người phụ trách, hợp đồng, dự án và công nợ."
        actions={<>
          {caps.export ? <a href={exportHref} className={btn} data-testid="export-csv"><Download className="size-4" aria-hidden />Xuất CSV</a> : null}
          {caps.export ? <a href={`${exportHref}${exportHref.includes("?") ? "&" : "?"}dinhdang=xlsx`} className={btn} data-testid="export-xlsx"><FileSpreadsheet className="size-4" aria-hidden />Xuất Excel</a> : null}
          {caps.export ? <a href={`${exportHref}${exportHref.includes("?") ? "&" : "?"}dinhdang=xlsx&theongay=1`} className={btn} data-testid="export-xlsx-daily"><FileSpreadsheet className="size-4" aria-hidden />Excel theo ngày</a> : null}
          {caps.export ? <ExcelDailyPicker baseUrl={exportHref} defaultDay={ctx.today} /> : null}
          {canWrite ? <Link href="/nhap-khach-hang/tai-khoan" className={btn} data-testid="import-excel"><FileSpreadsheet className="size-4" aria-hidden />Nhập từ Excel</Link> : null}
          <Link href="/tai-khoan/bao-cao" className={btn} data-testid="open-report"><BarChart3 className="size-4" aria-hidden />Báo cáo</Link>
          {can(ctx, "crm.settings") ? <Link href="/tai-khoan/cau-hinh" className={btn} data-testid="open-settings"><Settings2 className="size-4" aria-hidden />Chấm điểm</Link> : null}
          {caps.archive ? <Link href={P({ archived: !q.archived })} className={btn} data-testid="toggle-archived"><Archive className="size-4" aria-hidden />{q.archived ? "Đang xem: Lưu trữ" : "Lưu trữ"}</Link> : null}
          {canWrite ? <Link href={`/tai-khoan${accountParams(q, { tao: "1" }, prefs.columns ?? DEFAULT_COLS)}`} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover" data-testid="create-account"><Plus className="size-4" aria-hidden />Thêm tài khoản</Link> : null}
        </>} />

      {sp.tao === "1" && canWrite ? (
        <CreateDialog label="Tạo tài khoản mới" autoOpen bare wide>
          <section data-testid="create-panel" aria-label="Tạo tài khoản mới">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-base font-semibold">Thêm tài khoản</h2><Link href={closeHref} className="text-sm text-muted-foreground hover:text-foreground">Đóng</Link></div>
          <AccountForm mode="create" industries={industries} people={L.people ?? []} sources={sources} canAssign={caps.assign} money={moneyOk} />
        </section>
        </CreateDialog>
      ) : null}

      {!q.archived ? <KpiStrip shown={prefs.kpis} data={kpis} q={q} /> : null}
      <QuickViewChips q={q} counts={list.counts} />

      <div className="flex flex-wrap items-center gap-2" data-testid="toolbar">
        <SearchBox defaultValue={q.q} />
        <div className="inline-flex overflow-hidden rounded-lg border bg-card text-sm font-medium" role="group" aria-label="Kiểu hiển thị">
          {modeLink("bang", "Bảng", <Table2 className="size-4" aria-hidden />)}
          <span className="border-l" />{modeLink("kanban", "Kanban", <KanbanSquare className="size-4" aria-hidden />)}
          <span className="border-l" />{modeLink("the", "Thẻ", <LayoutGrid className="size-4" aria-hidden />)}
        </div>
        <ColumnPicker cols={q.cols} moneyOk={moneyOk} />
        <KpiPicker shown={prefs.kpis} moneyOk={moneyOk} />
        <ViewsMenu views={views} params={here} canShare={canWrite} defaultView={prefs.defaultView} />
      </div>
      <FilterPanel q={q} people={L.people ?? []} industries={L.industries ?? []} depts={L.departments ?? []} moneyOk={moneyOk} activeCount={activeFilters} />

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground" data-testid="list-summary">
        <span data-testid="list-total">{list.total.toLocaleString("vi-VN")} tài khoản{q.q ? ` khớp "${q.q}"` : ""}</span>
        {moneyOk && list.sums ? <span className="tabular-nums">Trên tập lọc: HĐ {vnd(list.sums.contract_value, true)} · Doanh thu {vnd(list.sums.revenue, true)} · Công nợ {vnd(list.sums.debt, true)}</span> : null}
      </div>

      {rows.length === 0 ? (
        <EmptyState title={q.q || activeFilters || q.view ? "Không có tài khoản phù hợp" : q.archived ? "Chưa có tài khoản nào được lưu trữ" : "Chưa có tài khoản nào"}
          description={q.q || activeFilters || q.view ? "Thử bỏ bớt bộ lọc hoặc đổi từ khóa tìm kiếm." : canWrite ? "Bấm “Thêm tài khoản” hoặc nhập từ Excel để bắt đầu." : undefined}>
          {q.q || activeFilters || q.view ? <Link href="/tai-khoan?loc=" className={btn}>Xóa mọi bộ lọc</Link> : null}
        </EmptyState>
      ) : q.display === "kanban" ? (
        <>
          <p className="text-xs text-muted-foreground">Kéo thẻ để chuyển giai đoạn vòng đời (chỉ khách hàng). Quy tắc: chuyển sang “Đã ký / Tái ký” cần có hợp đồng đã ký; “Ngừng hợp tác” cần lý do.{list.total > 500 ? ` Chỉ hiển thị 500/${list.total} tài khoản đầu theo bộ lọc.` : ""}</p>
          {caps.write ? <KanbanBoard key={`${q.q}|${rows.length}|${rows.map((r) => r.stage).join("")}`} columns={kanbanCols} rpc="set_account_stage" idArg="p_id" statusArg="p_stage" prompt={{ value: "churned", text: "Lý do ngừng hợp tác?", arg: "p_note" }} revalidate={["/tai-khoan"]} />
            : <KanbanBoard key="ro" columns={kanbanCols.map((c) => ({ ...c, locked: true }))} rpc="set_account_stage" idArg="p_id" statusArg="p_stage" revalidate={["/tai-khoan"]} />}
        </>
      ) : q.display === "the" ? (
        <AccountCards rows={rows} openHref={rowHrefs} selectedId={selectedId} />
      ) : (
        <AccountTable rows={rows} cols={q.cols} moneyOk={moneyOk} archived={q.archived} sortLinks={sortLinks} sort={q.sort} dir={q.dir} openHref={rowHrefs} selectedId={selectedId}
          people={L.people ?? []} caps={caps} exportHref={exportHref} today={ctx.today} />
      )}

      {q.display === "bang" || q.display === "the" ? <Pager total={list.total} page={q.page} size={q.size} href={(p) => P({ page: p })} /> : null}
      {q.display === "bang" ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">Số dòng / trang:
          {[10, 20, 50, 100].map((n) => <Link key={n} href={P({ size: n })} aria-current={q.size === n ? "true" : undefined} className={cn("rounded px-1.5 py-0.5", q.size === n ? "bg-primary-soft font-medium text-primary" : "hover:bg-muted")}>{n}</Link>)}
        </div>
      ) : null}

      {selectedId ? (
        <PanelShell id={selectedId} closeHref={closeHref} fullHref={`/tai-khoan/${selectedId}`} title={selectedRow?.name ?? "khách hàng"}>
          <Customer360 id={selectedId} tab={selectedTab} variant="panel" ctx={ctx} tabHref={(k) => openHref(selectedId, k)} />
        </PanelShell>
      ) : null}
    </div>
  );
}
