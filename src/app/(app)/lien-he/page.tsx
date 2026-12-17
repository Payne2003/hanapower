import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Archive, BarChart3, Copy, Download, FileSpreadsheet, KanbanSquare, LayoutGrid, Network, Plus, Settings2, Table2, Workflow } from "lucide-react";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { loadLookups } from "@/lib/entities";
import { DEFAULT_COLS, STATUSES, UUID_RE, type ContactRow, type Label } from "@/lib/contact-ui";
import { contactParams, getContactKpis, getContactList, getContactPrefs, getContactViews, parseContactQuery } from "@/lib/contacts";
import { PageHeader } from "@/components/ui/page-header";
import { ExcelDailyPicker } from "@/components/excel-daily-picker";
import { EmptyState } from "@/components/ui/alert";
import { NoAccess } from "@/components/data-table";
import { Pager } from "@/components/hr/ui";
import { KanbanBoard, type KanbanColumn } from "@/components/kanban-board";
import { ContactForm } from "@/components/contacts/contact-forms";
import { ContactTable } from "@/components/contacts/contact-table";
import { Contact360 } from "@/components/contacts/contact360";
import { PanelShell } from "@/components/accounts/panel-shell";
import { ContactCards, FilterPanel, KpiStrip, OrgView, QuickViewChips } from "@/components/contacts/list-parts";
import { ColumnPicker, KpiPicker, SearchBox, ViewsMenu } from "@/components/contacts/toolbar";
import { RelationshipMap, type MapEdge, type MapNode } from "@/components/contacts/relationship-map";
import { cn } from "@/lib/utils";
import { CreateDialog } from "@/components/create-dialog";

export const metadata: Metadata = { title: "Liên hệ" };
type SP = Record<string, string | undefined>;
const btn = "inline-flex h-10 items-center gap-2 rounded-lg border bg-card px-3.5 text-sm font-medium hover:bg-muted";

export default async function ContactsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const [ctx, sp] = await Promise.all([requireContext(), searchParams]);
  if (!can(ctx, "crm.view")) return <div className="mx-auto max-w-3xl"><PageHeader title="Liên hệ" /><div className="mt-5"><NoAccess what="Liên hệ" /></div></div>;
  const prefs = await getContactPrefs();
  if (Object.keys(sp).length === 0 && prefs.defaultView) redirect(`/lien-he?${prefs.defaultView}`);

  const cols0 = prefs.columns?.length ? prefs.columns : DEFAULT_COLS;
  const q = parseContactQuery(sp, ctx.user_id, cols0);
  const supabase = await createSupabaseServerClient();
  // Nhắc việc tự động (idempotent, giới hạn 10 phút/lần): không chặn trang nếu lỗi
  await supabase.rpc("run_contact_automations", { p_force: false });
  const [list, kpis, L, views, { data: lb }] = await Promise.all([
    getContactList(q), getContactKpis(), loadLookups(["people", "industries", "departments", "accounts", "lead_sources"]), getContactViews(ctx.user_id),
    supabase.from("contact_labels").select("id, name, color").order("name"),
  ]);
  const labels = (lb ?? []) as Label[];
  const canWrite = can(ctx, "crm.manage");
  const caps = { write: canWrite, assign: can(ctx, "crm.assign"), archive: can(ctx, "crm.archive"), export: can(ctx, "crm.export") };
  const rows = list.rows;
  const selectedId = sp.chon && UUID_RE.test(sp.chon) ? sp.chon : null;
  const selectedTab = sp.tab ?? "tong-quan";
  const here = contactParams(q, {}, cols0);
  const P = (over: Partial<typeof q>, extra: Record<string, string | undefined> = {}) => `/lien-he${contactParams({ ...q, page: 1, ...over }, extra, cols0) || "?loc="}`;
  const openHref = (id: string, t?: string) => `/lien-he${contactParams(q, { chon: id, tab: t && t !== "tong-quan" ? t : undefined }, cols0)}`;
  const rowHrefs = Object.fromEntries(rows.map((r) => [r.id, openHref(r.id, selectedTab)]));
  const sortLinks = Object.fromEntries(["name", "code", "company", "title", "department", "owner", "status", "priority", "influence", "engagement", "interaction", "care", "opps", "created", "updated", "completeness"]
    .map((k) => [k, P({ sort: k, dir: q.sort === k && q.dir === "asc" ? "desc" : "asc" })]));
  const activeFilters = [q.statuses.length, q.account, q.industry, q.department, q.title, q.level, q.owner, q.team, q.source, q.role, q.influence, q.priority, q.cls, q.label, q.province, q.engMin, q.engMax, q.infMin, q.infMax,
    q.createdFrom, q.createdTo, q.interactFrom, q.interactTo, q.uncared, q.appointment, q.duplicate, q.hasOpp].filter(Boolean).length;
  const exportBase = `/lien-he/xuat${here}`;
  const closeHref = `/lien-he${here || "?loc="}`;
  const people = L.people ?? [];
  const sources = L.lead_sources ?? [];

  const kanbanCols: KanbanColumn[] = STATUSES.filter((s) => s.key !== "archived").map((s) => ({
    value: s.key, label: s.label, color: s.color,
    cards: rows.filter((r: ContactRow) => r.status === s.key).map((r) => ({ id: r.id, title: r.full_name, sub: `${r.code} · ${r.account_name ?? "Chưa gắn công ty"}`, meta: [r.job_title, r.owner_name ?? "Chưa giao"].filter(Boolean).join(" · "), href: openHref(r.id, selectedTab) })),
  }));

  // Relationship Map toàn cục: chỉ các quan hệ thật giữa những liên hệ đang hiển thị
  let mapNodes: MapNode[] = [], mapEdges: MapEdge[] = [];
  if (q.display === "so-do" && rows.length) {
    const ids = rows.map((r) => r.id);
    const { data: rel } = await supabase.from("contact_relationships").select("id, from_contact_id, to_contact_id, kind, verified, source, note").in("from_contact_id", ids).in("to_contact_id", ids);
    mapEdges = ((rel ?? []) as { id: string; from_contact_id: string; to_contact_id: string; kind: string; verified: boolean; source: string | null; note: string | null }[]).map((e) => ({ id: e.id, from: e.from_contact_id, to: e.to_contact_id, kind: e.kind, verified: e.verified, source: e.source, note: e.note }));
    const used = new Set(mapEdges.flatMap((e) => [e.from, e.to]));
    mapNodes = rows.filter((r) => used.has(r.id)).slice(0, 60).map((r) => ({ id: r.id, name: r.full_name, title: r.job_title, department: r.department, company: r.account_name, opps: [] }));
    const keep = new Set(mapNodes.map((n) => n.id));
    mapEdges = mapEdges.filter((e) => keep.has(e.from) && keep.has(e.to));
  }
  const selectedRow = selectedId ? rows.find((r) => r.id === selectedId) : undefined;
  const modeLink = (m: typeof q.display, label: string, icon: React.ReactNode) => (
    <Link href={P({ display: m })} aria-current={q.display === m ? "true" : undefined} data-testid={`mode-${m}`} className={cn("inline-flex h-10 items-center gap-1.5 px-3", q.display === m ? "bg-primary-soft text-primary" : "hover:bg-muted")}>{icon}{label}</Link>
  );

  return (
    <div className="mx-auto flex max-w-[110rem] flex-col gap-4" data-testid="contacts-page">
      <nav aria-label="Đường dẫn" className="text-xs text-muted-foreground"><Link href="/" className="hover:text-foreground">Trang chủ</Link> / <Link href="/tai-khoan" className="hover:text-foreground">CRM</Link> / <span className="text-foreground">Liên hệ</span></nav>
      <PageHeader title="Liên hệ" eyebrow={q.archived ? "Đã lưu trữ" : "Contact 360"} description="Trung tâm quản lý người liên hệ: vai trò, quan hệ, Buying Committee, tương tác, tài liệu và hỗ trợ."
        actions={<>
          {caps.export ? <a href={exportBase} className={btn} data-testid="export-csv"><Download className="size-4" aria-hidden />Xuất CSV</a> : null}
          {caps.export ? <a href={`${exportBase}${exportBase.includes("?") ? "&" : "?"}dinhdang=xlsx`} className={btn} data-testid="export-xlsx"><FileSpreadsheet className="size-4" aria-hidden />Xuất Excel</a> : null}
          {caps.export ? <a href={`${exportBase}${exportBase.includes("?") ? "&" : "?"}dinhdang=xlsx&theongay=1`} className={btn} data-testid="export-xlsx-daily"><FileSpreadsheet className="size-4" aria-hidden />Excel theo ngày</a> : null}
          {caps.export ? <ExcelDailyPicker baseUrl={exportBase} defaultDay={ctx.today} /> : null}
          {canWrite ? <Link href="/nhap-khach-hang/lien-he" className={btn} data-testid="import-excel"><FileSpreadsheet className="size-4" aria-hidden />Nhập từ Excel</Link> : null}
          {can(ctx, "contacts.merge") ? <Link href="/lien-he/trung-lap" className={btn} data-testid="open-dups"><Copy className="size-4" aria-hidden />Trùng lặp{kpis.duplicate ? <span className="rounded-full bg-amber-100 px-1.5 text-xs text-amber-800">{kpis.duplicate}</span> : null}</Link> : null}
          <Link href="/lien-he/bao-cao" className={btn} data-testid="open-report"><BarChart3 className="size-4" aria-hidden />Báo cáo</Link>
          {can(ctx, "contacts.automation") ? <Link href="/lien-he/cau-hinh" className={btn} data-testid="open-settings"><Settings2 className="size-4" aria-hidden />Cấu hình</Link> : null}
          {caps.archive ? <Link href={P({ archived: !q.archived })} className={btn} data-testid="toggle-archived"><Archive className="size-4" aria-hidden />{q.archived ? "Đang xem: Lưu trữ" : "Lưu trữ"}</Link> : null}
          {canWrite ? <Link href={`/lien-he${contactParams(q, { tao: "1" }, cols0)}`} className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover" data-testid="create-contact"><Plus className="size-4" aria-hidden />Thêm liên hệ</Link> : null}
        </>} />

      {sp.tao === "1" && canWrite ? (
        <CreateDialog label="Tạo liên hệ mới" autoOpen bare wide>
          <section data-testid="create-panel" aria-label="Tạo liên hệ mới">
          <div className="mb-3 flex items-center justify-between"><h2 className="text-base font-semibold">Thêm liên hệ</h2><Link href={closeHref} className="text-sm text-muted-foreground hover:text-foreground">Đóng</Link></div>
          <ContactForm mode="create" accounts={L.accounts ?? []} people={people} sources={sources} canAssign={caps.assign} canPii={can(ctx, "contacts.view_pii")} defaultAccount={sp.cty && UUID_RE.test(sp.cty) ? sp.cty : undefined} />
        </section>
        </CreateDialog>
      ) : null}

      {!q.archived ? <KpiStrip shown={prefs.kpis} data={kpis} q={q} /> : null}
      <QuickViewChips q={q} counts={list.counts} />

      <div className="flex flex-wrap items-center gap-2" data-testid="toolbar">
        <SearchBox defaultValue={q.q} />
        <div className="inline-flex flex-wrap overflow-hidden rounded-lg border bg-card text-sm font-medium" role="group" aria-label="Kiểu hiển thị">
          {modeLink("bang", "Bảng", <Table2 className="size-4" aria-hidden />)}<span className="border-l" />{modeLink("the", "Thẻ", <LayoutGrid className="size-4" aria-hidden />)}<span className="border-l" />
          {modeLink("kanban", "Kanban", <KanbanSquare className="size-4" aria-hidden />)}<span className="border-l" />{modeLink("to-chuc", "Tổ chức", <Workflow className="size-4" aria-hidden />)}<span className="border-l" />{modeLink("so-do", "Sơ đồ quan hệ", <Network className="size-4" aria-hidden />)}
        </div>
        <ColumnPicker cols={q.cols} />
        <KpiPicker shown={prefs.kpis} />
        <ViewsMenu views={views} params={here} canShare={canWrite} defaultView={prefs.defaultView} />
      </div>
      <FilterPanel q={q} people={people} accounts={L.accounts ?? []} industries={L.industries ?? []} depts={L.departments ?? []} sources={sources} labels={labels.map((l): [string, string] => [l.id, l.name])} activeCount={activeFilters} />

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground" data-testid="list-summary">
        <span data-testid="list-total">{list.total.toLocaleString("vi-VN")} liên hệ{q.q ? ` khớp "${q.q}"` : ""}</span>
        <span className="text-xs">{q.mode === "or" ? "Đang kết hợp điều kiện theo OR" : "Kết hợp điều kiện theo AND"}</span>
      </div>

      {rows.length === 0 ? (
        <EmptyState title={q.q || activeFilters || q.view ? "Không có liên hệ phù hợp" : q.archived ? "Chưa có liên hệ nào được lưu trữ" : "Chưa có liên hệ nào"}
          description={q.q || activeFilters || q.view ? "Thử bỏ bớt bộ lọc hoặc đổi từ khóa tìm kiếm." : canWrite ? "Bấm “Thêm liên hệ” hoặc nhập từ Excel để bắt đầu." : undefined}>
          {q.q || activeFilters || q.view ? <Link href="/lien-he?loc=" className={btn}>Xóa mọi bộ lọc</Link> : null}
        </EmptyState>
      ) : q.display === "kanban" ? (
        <>
          <p className="text-xs text-muted-foreground">Kéo thẻ để đổi trạng thái vòng đời liên hệ (tách biệt với Lead / Cơ hội).{list.total > 500 ? ` Chỉ hiển thị 500/${list.total} liên hệ đầu theo bộ lọc.` : ""}</p>
          <KanbanBoard key={`${q.q}|${rows.length}|${rows.map((r) => r.status).join("")}`} columns={caps.write && !q.archived ? kanbanCols : kanbanCols.map((c) => ({ ...c, locked: true }))} rpc="set_contact_status" idArg="p_id" statusArg="p_status" revalidate={["/lien-he"]} />
        </>
      ) : q.display === "the" ? (
        <ContactCards rows={rows} openHref={rowHrefs} selectedId={selectedId} today={ctx.today} />
      ) : q.display === "to-chuc" ? (
        <OrgView rows={rows} openHref={rowHrefs} selectedId={selectedId} total={list.total} />
      ) : q.display === "so-do" ? (
        mapEdges.length ? <RelationshipMap focus="" nodes={mapNodes} edges={mapEdges} departments={[...new Set(mapNodes.map((n) => n.department).filter((x): x is string => Boolean(x)))].sort()} opportunities={[]} canWrite={false} />
          : <EmptyState title="Chưa có quan hệ nào giữa các liên hệ đang hiển thị" description="Quan hệ được khai báo ở tab “Sơ đồ quan hệ” của từng liên hệ." />
      ) : (
        <ContactTable rows={rows} cols={q.cols} archived={q.archived} sortLinks={sortLinks} sort={q.sort} dir={q.dir} openHref={rowHrefs} selectedId={selectedId} people={people} labels={labels} caps={caps} exportHref={exportBase} today={ctx.today} />
      )}

      {q.display === "bang" || q.display === "the" ? <Pager total={list.total} page={q.page} size={q.size} href={(p) => P({ page: p })} /> : null}
      {q.display === "bang" ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">Số dòng / trang:
          {[10, 20, 50, 100].map((n) => <Link key={n} href={P({ size: n })} aria-current={q.size === n ? "true" : undefined} className={cn("rounded px-1.5 py-0.5", q.size === n ? "bg-primary-soft font-medium text-primary" : "hover:bg-muted")}>{n}</Link>)}
        </div>
      ) : null}

      {selectedId ? (
        <PanelShell kind="contact" id={selectedId} closeHref={closeHref} fullHref={`/lien-he/${selectedId}`} title={selectedRow?.full_name ?? "liên hệ"}>
          <Contact360 id={selectedId} tab={selectedTab} variant="panel" ctx={ctx} sp={sp} tabHref={(k) => openHref(selectedId, k)} />
        </PanelShell>
      ) : null}
    </div>
  );
}
