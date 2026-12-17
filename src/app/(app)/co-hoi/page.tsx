import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Archive, BarChart3, CalendarDays, Download, FileSpreadsheet, GanttChart, KanbanSquare, LineChart, PieChart, Plus, Settings2, Table2 } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadLookups } from "@/lib/entities";
import { DEFAULT_COLS, UUID_RE, type Label } from "@/lib/opp-ui";
import { getOppKpis, getOppList, getOppPrefs, getOppViews, oppParams, parseOppQuery } from "@/lib/opportunities";
import { PageHeader } from "@/components/ui/page-header";
import { ExcelDailyPicker } from "@/components/excel-daily-picker";
import { EmptyState } from "@/components/ui/alert";
import { NoAccess } from "@/components/data-table";
import { Pager } from "@/components/hr/ui";
import { OppForm } from "@/components/opportunities/opp-forms";
import { OppTable } from "@/components/opportunities/opp-table";
import { OppBoard } from "@/components/opportunities/board";
import { Opportunity360 } from "@/components/opportunities/opportunity360";
import { PanelShell } from "@/components/accounts/panel-shell";
import { FilterPanel, KpiStrip, PipelineChart, QuickViewChips } from "@/components/opportunities/list-parts";
import { ColumnPicker, KpiPicker, SearchBox, ViewsMenu } from "@/components/opportunities/toolbar";
import { AnalyticsView, CalendarView, ForecastView, TimelineView } from "@/components/opportunities/views";
import { cn } from "@/lib/utils";
import { CreateDialog } from "@/components/create-dialog";

export const metadata: Metadata = { title: "Cơ hội" };
type SP = Record<string, string | undefined>;
const btn = "inline-flex h-10 items-center gap-2 rounded-lg border bg-card px-3.5 text-sm font-medium hover:bg-muted";

export default async function OpportunitiesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [ctx, sp] = await Promise.all([requireContext(), searchParams]);
  if (!can(ctx, "crm.view")) return <div className="mx-auto max-w-3xl"><PageHeader title="Cơ hội" /><div className="mt-5"><NoAccess what="Cơ hội" /></div></div>;
  const prefs = await getOppPrefs();
  if (Object.keys(sp).length === 0 && prefs.defaultView) redirect(`/co-hoi?${prefs.defaultView}`);

  const costOk = can(ctx, "opportunities.view_cost");
  const cols0 = prefs.columns?.length ? prefs.columns : DEFAULT_COLS;
  const q = parseOppQuery(sp, ctx.user_id, cols0);
  const supabase = await createSupabaseServerClient();
  // Nhắc việc / chụp snapshot tự động (idempotent, có tick giới hạn; chỉ chạy với người có quyền xem toàn bộ): không chặn trang nếu lỗi
  await supabase.rpc("run_opportunity_automations", { p_force: false });
  const [list, kpis, L, views, { data: lb }, { data: stg }] = await Promise.all([
    getOppList(q), getOppKpis(q.kFrom || undefined, q.kTo || undefined), loadLookups(["people", "industries", "departments", "accounts", "lead_sources", "price_books", "products", "product_categories"]), getOppViews(ctx.user_id),
    supabase.from("contact_labels").select("id, name, color").order("name"),
    supabase.from("pipeline_stages").select("id, name, kind, position, pipeline_id").order("position"),
  ]);
  const labels = (lb ?? []) as Label[];
  const stages = (stg ?? []) as { id: string; name: string; kind: string; position: number; pipeline_id: string }[];
  const stageOpts = stages.filter((s, i, a) => !q.pipeline ? a.findIndex((x) => x.name === s.name) === i : s.pipeline_id === q.pipeline).map((s): [string, string] => [s.id, s.name]);
  const canWrite = can(ctx, "crm.manage");
  const caps = { write: canWrite, assign: can(ctx, "crm.assign"), archive: can(ctx, "crm.archive"), export: can(ctx, "crm.export"), cost: costOk };
  const rows = list.rows;
  const selectedId = sp.chon && UUID_RE.test(sp.chon) ? sp.chon : null;
  const selectedTab = sp.tab ?? "tong-quan";
  const here = oppParams(q, {}, cols0);
  const P = (over: Partial<typeof q>, extra: Record<string, string | undefined> = {}) => `/co-hoi${oppParams({ ...q, page: 1, ...over }, extra, cols0) || "?loc="}`;
  const openHref = (id: string, t?: string) => `/co-hoi${oppParams(q, { chon: id, tab: t && t !== "tong-quan" ? t : undefined }, cols0)}`;
  const rowHrefs = Object.fromEntries(rows.map((r) => [r.id, openHref(r.id, selectedTab)]));
  const sortLinks = Object.fromEntries(["name", "code", "account", "stage", "owner", "value", "probability", "weighted", "close", "closed", "days_in_stage", "cycle", "priority", "health", "activity", "created", "updated", "margin", "profit", "quotes"]
    .map((k) => [k, P({ sort: k, dir: q.sort === k && q.dir === "asc" ? "desc" : "asc" })]));
  const activeFilters = [q.stages.length, q.kind, q.pipeline, q.type, q.source, q.account, q.contact, q.industry, q.owner, q.dept, q.product, q.category, q.priority, q.forecast, q.health, q.label, q.valueMin, q.valueMax, q.profitMin, q.profitMax,
    q.probMin, q.probMax, q.closeFrom, q.closeTo, q.closedFrom, q.closedTo, q.createdFrom, q.createdTo, q.activityFrom, q.activityTo, q.overdue, q.stale, q.noQuote, q.noDm, q.needsApproval, q.near].filter(Boolean).length;
  const exportBase = `/co-hoi/xuat${here}`;
  const closeHref = `/co-hoi${here || "?loc="}`;
  const people = L.people ?? [];
  const selectedRow = selectedId ? rows.find((r) => r.id === selectedId) : undefined;
  const month = /^\d{4}-\d{2}$/.test(sp.thang ?? "") ? sp.thang! : ctx.today.slice(0, 7);
  const table = q.display === "bang";
  const modeLink = (m: typeof q.display, label: string, icon: React.ReactNode) => (
    <Link href={P({ display: m })} aria-current={q.display === m ? "true" : undefined} data-testid={`mode-${m}`} className={cn("inline-flex h-10 items-center gap-1.5 px-3", q.display === m ? "bg-primary-soft text-primary" : "hover:bg-muted")}>{icon}{label}</Link>
  );

  return (
    <div className="mx-auto flex max-w-[110rem] flex-col gap-4" data-testid="opportunities-page">
      <nav aria-label="Đường dẫn" className="text-xs text-muted-foreground"><Link href="/" className="hover:text-foreground">Trang chủ</Link> / <Link href="/tai-khoan" className="hover:text-foreground">CRM</Link> / <span className="text-foreground">Cơ hội</span></nav>
      <PageHeader title="Cơ hội kinh doanh" eyebrow={q.archived ? "Đã lưu trữ" : "Sales Pipeline 360"} description="Pipeline nhiều giai đoạn, dự báo doanh thu, báo giá, phê duyệt, hợp đồng và chuyển thành dự án — một nguồn số liệu duy nhất."
        actions={<>
          {caps.export ? <a href={exportBase} className={btn} data-testid="export-csv"><Download className="size-4" aria-hidden />Xuất CSV</a> : null}
          {caps.export ? <a href={`${exportBase}${exportBase.includes("?") ? "&" : "?"}dinhdang=xlsx`} className={btn} data-testid="export-xlsx"><FileSpreadsheet className="size-4" aria-hidden />Xuất Excel</a> : null}
          {caps.export ? <a href={`${exportBase}${exportBase.includes("?") ? "&" : "?"}dinhdang=xlsx&theongay=1`} className={btn} data-testid="export-xlsx-daily"><FileSpreadsheet className="size-4" aria-hidden />Excel theo ngày</a> : null}
          {caps.export ? <ExcelDailyPicker baseUrl={exportBase} defaultDay={ctx.today} /> : null}
          <Link href="/co-hoi/bao-cao" className={btn} data-testid="open-report"><BarChart3 className="size-4" aria-hidden />Báo cáo</Link>
          {can(ctx, "opportunities.pipeline_config") || can(ctx, "opportunities.automation") ? <Link href="/co-hoi/cau-hinh" className={btn} data-testid="open-settings"><Settings2 className="size-4" aria-hidden />Cấu hình</Link> : null}
          {caps.archive ? <Link href={P({ archived: !q.archived })} className={btn} data-testid="toggle-archived"><Archive className="size-4" aria-hidden />{q.archived ? "Đang xem: Lưu trữ" : "Lưu trữ"}</Link> : null}
          {canWrite ? <Link href={`/co-hoi${oppParams(q, { tao: "1" }, cols0)}`} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover" data-testid="create-opportunity"><Plus className="size-4" aria-hidden />Thêm cơ hội</Link> : null}
        </>} />

      {sp.tao === "1" && canWrite ? (
        <CreateDialog label="Tạo cơ hội mới" autoOpen bare wide>
          <section data-testid="create-panel" aria-label="Tạo cơ hội mới">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-base font-semibold">Thêm cơ hội</h2><Link href={closeHref} className="text-sm text-muted-foreground hover:text-foreground">Đóng</Link></div>
          <OppForm mode="create" accounts={L.accounts ?? []} contacts={[]} people={people} sources={L.lead_sources ?? []} priceBooks={L.price_books ?? []} pipelines={[]} canAssign={caps.assign} defaultAccount={sp.kh && UUID_RE.test(sp.kh) ? sp.kh : undefined} />
        </section>
        </CreateDialog>
      ) : null}

      {!q.archived ? <KpiStrip shown={prefs.kpis} data={kpis} q={q} /> : null}
      {!q.archived && table ? <PipelineChart stages={list.stages} q={q} /> : null}
      <QuickViewChips q={q} counts={list.counts} />

      <div className="flex flex-wrap items-center gap-2" data-testid="toolbar">
        <SearchBox defaultValue={q.q} />
        <div className="inline-flex flex-wrap overflow-hidden rounded-lg border bg-card text-sm font-medium" role="group" aria-label="Kiểu hiển thị">
          {modeLink("bang", "Danh sách", <Table2 className="size-4" aria-hidden />)}<span className="border-l" />{modeLink("kanban", "Kanban", <KanbanSquare className="size-4" aria-hidden />)}<span className="border-l" />
          {can(ctx, "opportunities.forecast_view") ? <>{modeLink("du-bao", "Dự báo", <LineChart className="size-4" aria-hidden />)}<span className="border-l" /></> : null}
          {modeLink("lich", "Lịch", <CalendarDays className="size-4" aria-hidden />)}<span className="border-l" />{modeLink("phan-tich", "Phân tích", <PieChart className="size-4" aria-hidden />)}<span className="border-l" />{modeLink("dong-thoi-gian", "Dòng thời gian", <GanttChart className="size-4" aria-hidden />)}
        </div>
        {table ? <ColumnPicker cols={q.cols} costOk={costOk} /> : null}
        <KpiPicker shown={prefs.kpis} />
        <ViewsMenu views={views} params={here} canShare={canWrite} defaultView={prefs.defaultView} />
      </div>
      <FilterPanel q={q} people={people} accounts={L.accounts ?? []} industries={L.industries ?? []} depts={L.departments ?? []} sources={L.lead_sources ?? []} labels={labels.map((l): [string, string] => [l.id, l.name])}
        stages={stageOpts} products={L.products ?? []} categories={L.product_categories ?? []} costOk={costOk} activeCount={activeFilters} />

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground" data-testid="list-summary">
        <span data-testid="list-total">{list.total.toLocaleString("vi-VN")} cơ hội{q.q ? ` khớp "${q.q}"` : ""} · Giá trị {new Intl.NumberFormat("vi-VN").format(Math.round(list.sums.value))} ₫ · Kỳ vọng {new Intl.NumberFormat("vi-VN").format(Math.round(list.sums.weighted))} ₫</span>
        <span className="text-xs">{q.mode === "or" ? "Đang kết hợp điều kiện theo OR" : "Kết hợp điều kiện theo AND"}</span>
      </div>

      {q.display === "du-bao" ? (
        <ForecastView sp={sp} canView={can(ctx, "opportunities.forecast_view")} canAdjust={can(ctx, "opportunities.forecast_adjust")} people={people} />
      ) : q.display === "phan-tich" ? (
        <AnalyticsView from={sp.kt_tu} to={sp.kt_den} costOk={costOk} />
      ) : rows.length === 0 && q.display !== "kanban" ? (
        <EmptyState title={q.q || activeFilters || q.view ? "Không có cơ hội phù hợp" : q.archived ? "Chưa có cơ hội nào được lưu trữ" : "Chưa có cơ hội nào"}
          description={q.q || activeFilters || q.view ? "Thử bỏ bớt bộ lọc hoặc đổi từ khóa tìm kiếm." : canWrite ? "Bấm “Thêm cơ hội” hoặc chuyển đổi từ Lead để bắt đầu." : undefined}>
          {q.q || activeFilters || q.view ? <Link href="/co-hoi?loc=" className={btn}>Xóa mọi bộ lọc</Link> : null}
        </EmptyState>
      ) : q.display === "kanban" ? (
        <>
          <p className="text-xs text-muted-foreground">Kéo thẻ sang cột khác để đổi giai đoạn — hệ thống kiểm tra quyền, điều kiện, trường bắt buộc và phê duyệt; nếu không đạt thẻ sẽ trở về và hiển thị lý do. Thắng / Thua cần nhập thông tin trong chi tiết cơ hội.</p>
          <OppBoard key={`${q.q}|${list.total}|${(list.board ?? []).map((b) => b.count).join(",")}`} columns={list.board ?? []} hrefs={Object.fromEntries((list.board ?? []).flatMap((b) => b.cards.map((c) => [c.id, openHref(c.id, selectedTab)])))} canWrite={canWrite && !q.archived} today={ctx.today} />
        </>
      ) : q.display === "lich" ? (
        <CalendarView rows={rows} month={month} hrefFor={(m) => P({ display: "lich" }, { thang: m })} openHref={(id) => openHref(id, selectedTab)} />
      ) : q.display === "dong-thoi-gian" ? (
        <TimelineView rows={rows} openHref={(id) => openHref(id, selectedTab)} today={ctx.today} />
      ) : (
        <OppTable rows={rows} cols={q.cols} archived={q.archived} sortLinks={sortLinks} sort={q.sort} dir={q.dir} openHref={rowHrefs} selectedId={selectedId} people={people}
          stages={stages.filter((s, i, a) => a.findIndex((x) => x.name === s.name) === i).map((s) => ({ id: s.id, name: s.name, kind: s.kind }))} labels={labels} caps={caps} exportHref={exportBase} today={ctx.today} />
      )}

      {table ? <Pager total={list.total} page={q.page} size={q.size} href={(p) => P({ page: p })} /> : null}
      {table ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">Số dòng / trang:
          {[10, 20, 50, 100].map((n) => <Link key={n} href={P({ size: n })} aria-current={q.size === n ? "true" : undefined} className={cn("rounded px-1.5 py-0.5", q.size === n ? "bg-primary-soft font-medium text-primary" : "hover:bg-muted")}>{n}</Link>)}
        </div>
      ) : null}
      {q.display !== "bang" && q.display !== "kanban" && list.total > 500 && (q.display === "lich" || q.display === "dong-thoi-gian") ? <p className="text-xs text-muted-foreground">Chỉ hiển thị 500/{list.total} cơ hội đầu theo bộ lọc.</p> : null}

      {selectedId ? (
        <PanelShell kind="opportunity" id={selectedId} closeHref={closeHref} fullHref={`/co-hoi/${selectedId}`} title={selectedRow?.name ?? "cơ hội"}>
          <Opportunity360 id={selectedId} tab={selectedTab} variant="panel" ctx={ctx} sp={sp} tabHref={(k) => openHref(selectedId, k)} />
        </PanelShell>
      ) : null}
    </div>
  );
}
