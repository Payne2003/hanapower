import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Download, FileSpreadsheet, Settings2, FileStack, RefreshCw } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadLookups } from "@/lib/entities";
import { listParams, parseListQuery } from "@/lib/sales-list";
import { UUID_RE } from "@/lib/sales-ui";
import { getMetricKpis, getSalesPrefs, getSalesViews } from "@/lib/sales-data";
import { getContractKpis, getContractList } from "@/lib/contracts";
import { contractCfg } from "@/lib/contract-ui";
import { PageHeader } from "@/components/ui/page-header";
import { ExcelDailyPicker } from "@/components/excel-daily-picker";
import { EmptyState } from "@/components/ui/alert";
import { NoAccess } from "@/components/data-table";
import { Pager } from "@/components/hr/ui";
import { PanelShell } from "@/components/accounts/panel-shell";
import { SalesGrid } from "@/components/sales/grid";
import { SalesColumnPicker, SalesKpiPicker, SalesSearch, SalesViewsMenu } from "@/components/sales/toolbar";
import { SalesFilterPanel, SalesKpiStrip, SalesQuickViews } from "@/components/sales/parts";
import { Contract360 } from "@/components/contracts/contract360";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Hợp đồng" };
type SP = Record<string, string | undefined>;
const btn = "inline-flex h-10 items-center gap-2 rounded-lg border bg-card px-3.5 text-sm font-medium hover:bg-muted";

export default async function ContractsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [ctx, sp] = await Promise.all([requireContext(), searchParams]);
  if (!can(ctx, "crm.view")) return <div className="mx-auto max-w-3xl"><PageHeader title="Hợp đồng" /><div className="mt-5"><NoAccess what="Hợp đồng" /></div></div>;
  const supabase = await createSupabaseServerClient();
  const kpis = await getMetricKpis("contract");
  const base = contractCfg();
  const prefs = await getSalesPrefs(base, kpis);
  if (Object.keys(sp).length === 0 && prefs.defaultView) redirect(`/hop-dong?${prefs.defaultView}`);
  const [L, { data: dp }] = await Promise.all([loadLookups(["people", "accounts"]), supabase.from("departments").select("id, name").order("name")]);
  const cfg = contractCfg({ people: L.people ?? [], accounts: L.accounts ?? [], depts: (dp ?? []).map((d) => [d.id as string, d.name as string]) });
  const cols0 = prefs.columns?.length ? prefs.columns : cfg.defaultCols;
  const q = parseListQuery(sp, cfg, ctx.user_id, cols0);
  const [list, kpiData, views] = await Promise.all([getContractList(q, cfg), getContractKpis(q.kFrom || undefined, q.kTo || undefined), getSalesViews("contract", ctx.user_id)]);
  const costOk = can(ctx, "contracts.view_cost"), canExport = can(ctx, "crm.export");
  const rows = list.rows as (Record<string, unknown> & { id: string })[];
  const selectedId = sp.chon && UUID_RE.test(sp.chon) ? sp.chon : null;
  const selectedTab = sp.tab ?? "tong-quan";
  const here = listParams(q, {}, cfg, cols0);
  const P = (over: Partial<typeof q>, extra: Record<string, string | undefined> = {}) => `/hop-dong${listParams({ ...q, page: 1, ...over }, extra, cfg, cols0) || "?loc="}`;
  const openHref = (id: string, t?: string) => `/hop-dong${listParams(q, { chon: id, tab: t && t !== "tong-quan" ? t : undefined }, cfg, cols0)}`;
  const rowHrefs = Object.fromEntries(rows.map((r) => [r.id, openHref(r.id, selectedTab)]));
  const sortLinks = Object.fromEntries(cfg.sorts.map((k) => [k, P({ sort: k, dir: q.sort === k && q.dir === "asc" ? "desc" : "asc" })]));
  const activeFilters = Object.keys(q.f).length;
  const exportBase = `/hop-dong/xuat${here}`;
  const closeHref = `/hop-dong${here || "?loc="}`;
  const selectedRow = selectedId ? rows.find((r) => r.id === selectedId) : undefined;
  const fmt = (n: number | undefined) => new Intl.NumberFormat("vi-VN").format(Math.round(n ?? 0));
  return (
    <div className="mx-auto flex max-w-[110rem] flex-col gap-4" data-testid="contracts-page">
      <nav aria-label="Đường dẫn" className="text-xs text-muted-foreground"><Link href="/" className="hover:text-foreground">Trang chủ</Link> / <Link href="/tai-khoan" className="hover:text-foreground">Bán hàng</Link> / <span className="text-foreground">Hợp đồng</span></nav>
      <PageHeader title="Hợp đồng" eyebrow="Contract 360 & CLM" description="Lập từ báo giá khách đã chấp nhận: pháp chế, phê duyệt nhiều bước, chữ ký có bằng chứng, phụ lục, nghĩa vụ, nghiệm thu, thanh toán và gia hạn. Giá trị hiện hành = ban đầu + phụ lục có hiệu lực."
        actions={<>
          {canExport ? <a href={exportBase} className={btn} data-testid="export-csv"><Download className="size-4" aria-hidden />Xuất CSV</a> : null}
          {canExport ? <a href={`${exportBase}${exportBase.includes("?") ? "&" : "?"}dinhdang=xlsx`} className={btn} data-testid="export-xlsx"><FileSpreadsheet className="size-4" aria-hidden />Xuất Excel</a> : null}
          {canExport ? <a href={`${exportBase}${exportBase.includes("?") ? "&" : "?"}dinhdang=xlsx&theongay=1`} className={btn} data-testid="export-xlsx-daily"><FileSpreadsheet className="size-4" aria-hidden />Excel theo ngày</a> : null}
          {canExport ? <ExcelDailyPicker baseUrl={exportBase} defaultDay={ctx.today} /> : null}
          <Link href="/hop-dong/mau" className={btn} data-testid="open-templates"><FileStack className="size-4" aria-hidden />Mẫu & điều khoản</Link>
          <Link href="/hop-dong/gia-han" className={btn} data-testid="open-renewals"><RefreshCw className="size-4" aria-hidden />Trung tâm gia hạn</Link>
          {can(ctx, "sales.config") ? <Link href="/hop-dong/cau-hinh" className={btn} data-testid="open-settings"><Settings2 className="size-4" aria-hidden />Cấu hình</Link> : null}
        </>} />
      <SalesKpiStrip shown={prefs.kpis} kpis={kpis} data={kpiData} q={q} cfg={cfg} tid="kpi-strip" />
      <SalesQuickViews q={q} counts={list.counts} cfg={cfg} />
      <div className="flex flex-wrap items-center gap-2" data-testid="toolbar">
        <SalesSearch defaultValue={q.q} hint={cfg.searchHint} testId="contract-search" />
        <SalesColumnPicker cols={q.cols} cfg={cfg} costOk={costOk} />
        <SalesKpiPicker shown={prefs.kpis} kpis={kpis.map((k) => ({ key: k.key, label: k.label }))} prefix={cfg.prefix} />
        <SalesViewsMenu views={views} params={here} canShare={can(ctx, "crm.manage")} defaultView={prefs.defaultView} cfg={cfg} />
      </div>
      <SalesFilterPanel q={q} cfg={cfg} filters={cfg.filters} activeCount={activeFilters} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground" data-testid="list-summary">
        <span data-testid="list-total">{list.total.toLocaleString("vi-VN")} hợp đồng{q.q ? ` khớp "${q.q}"` : ""} · Giá trị hiện hành {fmt(list.sums.value)} ₫{list.sums.receivable !== undefined && kpiData.fin_ok ? ` · Công nợ ${fmt(list.sums.receivable)} ₫` : ""}</span>
        <span className="text-xs">{q.mode === "or" ? "Đang kết hợp điều kiện theo OR" : "Kết hợp điều kiện theo AND"}</span>
      </div>
      {rows.length === 0 ? (
        <EmptyState title={q.q || activeFilters || q.view ? "Không có hợp đồng phù hợp" : "Chưa có hợp đồng nào"} description={q.q || activeFilters || q.view ? "Thử bỏ bớt bộ lọc hoặc đổi từ khóa tìm kiếm." : "Hợp đồng được lập từ báo giá đã được khách chấp nhận."}>
          {q.q || activeFilters || q.view ? <Link href="/hop-dong?loc=" className={btn}>Xóa mọi bộ lọc</Link> : <Link href="/bao-gia" className={btn}>Đến trang Báo giá</Link>}
        </EmptyState>
      ) : <SalesGrid rows={rows} cols={q.cols} cfg={cfg} sortLinks={sortLinks} sort={q.sort} dir={q.dir} openHref={rowHrefs} selectedId={selectedId} exportHref={canExport ? exportBase : null} costOk={costOk} testId="contract-table" />}
      <Pager total={list.total} page={q.page} size={q.size} href={(p) => P({ page: p })} />
      <div className="flex items-center gap-2 text-xs text-muted-foreground">Số dòng / trang:
        {[10, 20, 50, 100].map((n) => <Link key={n} href={P({ size: n })} aria-current={q.size === n ? "true" : undefined} className={cn("rounded px-1.5 py-0.5", q.size === n ? "bg-primary-soft font-medium text-primary" : "hover:bg-muted")}>{n}</Link>)}
      </div>
      {selectedId ? (
        <PanelShell kind="contract" id={selectedId} closeHref={closeHref} fullHref={`/hop-dong/${selectedId}`} title={String(selectedRow?.code ?? "hợp đồng")}>
          <Contract360 id={selectedId} tab={selectedTab} variant="panel" ctx={ctx} tabHref={(k) => openHref(selectedId, k)} />
        </PanelShell>
      ) : null}
    </div>
  );
}
