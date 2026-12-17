import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Download, FileSpreadsheet, Truck, Users, Factory } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadLookups } from "@/lib/entities";
import { listParams, parseListQuery } from "@/lib/sales-list";
import { UUID_RE } from "@/lib/sales-ui";
import { getMetricKpis, getSalesPrefs, getSalesViews } from "@/lib/sales-data";
import { getOrderKpis, getOrderList } from "@/lib/orders";
import { orderCfg, VIEW_MODES } from "@/lib/order-ui";
import { PageHeader } from "@/components/ui/page-header";
import { ExcelDailyPicker } from "@/components/excel-daily-picker";
import { EmptyState } from "@/components/ui/alert";
import { NoAccess } from "@/components/data-table";
import { Pager } from "@/components/hr/ui";
import { PanelShell } from "@/components/accounts/panel-shell";
import { SalesGrid } from "@/components/sales/grid";
import { SalesColumnPicker, SalesKpiPicker, SalesSearch, SalesViewsMenu } from "@/components/sales/toolbar";
import { SalesFilterPanel, SalesKpiStrip, SalesQuickViews } from "@/components/sales/parts";
import { Order360 } from "@/components/orders/order360";
import { OrderBoard, OrderCalendar, OrderTimeline } from "@/components/orders/order-views";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Đơn hàng" };
type SP = Record<string, string | undefined>;
const btn = "inline-flex h-10 items-center gap-2 rounded-lg border bg-card px-3.5 text-sm font-medium hover:bg-muted";

export default async function OrdersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [ctx, sp] = await Promise.all([requireContext(), searchParams]);
  if (!can(ctx, "crm.view")) return <div className="mx-auto max-w-3xl"><PageHeader title="Đơn hàng" /><div className="mt-5"><NoAccess what="Đơn hàng" /></div></div>;
  const supabase = await createSupabaseServerClient();
  const kpis = await getMetricKpis("order");
  const base = orderCfg();
  const prefs = await getSalesPrefs(base, kpis);
  if (Object.keys(sp).length === 0 && prefs.defaultView) redirect(`/don-hang?${prefs.defaultView}`);
  const [L, { data: dp }] = await Promise.all([loadLookups(["people", "accounts"]), supabase.from("departments").select("id, name").order("name")]);
  const cfg = orderCfg({ people: L.people ?? [], accounts: L.accounts ?? [], depts: (dp ?? []).map((d) => [d.id as string, d.name as string]) });
  const cols0 = prefs.columns?.length ? prefs.columns : cfg.defaultCols;
  const q0 = parseListQuery(sp, cfg, ctx.user_id, cols0);
  const mode = VIEW_MODES.some((v) => v.key === sp.xem) ? sp.xem! : "danh-sach";
  const q = mode === "danh-sach" ? q0 : { ...q0, page: 1, size: 100 };
  const [list, kpiData, views] = await Promise.all([getOrderList(q, cfg), getOrderKpis(q.kFrom || undefined, q.kTo || undefined), getSalesViews("order", ctx.user_id)]);
  const costOk = can(ctx, "orders.view_cost"), canExport = can(ctx, "crm.export");
  const rows = list.rows as (Record<string, unknown> & { id: string })[];
  const selectedId = sp.chon && UUID_RE.test(sp.chon) ? sp.chon : null;
  const selectedTab = sp.tab ?? "tong-quan";
  const keepX = mode === "danh-sach" ? {} : { xem: mode };
  const here = listParams(q0, keepX, cfg, cols0);
  const P = (over: Partial<typeof q0>, extra: Record<string, string | undefined> = {}) => `/don-hang${listParams({ ...q0, page: 1, ...over }, { ...keepX, ...extra }, cfg, cols0) || "?loc="}`;
  const openHref = (id: string, t?: string) => `/don-hang${listParams(q0, { ...keepX, chon: id, tab: t && t !== "tong-quan" ? t : undefined, thang: sp.thang }, cfg, cols0)}`;
  const rowHrefs = Object.fromEntries(rows.map((r) => [r.id, openHref(r.id, selectedTab)]));
  const sortLinks = Object.fromEntries(cfg.sorts.map((k) => [k, P({ sort: k, dir: q0.sort === k && q0.dir === "asc" ? "desc" : "asc" })]));
  const activeFilters = Object.keys(q0.f).length;
  const exportBase = `/don-hang/xuat${here}`;
  const closeHref = `/don-hang${here || "?loc="}`;
  const selectedRow = selectedId ? rows.find((r) => r.id === selectedId) : undefined;
  const fmt = (n: number | undefined) => new Intl.NumberFormat("vi-VN").format(Math.round(n ?? 0));
  const month = /^\d{4}-\d{2}$/.test(sp.thang ?? "") ? sp.thang! : new Date().toISOString().slice(0, 7);
  const shift = (d: number) => { const [y, m] = month.split("-").map(Number) as [number, number]; const t = new Date(Date.UTC(y, m - 1 + d, 1)); return t.toISOString().slice(0, 7); };
  const modeHref = (k: string) => `/don-hang${listParams(q0, k === "danh-sach" ? {} : { xem: k }, cfg, cols0) || (k === "danh-sach" ? "?loc=" : `?xem=${k}`)}`;
  return (
    <div className="mx-auto flex max-w-[110rem] flex-col gap-4" data-testid="orders-page">
      <nav aria-label="Đường dẫn" className="text-xs text-muted-foreground"><Link href="/" className="hover:text-foreground">Trang chủ</Link> / <Link href="/tai-khoan" className="hover:text-foreground">Bán hàng</Link> / <span className="text-foreground">Đơn hàng</span></nav>
      <PageHeader title="Đơn hàng" eyebrow="Order Management 360" description="Phân bổ số lượng từ hợp đồng (không vượt cam kết), kế hoạch WBS, nguồn lực, sản xuất & video, kiểm tra chất lượng, chỉnh sửa, bàn giao và nghiệm thu — nghiệm thu ghi vào sổ chung của hợp đồng."
        actions={<>
          {canExport ? <a href={exportBase} className={btn} data-testid="export-csv"><Download className="size-4" aria-hidden />Xuất CSV</a> : null}
          {canExport ? <a href={`${exportBase}${exportBase.includes("?") ? "&" : "?"}dinhdang=xlsx`} className={btn} data-testid="export-xlsx"><FileSpreadsheet className="size-4" aria-hidden />Xuất Excel</a> : null}
          {canExport ? <a href={`${exportBase}${exportBase.includes("?") ? "&" : "?"}dinhdang=xlsx&theongay=1`} className={btn} data-testid="export-xlsx-daily"><FileSpreadsheet className="size-4" aria-hidden />Excel theo ngày</a> : null}
          {canExport ? <ExcelDailyPicker baseUrl={exportBase} defaultDay={ctx.today} /> : null}
          <Link href="/don-hang/san-xuat" className={btn} data-testid="open-production"><Factory className="size-4" aria-hidden />Bảng sản xuất</Link>
          <Link href="/don-hang/ban-giao" className={btn} data-testid="open-delivery"><Truck className="size-4" aria-hidden />Trung tâm bàn giao</Link>
          <Link href="/don-hang/tai-cong-viec" className={btn} data-testid="open-workload"><Users className="size-4" aria-hidden />Tải công việc</Link>
        </>} />
      <SalesKpiStrip shown={prefs.kpis} kpis={kpis} data={kpiData} q={q0} cfg={cfg} tid="kpi-strip" />
      <SalesQuickViews q={q0} counts={list.counts} cfg={cfg} />
      <div className="flex flex-wrap items-center gap-2" data-testid="toolbar">
        <SalesSearch defaultValue={q0.q} hint={cfg.searchHint} testId="order-search" />
        <SalesColumnPicker cols={q0.cols} cfg={cfg} costOk={costOk} />
        <SalesKpiPicker shown={prefs.kpis} kpis={kpis.map((k) => ({ key: k.key, label: k.label }))} prefix={cfg.prefix} />
        <SalesViewsMenu views={views} params={here} canShare={can(ctx, "crm.manage")} defaultView={prefs.defaultView} cfg={cfg} />
        <nav aria-label="Kiểu xem" className="ml-auto flex rounded-lg border bg-card p-0.5 text-sm" data-testid="view-modes">{VIEW_MODES.map((v) => <Link key={v.key} href={modeHref(v.key)} aria-current={mode === v.key ? "page" : undefined} data-testid={`mode-${v.key}`} className={cn("rounded-md px-3 py-1.5", mode === v.key ? "bg-primary-soft font-medium text-primary" : "text-muted-foreground hover:text-foreground")}>{v.label}</Link>)}</nav>
      </div>
      <SalesFilterPanel q={q0} cfg={cfg} filters={cfg.filters} activeCount={activeFilters} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground" data-testid="list-summary">
        <span data-testid="list-total">{list.total.toLocaleString("vi-VN")} đơn hàng{q0.q ? ` khớp "${q0.q}"` : ""} · Giá trị {fmt(list.sums.total)} ₫ · Đã nghiệm thu {fmt(list.sums.accepted)} ₫</span>
        <span className="text-xs">{q0.mode === "or" ? "Đang kết hợp điều kiện theo OR" : "Kết hợp điều kiện theo AND"}</span>
      </div>
      {rows.length === 0 ? (
        <EmptyState title={q0.q || activeFilters || q0.view ? "Không có đơn hàng phù hợp" : "Chưa có đơn hàng nào"} description={q0.q || activeFilters || q0.view ? "Thử bỏ bớt bộ lọc hoặc đổi từ khóa tìm kiếm." : "Đơn hàng được tạo từ hợp đồng đang hiệu lực (tab Đơn hàng & dự án)."}>
          {q0.q || activeFilters || q0.view ? <Link href="/don-hang?loc=" className={btn}>Xóa mọi bộ lọc</Link> : <Link href="/hop-dong" className={btn}>Đến trang Hợp đồng</Link>}
        </EmptyState>
      ) : mode === "bang" ? <OrderBoard rows={rows as never} href={(id) => openHref(id)} />
        : mode === "lich" ? <OrderCalendar rows={rows as never} month={month} href={(id) => openHref(id)} prev={`/don-hang${listParams(q0, { xem: "lich", thang: shift(-1) }, cfg, cols0)}`} next={`/don-hang${listParams(q0, { xem: "lich", thang: shift(1) }, cfg, cols0)}`} />
        : mode === "dong-thoi-gian" ? <OrderTimeline rows={rows as never} href={(id) => openHref(id)} />
        : <SalesGrid rows={rows} cols={q0.cols} cfg={cfg} sortLinks={sortLinks} sort={q0.sort} dir={q0.dir} openHref={rowHrefs} selectedId={selectedId} exportHref={canExport ? exportBase : null} costOk={costOk} testId="order-table" />}
      {mode === "danh-sach" ? <><Pager total={list.total} page={q0.page} size={q0.size} href={(p) => P({ page: p })} />
        <div className="flex items-center gap-2 text-xs text-muted-foreground">Số dòng / trang:
          {[10, 20, 50, 100].map((n) => <Link key={n} href={P({ size: n })} aria-current={q0.size === n ? "true" : undefined} className={cn("rounded px-1.5 py-0.5", q0.size === n ? "bg-primary-soft font-medium text-primary" : "hover:bg-muted")}>{n}</Link>)}</div></> : null}
      {selectedId ? (
        <PanelShell kind="order" id={selectedId} closeHref={closeHref} fullHref={`/don-hang/${selectedId}`} title={String(selectedRow?.code ?? "đơn hàng")}>
          <Order360 id={selectedId} tab={selectedTab} variant="panel" ctx={ctx} tabHref={(k) => openHref(selectedId, k)} />
        </PanelShell>
      ) : null}
    </div>
  );
}
