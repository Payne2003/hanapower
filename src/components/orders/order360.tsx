import Link from "next/link";
import { notFound } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { can } from "@/lib/auth";
import type { MyContext } from "@/lib/types";
import { loadLookups } from "@/lib/entities";
import { getOrderDetail, type OrderDetail, type OrderItem } from "@/lib/orders";
import { DELIVERY_METHOD, DELIVERY_STATUS, DETAIL_TABS, ITEM_STATUS, ORDER_FILE_KIND, ORDER_STATUS, PRIORITY, QC_RESULT, REVISION_STATUS, WBS_KIND, WBS_STATUS } from "@/lib/order-ui";
import { fmtDate, fmtDateTime, vnd } from "@/lib/sales-ui";
import { Alert, EmptyState } from "@/components/ui/alert";
import { Avatar } from "@/components/ui/page-header";
import { RpcButton } from "@/components/rpc-button";
import { RunButton } from "@/components/opportunities/run-button";
import { FileUploader } from "@/components/contacts/contact-forms";
import { AcceptForm, AllocateForm, AssignForm, DeliveryForm, HoldForm, LinkVideoForm, OrderInfoForm, QcAddForm, QcFailForm, RejectDeliveryForm, ResolveForm, ResourceForm, RevisionForm, WbsForm } from "@/components/orders/order-forms";
import { completeOrderAction, confirmOrderAction, deleteResourceAction, deleteWbsAction, generateWbsAction, itemStatusAction, itemVideoAction, qcSetAction, resumeOrderAction, wbsStatusAction } from "@/app/(app)/don-hang/actions";
import { cn } from "@/lib/utils";

const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset";
const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap";
const td = "px-3 py-2";
const TBL = "overflow-x-auto rounded-xl border bg-card";
const lbtn = "inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted";
type Tone = [string, string];
const B = ({ m, k, tid }: { m: Record<string, Tone>; k: string; tid?: string }) => { const t = m[k]; return <span className={cn(chip, t?.[1])} data-testid={tid}>{t?.[0] ?? k}</span>; };
function Sec({ title, hint, children, testId }: { title: string; hint?: string; children: React.ReactNode; testId?: string }) {
  return <section className="rounded-xl border bg-card p-4" data-testid={testId}><h3 className="text-sm font-semibold">{title}</h3>{hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}<div className="mt-3">{children}</div></section>;
}
function Kv({ k, children }: { k: string; children: React.ReactNode }) { return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5 whitespace-pre-line break-words text-sm">{children || "—"}</dd></div>; }
function Tile({ label, value, testId, tone }: { label: string; value: React.ReactNode; testId?: string; tone?: "red" | "amber" | "green" }) {
  return <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">{label}</p><p className={cn("mt-0.5 text-lg font-semibold tabular-nums", tone === "red" && "text-red-700", tone === "amber" && "text-amber-700", tone === "green" && "text-emerald-700")} data-testid={testId}>{value}</p></div>;
}
const Checks = ({ title, list, ok, tid }: { title: string; list: string[]; ok: string; tid: string }) => (
  <div data-testid={tid}><p className="text-xs font-medium text-muted-foreground">{title}</p>
    {list.length ? <ul className="mt-1 flex flex-col gap-1">{list.map((x, i) => <li key={i} className="flex gap-2 text-sm text-amber-800"><span aria-hidden>•</span><span>{x}</span></li>)}</ul> : <p className="mt-1 text-sm text-emerald-700">{ok}</p>}</div>
);
const pct = (v: number | null | undefined) => (v === null || v === undefined ? "Chưa có kế hoạch" : `${v}%`);

export async function Order360({ id, tab, tabHref, variant, ctx }: { id: string; tab: string; tabHref: (k: string) => string; variant: "panel" | "page"; ctx: MyContext }) {
  const d = await getOrderDetail(id);
  if (!d) { if (variant === "page") notFound(); return <div className="p-6"><EmptyState title="Không tìm thấy đơn hàng" description="Đơn hàng không tồn tại hoặc bạn không có quyền xem." /></div>; }
  const r = d.row; const H = variant === "page" ? "h1" : "h2"; const st = r.status;
  const tabs = DETAIL_TABS.filter((t) => !t.cost || d.cost_ok);
  const active = tabs.some((t) => t.key === tab) ? tab : "tong-quan";
  return (
    <div className="flex flex-col gap-4 p-4 sm:p-5" data-testid="order360" data-order-id={id}>
      <header className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <Avatar name={r.account_name} className="size-12 text-base" />
          <div className="min-w-0 flex-1">
            <H className="break-words text-xl font-semibold leading-tight tracking-tight" data-testid="panel-title">{r.code} <span className="text-base font-normal text-muted-foreground">· {r.account_name}</span></H>
            <p className="mt-0.5 text-sm text-muted-foreground"><Link href={`/hop-dong/${r.contract_id}`} className="text-primary hover:underline">{r.contract_code}</Link> · <Link href={`/co-hoi/${r.opportunity_id}`} className="text-primary hover:underline">{r.opp_name}</Link>{r.project_id ? <> · dự án <Link href={`/du-an/${r.project_id}`} className="text-primary hover:underline">{r.project_code}</Link></> : null}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <B m={ORDER_STATUS} k={st} tid="panel-status" /><B m={PRIORITY} k={r.priority} />
              {r.overdue ? <span className={cn(chip, "bg-red-50 text-red-800 ring-red-300")} data-testid="badge-overdue">Quá hạn</span> : r.due_soon ? <span className={cn(chip, "bg-amber-50 text-amber-800 ring-amber-300")}>Sắp đến hạn</span> : null}
              {r.legacy ? <span className={cn(chip, "bg-neutral-100 text-neutral-700 ring-neutral-300")}>Dữ liệu cũ (một dòng tổng hợp)</span> : null}
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-5">
              <div><dt className="text-xs text-muted-foreground">Giá trị đơn</dt><dd className="font-semibold tabular-nums" data-testid="panel-total">{vnd(r.total)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Đã nghiệm thu</dt><dd className="tabular-nums" data-testid="panel-accepted">{vnd(r.accepted_value)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Tiến độ (WBS)</dt><dd data-testid="panel-progress">{pct(r.progress)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Hạn giao</dt><dd className={cn(r.overdue && "text-red-700")}>{fmtDate(r.due_date)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Phụ trách sản xuất</dt><dd>{r.lead_name ?? "—"}</dd></div>
            </dl>
            <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">{r.owner_name ? <><Avatar name={r.owner_name} className="size-5 text-[9px]" />Người tạo / phụ trách: <span className="font-medium text-foreground">{r.owner_name}</span></> : "Chưa có người phụ trách"}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-start gap-2" data-testid="quick-actions">
          {d.can.confirm ? <RunButton run={confirmOrderAction.bind(null, id)} label="Xác nhận đơn hàng" variant="default" testId="act-confirm" /> : null}
          {d.can.assign && !["draft", "cancelled", "completed"].includes(st) ? <RunButton run={generateWbsAction.bind(null, id)} label="Lập kế hoạch mặc định (WBS)" testId="act-wbs" /> : null}
          {d.can.resume ? <RunButton run={resumeOrderAction.bind(null, id)} label="Tiếp tục đơn hàng" testId="act-resume" /> : null}
          {d.can.complete ? <RunButton run={completeOrderAction.bind(null, id)} label="Hoàn thành đơn hàng" variant="default" testId="act-complete" confirm="Hoàn thành và đóng đơn hàng?" /> : null}
          <a href={`/hop-dong/${r.contract_id}`} className={lbtn}>Hợp đồng</a>
        </div>
        {st === "on_hold" ? <Alert tone="warning">Đơn hàng đang tạm dừng: {String(d.o.hold_reason ?? "")}</Alert> : null}
        {st === "cancelled" ? <Alert tone="warning">Đơn hàng đã hủy: {String(d.o.cancel_reason ?? "")}</Alert> : null}
      </header>
      <nav aria-label="Các mục của đơn hàng" className="-mx-4 overflow-x-auto border-b px-4 sm:-mx-5 sm:px-5" data-testid="panel-tabs">
        <ul className="flex min-w-max gap-1">{tabs.map((t) => (
          <li key={t.key}><Link href={tabHref(t.key)} replace scroll={false} aria-current={t.key === active ? "page" : undefined} data-testid={`tab-${t.key}`}
            className={cn("inline-block whitespace-nowrap border-b-2 px-3 py-2 text-sm", t.key === active ? "border-primary font-medium text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>{t.label}</Link></li>))}</ul>
      </nav>
      <div data-testid={`tab-content-${active}`}>
        {active === "tong-quan" ? <Overview d={d} /> : null}
        {active === "dong" ? <ItemsTab d={d} /> : null}
        {active === "ke-hoach" ? <WbsTab d={d} /> : null}
        {active === "nguon-luc" ? <ResourceTab d={d} /> : null}
        {active === "san-xuat" ? <ProductionTab d={d} /> : null}
        {active === "qc" ? <QcTab d={d} /> : null}
        {active === "chinh-sua" ? <RevisionTab d={d} /> : null}
        {active === "ban-giao" ? <DeliveryTab d={d} /> : null}
        {active === "nghiem-thu" ? <AcceptTab d={d} /> : null}
        {active === "chi-phi" ? <CostTab d={d} /> : null}
        {active === "tai-lieu" ? <FilesTab d={d} ctx={ctx} /> : null}
        {active === "lich-su" ? <HistoryTab d={d} /> : null}
      </div>
    </div>
  );
}

async function Overview({ d }: { d: OrderDetail }) {
  const r = d.row; const L = d.can.manage ? await loadLookups(["people"]) : { people: [] };
  const s = (k: string) => (d.o[k] === null || d.o[k] === undefined ? "" : String(d.o[k]));
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="overview-tiles">
        <Tile label="Giá trị đơn hàng" value={vnd(r.total)} /><Tile label="Đã nghiệm thu" value={vnd(r.accepted_value)} tone="green" /><Tile label="Còn lại" value={vnd(r.remaining_value)} />
        <Tile label="Đã bàn giao" value={r.delivered_pct === null ? "—" : `${r.delivered_pct}%`} testId="ov-delivered" />
        <Tile label="Tiến độ kế hoạch" value={pct(r.progress)} /><Tile label="Số dòng" value={`${r.accepted_items}/${r.item_count} đã nghiệm thu`} /><Tile label="Chỉnh sửa đang mở" value={r.open_revisions} tone={r.open_revisions ? "amber" : undefined} /><Tile label="Mục QC chưa đạt" value={r.qc_pending} tone={r.qc_pending ? "amber" : undefined} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Sec title="Điều kiện để tiếp tục" hint="Hệ thống kiểm tra ở CSDL; không đủ điều kiện thì thao tác bị chặn.">
          <div className="flex flex-col gap-3">
            {st(d) === "draft" ? <Checks title="Xác nhận đơn hàng" list={d.checks.confirm} ok="Đủ điều kiện xác nhận." tid="checks-confirm" /> : null}
            {["accepted"].includes(st(d)) ? <Checks title="Hoàn thành" list={d.checks.complete} ok="Đủ điều kiện hoàn thành." tid="checks-complete" /> : null}
            {["draft", "active", "ready", "on_hold"].includes(st(d)) ? <Checks title="Hủy đơn hàng" list={d.checks.cancel} ok="Hủy được (nhập lý do)." tid="checks-cancel" /> : null}
          </div>
        </Sec>
        <Sec title="Liên kết"><dl className="grid gap-3 sm:grid-cols-2"><Kv k="Hợp đồng"><Link href={`/hop-dong/${d.contract.id}`} className="text-primary hover:underline">{d.contract.code}</Link> · {vnd(d.contract.current_value)}</Kv><Kv k="Khách hàng"><Link href={`/tai-khoan/${r.account_id}`} className="text-primary hover:underline">{r.account_name}</Link></Kv>
          <Kv k="Dự án">{d.project ? <Link href={`/du-an/${d.project.id}`} className="text-primary hover:underline">{d.project.code}</Link> : null}</Kv><Kv k="Video liên kết">{r.video_count}</Kv></dl></Sec>
      </div>
      {d.can.manage ? <Sec title="Thông tin đơn hàng"><OrderInfoForm id={d.row.id} stamp={d.o.stamp} people={L.people ?? []} costOk={d.cost_ok} init={{ priority: r.priority, start_date: r.start_date ?? "", due_date: r.due_date ?? "", lead: r.lead_id ?? "", note: s("note"), customer_note: s("customer_note"), shipping_address: s("shipping_address"), internal_note: s("internal_note") }} /></Sec> : null}
      {d.can.hold || d.can.cancel ? <Sec title="Tạm dừng / hủy" hint="Cần ghi lý do. Không hủy được khi đã bàn giao hoặc nghiệm thu."><div className="grid gap-4 lg:grid-cols-2">{d.can.hold ? <HoldForm id={d.row.id} mode="hold" /> : null}{d.can.cancel ? <HoldForm id={d.row.id} mode="cancel" /> : null}</div></Sec> : null}
    </div>
  );
}
const st = (d: OrderDetail) => d.row.status;

async function ItemsTab({ d }: { d: OrderDetail }) {
  const L = d.can.assign ? await loadLookups(["people"]) : { people: [] };
  return (
    <div className="flex flex-col gap-4">
      <div className={TBL}><table className="w-full text-sm" data-testid="items-table"><thead><tr><th className={th}>#</th><th className={th}>Nội dung</th><th className={th}>Trạng thái</th><th className={cn(th, "text-right")}>SL</th><th className={cn(th, "text-right")}>Bàn giao</th><th className={cn(th, "text-right")}>Nghiệm thu</th><th className={cn(th, "text-right")}>Giá trị</th><th className={th}>Phụ trách</th><th className={th}>Hạn</th><th className={cn(th, "text-right")}>Phân bổ HĐ</th></tr></thead>
        <tbody className="divide-y">{d.items.map((i) => <tr key={i.id} data-testid="item-row" data-status={i.status}><td className={td}>{i.position}</td><td className={cn(td, "min-w-48")}>{i.description}{i.legacy ? <span className="block text-xs text-muted-foreground">Dòng tổng hợp từ dữ liệu cũ</span> : null}</td><td className={td}><B m={ITEM_STATUS} k={i.status} /></td>
          <td className={cn(td, "text-right tabular-nums")}>{i.quantity}{i.unit ? ` ${i.unit}` : ""}</td><td className={cn(td, "text-right tabular-nums")}>{i.delivered_quantity}</td><td className={cn(td, "text-right tabular-nums")}>{i.accepted_quantity}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(i.amount)}</td>
          <td className={td}>{i.owner_name ?? <span className="text-amber-700">Chưa phân công</span>}</td><td className={td}>{fmtDate(i.due_date)}</td><td className={cn(td, "text-right text-xs tabular-nums")}>{i.contract_quantity === null ? "—" : `${i.allocated_total}/${i.contract_quantity}`}</td></tr>)}</tbody></table></div>
      {d.can.assign ? <Sec title="Phân công dòng" hint="Người phụ trách bắt buộc trước khi bắt đầu sản xuất; hạn của dòng không được sau hạn giao đơn hàng.">
        <div className="flex flex-col gap-3">{d.items.filter((i) => i.status !== "cancelled" && i.status !== "accepted").map((i) => <div key={i.id} className="rounded-lg border p-3"><p className="mb-2 text-sm font-medium">{i.position}. {i.description}</p><AssignForm item={i.id} owner={i.owner_id ?? ""} due={i.due_date ?? ""} people={L.people ?? []} /></div>)}</div></Sec> : null}
      {d.can.manage && d.remaining.length ? <Sec title="Phân bổ số lượng từ hợp đồng" hint="Tổng số lượng của các đơn không vượt cam kết hợp đồng. Không giảm dưới số đã bàn giao / nghiệm thu; dòng đã sản xuất không bỏ được."><AllocateForm id={d.row.id} lines={d.remaining.map((x) => ({ id: x.contract_item_id, label: `${x.description} (HĐ ${x.quantity})`, current: x.in_this_order, remaining: Math.max(0, x.remaining) }))} /></Sec> : null}
    </div>
  );
}

async function WbsTab({ d }: { d: OrderDetail }) {
  const L = d.can.assign ? await loadLookups(["people"]) : { people: [] };
  const items = d.items.filter((i) => i.status !== "cancelled");
  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-muted-foreground" data-testid="wbs-note">Tiến độ = tỷ trọng đầu việc đã hoàn thành. Đầu việc có người phụ trách tạo công việc liên kết; hoàn thành công việc thì đầu việc hoàn thành.</p>
      {d.wbs.length === 0 ? <EmptyState title="Chưa có kế hoạch" description="Xác nhận đơn hàng rồi dùng “Lập kế hoạch mặc định (WBS)” hoặc thêm đầu việc thủ công." /> : items.map((i) => {
        const ws = d.wbs.filter((w) => w.order_item_id === i.id);
        if (!ws.length) return null;
        return (
          <section key={i.id} className="rounded-xl border bg-card p-3" data-testid="wbs-item"><h3 className="text-sm font-semibold">{i.position}. {i.description} <span className="text-xs font-normal text-muted-foreground">· {i.wbs_done}/{i.wbs_total} đầu việc</span></h3>
            <ul className="mt-2 flex flex-col gap-1.5">{ws.map((w) => <li key={w.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2 text-sm" data-testid="wbs-row" data-status={w.status}>
              <span className="min-w-40 flex-1 font-medium">{w.name}</span><span className="text-xs text-muted-foreground">{WBS_KIND[w.kind] ?? w.kind} · tỷ trọng {w.weight}</span><B m={WBS_STATUS} k={w.status} />
              <span className={cn("text-xs", w.overdue ? "text-red-700" : "text-muted-foreground")}>{fmtDate(w.planned_start)} → {fmtDate(w.planned_end)}{w.overdue ? " (quá hạn)" : ""}</span><span className="text-xs">{w.owner_name ?? "Chưa phân công"}</span>
              {d.can.produce && w.status !== "done" ? <span className="ml-auto inline-flex gap-1.5">{w.status === "todo" ? <RunButton run={wbsStatusAction.bind(null, w.id, "doing")} label="Bắt đầu" /> : null}<RunButton run={wbsStatusAction.bind(null, w.id, "done")} label="Hoàn thành" testId="wbs-done" />{d.can.assign ? <RunButton run={deleteWbsAction.bind(null, w.id)} label="Xóa" confirm="Xóa đầu việc này?" /> : null}</span> : null}</li>)}</ul></section>);
      })}
      {d.wbs.some((w) => !w.order_item_id) ? <Sec title="Đầu việc chung của đơn hàng"><ul className="flex flex-col gap-1.5">{d.wbs.filter((w) => !w.order_item_id).map((w) => <li key={w.id} className="flex flex-wrap items-center gap-2 text-sm"><span className="font-medium">{w.name}</span><B m={WBS_STATUS} k={w.status} />{d.can.produce && w.status !== "done" ? <RunButton run={wbsStatusAction.bind(null, w.id, "done")} label="Hoàn thành" /> : null}</li>)}</ul></Sec> : null}
      {d.can.assign && !["draft", "cancelled", "completed"].includes(st(d)) ? <Sec title="Thêm đầu việc"><WbsForm order={d.row.id} items={items.map((i): [string, string] => [i.id, `${i.position}. ${i.description}`])} people={L.people ?? []} /></Sec> : null}
    </div>
  );
}

async function ResourceTab({ d }: { d: OrderDetail }) {
  const L = d.can.assign ? await loadLookups(["people"]) : { people: [] };
  return (
    <div className="flex flex-col gap-4">
      {d.resources.length === 0 ? <EmptyState title="Chưa phân bổ nguồn lực" /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="resource-table"><thead><tr><th className={th}>Nhân sự</th><th className={th}>Vai trò</th><th className={cn(th, "text-right")}>Giờ kế hoạch</th><th className={th}>Thời gian</th><th className={th}> </th></tr></thead>
          <tbody className="divide-y">{d.resources.map((x) => <tr key={x.id} data-testid="resource-row"><td className={td}>{x.user_name}</td><td className={td}>{x.role}</td><td className={cn(td, "text-right tabular-nums")}>{x.planned_hours}</td><td className={td}>{fmtDate(x.start_date)} → {fmtDate(x.end_date)}</td>
            <td className={td}>{d.can.assign ? <RunButton run={deleteResourceAction.bind(null, x.id)} label="Xóa" confirm="Xóa phân bổ này?" /> : null}</td></tr>)}</tbody></table></div>)}
      <p className="text-xs text-muted-foreground">Tải công việc toàn đội xem ở <Link href="/don-hang/tai-cong-viec" className="text-primary hover:underline">Tải công việc</Link> — giờ trải đều trên ngày làm việc, năng lực chuẩn 8 giờ/ngày (chưa trừ nghỉ phép).</p>
      {d.can.assign && !["draft", "cancelled", "completed"].includes(st(d)) ? <Sec title="Phân bổ nguồn lực"><ResourceForm order={d.row.id} people={L.people ?? []} /></Sec> : null}
    </div>
  );
}

async function ProductionTab({ d }: { d: OrderDetail }) {
  const supabase = await createSupabaseServerClient();
  const { data: vs } = d.can.assign ? await supabase.from("videos").select("id, code, title").order("created_at", { ascending: false }).limit(100) : { data: [] };
  const used = new Set(d.items.map((i) => i.video?.id).filter(Boolean));
  const videos = ((vs ?? []) as { id: string; code: string; title: string }[]).filter((v) => !used.has(v.id)).map((v): [string, string] => [v.id, `${v.code} — ${v.title}`]);
  const NEXT: Record<string, { to: string; label: string }> = { planned: { to: "in_production", label: "Bắt đầu sản xuất" }, in_production: { to: "qc", label: "Chuyển kiểm tra chất lượng" }, qc: { to: "review", label: "Gửi khách duyệt" } };
  return (
    <div className="flex flex-col gap-4">
      {d.items.filter((i) => i.status !== "cancelled").map((i: OrderItem) => (
        <section key={i.id} className="rounded-xl border bg-card p-3" data-testid="prod-item" data-status={i.status}>
          <div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold">{i.position}. {i.description}</h3><B m={ITEM_STATUS} k={i.status} /><span className="text-xs text-muted-foreground">{i.owner_name ?? "Chưa phân công"} · hạn {fmtDate(i.due_date)}</span></div>
          <div className="mt-2 flex flex-wrap items-start gap-2">
            {d.can.produce && NEXT[i.status] ? <RunButton run={itemStatusAction.bind(null, i.id, NEXT[i.status]!.to)} label={NEXT[i.status]!.label} testId={`item-${NEXT[i.status]!.to}`} /> : null}
            {d.can.manage && ["planned", "in_production"].includes(i.status) ? <RunButton run={itemStatusAction.bind(null, i.id, "cancelled")} label="Hủy dòng" confirm="Hủy dòng này và giải phóng số lượng phân bổ?" /> : null}
          </div>
          <div className="mt-3 rounded-lg border bg-muted/20 p-2.5 text-sm" data-testid="video-box">
            {i.video ? <p>Video: <Link href={`/video/${i.video.id}`} className="font-medium text-primary hover:underline">{i.video.code}</Link> — {i.video.title} · giai đoạn <strong>{i.video.stage}</strong> · dựng {i.video.progress}% {d.can.assign ? <RunButton run={itemVideoAction.bind(null, i.id, "unlink")} label="Gỡ liên kết" confirm="Gỡ liên kết video khỏi dòng này?" /> : null}</p>
              : <div className="flex flex-wrap items-start gap-3"><span className="text-muted-foreground">Chưa gắn video.</span>{d.can.assign && !["draft", "cancelled", "completed"].includes(st(d)) ? <><RunButton run={itemVideoAction.bind(null, i.id, "create")} label="Tạo video từ dòng này" testId="act-create-video" />{videos.length ? <LinkVideoForm item={i.id} videos={videos} /> : null}</> : null}</div>}
          </div>
        </section>))}
    </div>
  );
}

function QcTab({ d }: { d: OrderDetail }) {
  return (
    <div className="flex flex-col gap-4">
      {d.items.filter((i) => i.status !== "cancelled").map((i) => {
        const ks = d.qc.filter((k) => k.order_item_id === i.id);
        return (
          <section key={i.id} className="rounded-xl border bg-card p-3" data-testid="qc-item"><h3 className="text-sm font-semibold">{i.position}. {i.description} <span className="text-xs font-normal text-muted-foreground">· đạt {i.qc_passed}/{i.qc_total}{i.qc_blocking ? ` · còn ${i.qc_blocking} mục bắt buộc chưa đạt` : ""}</span></h3>
            {ks.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Chưa có bảng kiểm — dùng “Lập kế hoạch mặc định” để tạo bảng kiểm chuẩn.</p> : <ul className="mt-2 flex flex-col gap-1.5">{ks.map((k) => (
              <li key={k.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2 text-sm" data-testid="qc-row" data-result={k.result}><span className="min-w-48 flex-1">{k.label}{k.required ? "" : " (không bắt buộc)"}</span><B m={QC_RESULT} k={k.result} />{k.checked_by ? <span className="text-xs text-muted-foreground">{k.checked_by} · {fmtDateTime(k.checked_at)}</span> : null}{k.note ? <span className="text-xs">{k.note}</span> : null}
                {d.can.qc && ["qc", "in_production"].includes(i.status) ? <span className="ml-auto inline-flex flex-wrap items-start gap-1.5">{k.result !== "passed" ? <RunButton run={qcSetAction.bind(null, k.id, "passed")} label="Đạt" testId="qc-pass" /> : <RunButton run={qcSetAction.bind(null, k.id, "pending")} label="Bỏ kết quả" />}
                  <details><summary className="cursor-pointer text-xs text-red-700">Không đạt…</summary><div className="mt-2"><QcFailForm check={k.id} /></div></details></span> : null}</li>))}</ul>}
            {d.can.qc && !["cancelled", "completed"].includes(st(d)) ? <details className="mt-2"><summary className="cursor-pointer text-xs text-primary">Thêm mục kiểm tra</summary><div className="mt-2"><QcAddForm item={i.id} /></div></details> : null}</section>);
      })}
    </div>
  );
}

function RevisionTab({ d }: { d: OrderDetail }) {
  const limit = d.contract.revision_limit;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-muted-foreground" data-testid="revision-limit">Số lần chỉnh sửa cam kết trong hợp đồng: {limit === null ? "không giới hạn" : limit} lần / dòng. Lần vượt cam kết được đánh dấu “phát sinh” — cần cân nhắc phụ lục (hệ thống không tự tính thêm tiền).</p>
      {d.revisions.length === 0 ? <EmptyState title="Chưa có yêu cầu chỉnh sửa" /> : <ul className="flex flex-col gap-2" data-testid="revision-list">{d.revisions.map((r) => { const it = d.items.find((i) => i.id === r.order_item_id); return (
        <li key={r.id} className="rounded-xl border bg-card p-3 text-sm" data-testid="revision-item" data-status={r.status}><p className="font-medium">Lần {r.seq} — {it?.description} <B m={REVISION_STATUS} k={r.status} />{r.chargeable ? <span className={cn(chip, "ml-1 bg-red-50 text-red-800 ring-red-300")} data-testid="badge-chargeable">Vượt cam kết — phát sinh</span> : null}</p>
          <p className="text-xs text-muted-foreground">{fmtDate(r.requested_on)} · {r.requested_by_name}</p><p className="mt-1">{r.content}</p>{r.resolution ? <p className="mt-1 text-xs">Xử lý: {r.resolution}</p> : null}
          {["open", "in_progress"].includes(r.status) && (d.can.qc || d.can.manage || d.can.produce) ? <div className="mt-2 rounded-lg border bg-muted/30 p-2"><ResolveForm id={r.id} /></div> : null}</li>); })}</ul>}
      {d.can.produce ? d.items.filter((i) => ["review", "delivered"].includes(i.status)).map((i) => <Sec key={i.id} title={`Ghi nhận yêu cầu chỉnh sửa — ${i.position}. ${i.description}`}><RevisionForm item={i.id} /></Sec>) : null}
    </div>
  );
}

async function DeliveryTab({ d }: { d: OrderDetail }) {
  const supabase = await createSupabaseServerClient();
  const { data: fs } = d.can.produce ? await supabase.from("crm_files").select("id, name").eq("entity_type", "order").eq("entity_id", d.row.id).is("deleted_at", null).order("created_at", { ascending: false }) : { data: [] };
  const files = ((fs ?? []) as { id: string; name: string }[]).map((f): [string, string] => [f.id, f.name]);
  return (
    <div className="flex flex-col gap-4">
      {d.deliveries.length === 0 ? <EmptyState title="Chưa có bàn giao" description="Chỉ bàn giao dòng đã qua kiểm tra chất lượng và gửi khách duyệt." /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="delivery-table"><thead><tr><th className={th}>Ngày</th><th className={th}>Dòng</th><th className={cn(th, "text-right")}>SL</th><th className={th}>Hình thức</th><th className={th}>Trạng thái</th><th className={th}>Người bàn giao</th><th className={th}> </th></tr></thead>
          <tbody className="divide-y">{d.deliveries.map((x) => <tr key={x.id} data-testid="delivery-row"><td className={td}>{fmtDate(x.delivered_on)}</td><td className={td}>{d.items.find((i) => i.id === x.order_item_id)?.description}</td><td className={cn(td, "text-right tabular-nums")}>{x.quantity}</td>
            <td className={td}>{DELIVERY_METHOD[x.method] ?? x.method}{x.url ? <a href={x.url} target="_blank" rel="noopener noreferrer" className="ml-1 text-primary hover:underline">Mở</a> : null}{x.file_id ? <a href={`/don-hang/tep/${x.file_id}`} className="ml-1 text-primary hover:underline">Tải tệp</a> : null}</td><td className={td}><B m={DELIVERY_STATUS} k={x.status} /></td><td className={td}>{x.delivered_by ?? "—"}</td>
            <td className={td}>{d.can.manage && x.status !== "rejected" ? <details><summary className="cursor-pointer text-xs text-primary">Hủy…</summary><div className="mt-2"><RejectDeliveryForm id={x.id} /></div></details> : null}</td></tr>)}</tbody></table></div>)}
      {d.can.produce ? d.items.filter((i) => i.status === "review").map((i) => <Sec key={i.id} title={`Bàn giao — ${i.position}. ${i.description}`} hint={`Đã bàn giao ${i.delivered_quantity}/${i.quantity}.`}><DeliveryForm item={i.id} max={Math.max(0, i.quantity - i.delivered_quantity)} files={files} /></Sec>) : null}
    </div>
  );
}

async function AcceptTab({ d }: { d: OrderDetail }) {
  const supabase = await createSupabaseServerClient();
  const { data: fs } = d.can.accept ? await supabase.from("crm_files").select("id, name").eq("entity_type", "order").eq("entity_id", d.row.id).is("deleted_at", null).in("kind", ["acceptance_minutes", "handover", "evidence"]).order("created_at", { ascending: false }) : { data: [] };
  const files = ((fs ?? []) as { id: string; name: string }[]).map((f): [string, string] => [f.id, f.name]);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3"><Tile label="Giá trị đơn" value={vnd(d.row.total)} /><Tile label="Đã nghiệm thu" value={vnd(d.row.accepted_value)} testId="acc-total" tone="green" /><Tile label="Còn lại" value={vnd(d.row.remaining_value)} /></div>
      <p className="text-xs text-muted-foreground">Nghiệm thu ghi vào <strong>sổ nghiệm thu chung của hợp đồng</strong> (kèm dòng đơn hàng) — hợp đồng và đơn hàng cùng thấy một số liệu, không cộng trùng.</p>
      {d.acceptances.length === 0 ? <EmptyState title="Chưa có nghiệm thu" /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="acceptance-table"><thead><tr><th className={th}>Ngày</th><th className={th}>Dòng</th><th className={cn(th, "text-right")}>SL</th><th className={cn(th, "text-right")}>Giá trị</th><th className={th}>Xác nhận</th></tr></thead>
          <tbody className="divide-y">{d.acceptances.map((a) => <tr key={a.id} data-testid="acceptance-row"><td className={td}>{fmtDate(a.accepted_on)}</td><td className={td}>{a.subject}</td><td className={cn(td, "text-right tabular-nums")}>{a.quantity}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(a.value)}</td><td className={td}>{a.confirmed_by_name}{a.minutes_file_id ? <a href={`/don-hang/tep/${a.minutes_file_id}`} className="ml-1 text-xs text-primary hover:underline">Biên bản</a> : null}</td></tr>)}</tbody></table></div>)}
      {d.can.accept ? d.items.filter((i) => ["review", "delivered"].includes(i.status) && i.delivered_quantity > i.accepted_quantity).map((i) => <Sec key={i.id} title={`Nghiệm thu — ${i.position}. ${i.description}`} hint={`Đã bàn giao ${i.delivered_quantity}, đã nghiệm thu ${i.accepted_quantity}.`}><AcceptForm item={i.id} max={i.delivered_quantity - i.accepted_quantity} files={files} /></Sec>) : null}
    </div>
  );
}

function CostTab({ d }: { d: OrderDetail }) {
  const c = d.cost;
  if (!c) return <Alert tone="info">Bạn không có quyền xem chi phí / lợi nhuận.</Alert>;
  const m = (v: number | null) => (v === null || v === undefined ? "Chưa có dữ liệu" : vnd(v));
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="cost-tiles"><Tile label="Giá vốn dự kiến" value={m(c.planned_cost)} /><Tile label="Lợi nhuận dự kiến" value={m(c.planned_profit)} testId="cost-planned" /><Tile label="Chi phí thực tế gắn đơn" value={m(c.cost)} testId="cost-actual-cost" /><Tile label="Lợi nhuận thực tế" value={m(c.actual_profit)} testId="cost-actual" /></div>
      <p className="text-xs text-muted-foreground">Chi phí thực tế = chi phí đã duyệt gắn trực tiếp với video của các dòng đơn hàng. Chi phí cấp dự án chưa gắn video <strong>không</strong> được chia vào đơn (tránh cộng trùng): {vnd(c.project_cost_unallocated)}. Lợi nhuận thực tế = doanh thu trước thuế của phần đã nghiệm thu − chi phí thực tế; thiếu video / dữ liệu thì “Chưa có dữ liệu”.</p>
      {c.expenses.length ? <div className={TBL}><table className="w-full text-sm"><thead><tr><th className={th}>Ngày</th><th className={th}>Người nhận</th><th className={cn(th, "text-right")}>Số tiền</th><th className={th}>Thanh toán</th></tr></thead><tbody className="divide-y">{c.expenses.map((e) => <tr key={e.id}><td className={td}>{fmtDate(e.occurred_on)}</td><td className={td}>{e.payee_name ?? "—"}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(e.amount)}</td><td className={td}>{e.payment === "paid" ? "Đã chi" : "Chưa chi"}</td></tr>)}</tbody></table></div> : <EmptyState title="Chưa có chi phí gắn video của đơn hàng" />}
    </div>
  );
}

async function FilesTab({ d, ctx }: { d: OrderDetail; ctx: MyContext }) {
  if (!can(ctx, "crm.files")) return <Alert tone="info" data-testid="files-denied">Bạn không có quyền xem hoặc tải tài liệu của đơn hàng.</Alert>;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("crm_files").select("id, kind, name, mime, size_bytes, version, created_at").eq("entity_type", "order").eq("entity_id", d.row.id).is("deleted_at", null).order("created_at", { ascending: false });
  const rows = (data ?? []) as { id: string; kind: string; name: string; mime: string; size_bytes: number; version: number; created_at: string }[];
  const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  return (
    <div className="flex flex-col gap-4">
      {d.can.files && d.can.write && !["cancelled", "completed"].includes(st(d)) ? <Sec title="Tải tài liệu lên" hint="Brief, kịch bản, biên bản QC / bàn giao / nghiệm thu. Mọi lượt tải kiểm tra quyền và ghi nhật ký."><FileUploader entity={d.row.id} type="order" kind="evidence" labels={ORDER_FILE_KIND} endpoint="/don-hang/tep/tai-len" /></Sec> : null}
      {rows.length === 0 ? <EmptyState title="Chưa có tài liệu" /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="file-table"><thead><tr><th className={th}>Tên tệp</th><th className={th}>Phân loại</th><th className={th}>Phiên bản</th><th className={cn(th, "text-right")}>Dung lượng</th><th className={th}>Ngày</th><th className={th}> </th></tr></thead>
          <tbody className="divide-y">{rows.map((f) => <tr key={f.id} data-testid="file-row"><td className={cn(td, "max-w-64 truncate font-medium")}>{f.name}</td><td className={td}>{ORDER_FILE_KIND[f.kind] ?? f.kind}</td><td className={td}>v{f.version}</td><td className={cn(td, "text-right tabular-nums")}>{size(f.size_bytes)}</td><td className={td}>{fmtDate(f.created_at)}</td>
            <td className={td}><span className="inline-flex items-center gap-2">{/^(application\/pdf|image\/)/.test(f.mime) ? <a href={`/don-hang/tep/${f.id}?xem=1`} target="_blank" rel="noreferrer" className="text-primary hover:underline">Xem</a> : null}<a href={`/don-hang/tep/${f.id}`} className="text-primary hover:underline" data-testid="file-download">Tải xuống</a>
              {d.can.files && d.can.write ? <RpcButton rpc="delete_crm_file" args={{ p_id: f.id }} label="Xóa" confirm="Xóa tệp này?" revalidate={["/don-hang"]} /> : null}</span></td></tr>)}</tbody></table></div>)}
    </div>
  );
}

async function HistoryTab({ d }: { d: OrderDetail }) {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("order_history", { p_id: d.row.id, p_limit: 150 });
  const items = (data ?? []) as { at: string; action: string; by: string | null; details: Record<string, unknown> }[];
  const T: Record<string, string> = { "order.create": "Tạo đơn hàng", "order.update": "Chỉnh sửa", "order.allocate": "Đổi phân bổ", "order.confirm": "Xác nhận", "order.status": "Đổi trạng thái", "order.hold": "Tạm dừng", "order.resume": "Tiếp tục", "order.cancel": "Hủy", "order.complete": "Hoàn thành", "order.assign": "Phân công",
    "order.wbs": "Lập kế hoạch", "order.wbs_status": "Cập nhật đầu việc", "order.wbs_delete": "Xóa đầu việc", "order.resource": "Phân bổ nguồn lực", "order.resource_delete": "Xóa phân bổ", "order.item_status": "Chuyển trạng thái dòng", "order.video": "Liên kết video", "order.project": "Liên kết dự án", "order.qc": "Kiểm tra chất lượng",
    "order.revision": "Yêu cầu chỉnh sửa", "order.revision_status": "Xử lý chỉnh sửa", "order.delivery": "Bàn giao", "order.delivery_reject": "Hủy bàn giao", "order.accept": "Nghiệm thu", "order.export": "Xuất dữ liệu", "order.file_add": "Tải tệp lên", "order.file_delete": "Xóa tệp", "order.file_download": "Tải tệp xuống" };
  if (!items.length) return <EmptyState title="Chưa có lịch sử" />;
  return <ol className="flex flex-col gap-3" data-testid="history-list">{items.map((i, n) => <li key={n} className="rounded-xl border bg-card p-3 text-sm" data-action={i.action}><p className="font-medium">{T[i.action] ?? i.action}<span className="ml-2 text-xs font-normal text-muted-foreground">{fmtDateTime(i.at)} · {i.by ?? "Hệ thống"}{i.details?.auto ? " (tự động theo tiến độ dòng)" : ""}</span></p>
    {i.details?.reason ? <p className="mt-1 text-xs">Lý do: {String(i.details.reason)}</p> : null}{i.details?.from ? <p className="mt-1 text-xs">{String(i.details.from)} → {String(i.details.to)}</p> : null}</li>)}</ol>;
}
