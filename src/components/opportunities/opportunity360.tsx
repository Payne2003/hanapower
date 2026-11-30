import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, FileText, Mail } from "lucide-react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { can } from "@/lib/auth";
import { loadLookups } from "@/lib/entities";
import { CONTRACT_STATUS, PROJECT_STAGE, QUOTE_STATUS, TASK_PRIORITY, TASK_STATUS, TASK_TYPE, badge } from "@/lib/status-maps";
import { formatDate, formatDateTime } from "@/lib/dates";
import type { MyContext } from "@/lib/types";
import { getOppDetail } from "@/lib/opportunities";
import {
  ACTIVITY_LABEL, APPROVAL_KIND, APPROVAL_STATUS, COMMISSION_STATUS, COST_CATEGORY, DETAIL_TABS, FORECAST_CAT, LOST_REASONS, MEMBER_ROLES, OPP_FILE_KIND, OPP_PRIORITY, OPP_TYPES, REQUIRED_FIELDS, RISK_LEVEL, fileHref, vnd,
  type OppDetail,
} from "@/lib/opp-ui";
import { ROLES, INFLUENCE } from "@/lib/contact-ui";
import { Avatar } from "@/components/ui/page-header";
import { Alert, EmptyState } from "@/components/ui/alert";
import { RpcButton } from "@/components/rpc-button";
import { Disclosure } from "@/components/disclosure";
import { NotesPanel } from "@/components/notes-panel";
import { FileUploader } from "@/components/contacts/contact-forms";
import { HealthBadge } from "@/components/opportunities/opp-table";
import { RunButton } from "@/components/opportunities/run-button";
import {
  ApprovalForm, ChecklistForm, CloseForm, CommitteeAddForm, CompetitorForm, ConvertForm, CostForm, LineForm, MemberForm, OppActivityForm, OppAssignForm, OppForm, OppTaskForm, StageChangeForm,
} from "@/components/opportunities/opp-forms";
import { createContractAction, createQuoteAction, generateCommissionsAction } from "@/app/(app)/co-hoi/actions";
import { PriceDiffPanel } from "@/components/pricing/price-diff";
import { cn } from "@/lib/utils";

const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap";
const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap";
const TBL = "overflow-x-auto rounded-xl border bg-card";
const td = "px-3 py-2";
type Opt = [string, string];
type J = Record<string, unknown>;

function Sec({ title, hint, children, testId }: { title: string; hint?: string; children: React.ReactNode; testId?: string }) {
  return <section className="rounded-xl border bg-card p-4" data-testid={testId}><h3 className="text-sm font-semibold">{title}</h3>{hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}<div className="mt-3">{children}</div></section>;
}
function Kv({ k, children }: { k: string; children: React.ReactNode }) { return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5 break-words text-sm">{children || "—"}</dd></div>; }
function Tile({ label, value, tone, testId }: { label: string; value: React.ReactNode; tone?: "red" | "amber"; testId?: string }) {
  return <div className="rounded-xl border bg-card p-3"><p className="text-xs text-muted-foreground">{label}</p><p className={cn("mt-0.5 text-lg font-semibold tabular-nums", tone === "red" && "text-red-700", tone === "amber" && "text-amber-700")} data-testid={testId}>{value}</p></div>;
}
const FIELD_LABEL: Record<string, string> = { name: "Tên", account_id: "Khách hàng", contact_id: "Người liên hệ", owner_id: "Người phụ trách", price_book_id: "Bảng giá", expected_revenue: "Giá trị", win_probability: "Xác suất", expected_close_date: "Dự kiến chốt",
  opp_type: "Loại cơ hội", source_id: "Nguồn", priority: "Ưu tiên", next_step: "Bước tiếp theo", needs: "Nhu cầu", goal: "Mục tiêu", problem: "Vấn đề", scope: "Phạm vi", commercial_terms: "Điều kiện thương mại", payment_terms: "Điều khoản thanh toán",
  manager_note: "Ghi chú quản lý", budget_amount: "Ngân sách", budget_verified: "Xác minh ngân sách", need_verified: "Xác minh nhu cầu", deleted_at: "Lưu trữ lúc", forecast: "Forecast", stage: "Giai đoạn" };

export async function Opportunity360({ id, tab, tabHref, variant, ctx, sp = {} }: { id: string; tab: string; tabHref: (k: string) => string; variant: "panel" | "page"; ctx: MyContext; sp?: Record<string, string | undefined> }) {
  const d = await getOppDetail(id);
  if (!d) { if (variant === "page") notFound(); return <div className="p-6"><EmptyState title="Không tìm thấy cơ hội" description="Cơ hội không tồn tại hoặc bạn không có quyền xem." /></div>; }
  const canWrite = can(ctx, "crm.manage") && !d.deleted_at;
  const closed = d.stage_kind === "won" || d.stage_kind === "lost";
  const tabs = DETAIL_TABS.filter((t) => (t.needs === "audit" ? d.can.audit : true)).slice();
  const all = canWrite && !closed ? [...tabs, { key: "chinh-sua", label: "Chỉnh sửa" }] : tabs;
  const active = all.some((t) => t.key === tab) ? tab : "tong-quan";
  const H = variant === "page" ? "h1" : "h2";
  const prio = OPP_PRIORITY[d.priority];
  const supabase = await createSupabaseServerClient();
  const { data: quotes } = await supabase.from("quotes").select("id, code, status").eq("opportunity_id", id).is("deleted_at", null).order("version", { ascending: false });
  const accepted = (quotes ?? []).find((q) => q.status === "accepted");
  const { data: con } = d.contact_id ? await supabase.from("contacts").select("emails").eq("id", d.contact_id).maybeSingle() : { data: null };
  const email = ((con?.emails as string[] | undefined) ?? [])[0];

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-5" data-testid="opportunity360" data-opp-id={id}>
      <header className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <Avatar name={d.account_name} className="size-12 text-base" />
          <div className="min-w-0 flex-1">
            <H className="break-words text-xl font-semibold leading-tight tracking-tight" data-testid="panel-title">{d.name}</H>
            <p className="mt-0.5 text-sm text-muted-foreground"><span className="font-mono" data-testid="panel-code">{d.code}</span> · <Link href={`/tai-khoan/${d.account_id}`} className="text-primary hover:underline">{d.account_name}</Link></p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className={cn(chip, "text-white")} style={{ background: d.stage_color }} data-testid="panel-stage">{d.stage_name}</span>
              <span className={cn(chip, prio?.tone)}>Ưu tiên: {prio?.label}</span>
              <span className={cn(chip, FORECAST_CAT[d.forecast]?.tone)}>{FORECAST_CAT[d.forecast]?.label}</span>
              <span data-testid="panel-health"><HealthBadge r={d} /></span>
              {d.overdue ? <span className={cn(chip, "bg-red-50 text-red-700")}>Quá hạn chốt</span> : null}{d.deleted_at ? <span className={cn(chip, "bg-red-50 text-red-700")}>Đã lưu trữ</span> : null}
              {d.labels?.map((l) => <span key={l.id} className={cn(chip, "text-white")} style={{ background: l.color }}>{l.name}</span>)}
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
              <div><dt className="text-xs text-muted-foreground">Giá trị</dt><dd className="font-semibold tabular-nums" data-testid="panel-value">{vnd(d.value)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Xác suất</dt><dd className="font-semibold tabular-nums" data-testid="panel-prob">{Number(d.probability)}%</dd></div>
              <div><dt className="text-xs text-muted-foreground">Doanh thu kỳ vọng</dt><dd className="font-semibold tabular-nums" data-testid="panel-weighted">{vnd(d.weighted)}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Dự kiến chốt</dt><dd className={cn("font-semibold", d.overdue && "text-red-700")}>{d.expected_close_date ? formatDate(d.expected_close_date) : "—"}</dd></div>
            </dl>
            <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">{d.owner_name ? <><Avatar name={d.owner_name} className="size-5 text-[9px]" />Phụ trách: <span className="font-medium text-foreground">{d.owner_name}</span></> : <span className={cn(chip, "bg-amber-50 text-amber-700")}>Chưa giao người phụ trách</span>}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-start gap-2" data-testid="quick-actions">
          {canWrite && !closed ? <Link href={tabHref("chinh-sua")} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Chỉnh sửa</Link> : null}
          {canWrite ? <Link href={`${tabHref("tong-quan")}#doi-giai-doan`} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Thay đổi giai đoạn</Link> : null}
          {canWrite && !closed ? <Link href={tabHref("san-pham")} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Thêm sản phẩm</Link> : null}
          {canWrite && !closed && d.product_count > 0 ? <RunButton run={createQuoteAction.bind(null, id)} label="Tạo báo giá" testId="act-quote" /> : null}
          {canWrite && accepted && d.contract_count === 0 ? <RunButton run={createContractAction.bind(null, accepted.id as string)} label="Tạo hợp đồng" confirm="Tạo hợp đồng từ báo giá đã được chấp nhận?" testId="act-contract" /> : null}
          {canWrite ? <Link href={tabHref("cong-viec")} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Tạo công việc / lịch hẹn</Link> : null}
          {canWrite ? <Link href={tabHref("hoat-dong")} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Ghi nhận cuộc gọi</Link> : null}
          {email ? <a href={`mailto:${email}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted"><Mail className="size-3.5" aria-hidden />Gửi email</a> : null}
          {canWrite ? <Link href={tabHref("deal-room")} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Thêm ghi chú</Link> : null}
          {d.can.files && canWrite ? <Link href={tabHref("tai-lieu")} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Upload tài liệu</Link> : null}
          {canWrite && d.can.close && !closed ? <Link href={`${tabHref("tong-quan")}#dong-co-hoi`} className="inline-flex h-8 items-center rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-medium text-emerald-800 hover:bg-emerald-100" data-testid="act-win">Đánh dấu thắng</Link> : null}
          {canWrite && d.can.close && !closed ? <Link href={`${tabHref("tong-quan")}#dong-co-hoi`} className="inline-flex h-8 items-center rounded-lg border border-red-300 bg-red-50 px-3 text-xs font-medium text-red-800 hover:bg-red-100" data-testid="act-lose">Đánh dấu thua</Link> : null}
          {canWrite && d.can.assign ? <Link href={`${tabHref("tong-quan")}#giao-nguoi`} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Chuyển người phụ trách</Link> : null}
        </div>
      </header>

      <nav aria-label="Các mục của cơ hội" className="-mx-4 overflow-x-auto border-b px-4 sm:-mx-5 sm:px-5" data-testid="panel-tabs">
        <ul className="flex min-w-max gap-1">{all.map((t) => (
          <li key={t.key}><Link href={tabHref(t.key)} replace scroll={false} aria-current={t.key === active ? "page" : undefined} data-testid={`tab-${t.key}`}
            className={cn("inline-block whitespace-nowrap border-b-2 px-3 py-2 text-sm", t.key === active ? "border-primary font-medium text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>{t.label}</Link></li>))}</ul>
      </nav>

      <div data-testid={`tab-content-${active}`}>
        {active === "tong-quan" ? <Overview d={d} ctx={ctx} canWrite={canWrite} closed={closed} /> : null}
        {active === "khach-hang" ? <CustomerTab d={d} canWrite={canWrite} /> : null}
        {active === "san-pham" ? <ProductsTab d={d} canWrite={canWrite} closed={closed} /> : null}
        {active === "bao-gia" ? <QuotesTab d={d} canWrite={canWrite} closed={closed} /> : null}
        {active === "hop-dong" ? <ContractsTab d={d} canWrite={canWrite} acceptedQuote={accepted?.id as string | undefined} /> : null}
        {active === "deal-room" ? <DealRoom d={d} canWrite={canWrite} ctx={ctx} /> : null}
        {active === "cong-viec" ? <TasksTab d={d} canWrite={canWrite} /> : null}
        {active === "playbook" ? <PlaybookTab d={d} /> : null}
        {active === "doi-thu" ? <CompetitorsTab d={d} canWrite={canWrite} /> : null}
        {active === "tai-chinh" ? <FinanceTab d={d} canWrite={canWrite} /> : null}
        {active === "phe-duyet" ? <ApprovalsTab d={d} canWrite={canWrite} ctx={ctx} /> : null}
        {active === "tai-lieu" ? <FilesTab d={d} canWrite={canWrite} ctx={ctx} /> : null}
        {active === "hoat-dong" ? <ActivityTab d={d} canWrite={canWrite} sp={sp} /> : null}
        {active === "nhat-ky" ? <AuditTab d={d} /> : null}
        {active === "chinh-sua" ? <EditTab d={d} ctx={ctx} /> : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------
async function Overview({ d, ctx, canWrite, closed }: { d: OppDetail; ctx: MyContext; canWrite: boolean; closed: boolean }) {
  const supabase = await createSupabaseServerClient();
  const [L, { data: hist }, { data: checklist }, { data: qs }, { data: st }] = await Promise.all([
    loadLookups(["people"]),
    supabase.from("opportunity_stage_history").select("from_stage_id, to_stage_id, changed_at, note, days_in_prev, changed_by").eq("opportunity_id", d.id).order("changed_at", { ascending: false }).limit(10),
    supabase.from("opportunity_checklist_items").select("id, label, required, done, done_at, note").eq("opportunity_id", d.id).eq("stage_id", d.stage_id).order("required", { ascending: false }).order("label"),
    supabase.from("quotes").select("id, code, version").eq("opportunity_id", d.id).eq("status", "accepted").is("deleted_at", null),
    supabase.from("pipeline_stages").select("id, name").eq("pipeline_id", d.pipeline_id),
  ]);
  const stageName = new Map((st ?? []).map((s) => [s.id as string, s.name as string]));
  const people = L.people ?? [];
  const wonStage = d.stages.find((s) => s.kind === "won"), lostStage = d.stages.find((s) => s.kind === "lost");
  const raw = d.raw as J;
  const sorted = [...d.score_factors].sort((a, b) => Number(a.score ?? 101) - Number(b.score ?? 101));
  const actions = sorted.filter((f) => f.evaluable && Number(f.score) < 60).slice(0, 5);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="overview-tiles">
        <Tile label="Giai đoạn" value={d.stage_name} /><Tile label="Ngày ở giai đoạn" value={d.stage_kind === "open" ? `${d.days_in_stage}${d.expected_days ? ` / ${d.expected_days}` : ""}` : "—"} tone={d.expected_days && d.days_in_stage > d.expected_days ? "amber" : undefined} />
        <Tile label="Tương tác gần nhất" value={d.last_activity ? formatDate(d.last_activity.slice(0, 10)) : "Chưa có"} tone={d.stale ? "amber" : undefined} /><Tile label="Báo giá / hợp đồng" value={`${d.quote_count} / ${d.contract_count}`} />
      </div>
      {d.gate ? <Alert tone="warning" data-testid="gate-alert"><AlertTriangle className="mr-1.5 inline size-4" aria-hidden />{d.gate}</Alert> : null}
      {d.stage_kind === "lost" ? <Alert tone="info">Đã thua — {LOST_REASONS[String(raw.lost_reason_code)] ?? "lý do khác"}{raw.lost_note ? `: ${String(raw.lost_note)}` : ""}{raw.lost_competitor ? ` · đối thủ: ${String(raw.lost_competitor)}` : ""}</Alert> : null}
      {d.stage_kind === "won" ? <Alert tone="success">Đã thắng ngày {d.closed_on ? formatDate(d.closed_on) : "—"} — {String(raw.win_reason ?? "")}{raw.agreed_value ? ` · giá trị đã thống nhất ${vnd(Number(raw.agreed_value))}` : ""}. Đây là kết quả bán hàng, chưa phải doanh thu kế toán.</Alert> : null}

      <Sec title="Deal Health Score" hint="Điểm 0–100 từ dữ liệu có thể kiểm chứng, theo trọng số quản trị cấu hình. Không đồng nghĩa với xác suất thắng; thiếu dữ liệu thì không chấm." testId="health-card">
        {d.stage_kind !== "open" ? <p className="text-sm text-muted-foreground">Không chấm điểm cho cơ hội đã đóng / tạm hoãn.</p> : d.health_scored && d.health_score !== null ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline gap-3"><span className="text-3xl font-semibold tabular-nums" data-testid="health-score">{d.health_score}</span><span className="text-sm text-muted-foreground">/ 100</span><HealthBadge r={d} /><span className="text-xs text-muted-foreground">Dữ liệu đánh giá được: {d.health_evaluable_pct}% trọng số</span></div>
            <div className={TBL}><table className="w-full text-sm" data-testid="health-factors"><thead><tr><th className={th}>Yếu tố</th><th className={cn(th, "text-right")}>Điểm</th><th className={cn(th, "text-right")}>Trọng số</th><th className={th}>Dữ liệu</th></tr></thead>
              <tbody className="divide-y">{d.score_factors.map((f) => (
                <tr key={f.key} className={cn(!f.evaluable && "text-muted-foreground")}><td className="px-3 py-1.5">{f.label}</td><td className="px-3 py-1.5 text-right tabular-nums">{f.evaluable && f.score !== null ? f.score : "—"}</td><td className="px-3 py-1.5 text-right tabular-nums">{f.weight}</td>
                  <td className="px-3 py-1.5 text-xs">{f.evaluable ? (f.value === null || f.value === undefined ? "Chưa có dữ liệu" : String(f.value)) : "Chưa có dữ liệu (không tính)"}</td></tr>))}</tbody></table></div>
            {actions.length ? <div data-testid="health-actions"><p className="text-sm font-medium">Hành động đề xuất</p><ul className="mt-1 list-disc pl-5 text-sm">{actions.map((f) => <li key={f.key}>{f.action}</li>)}</ul></div> : <p className="text-sm text-emerald-700">Không có yếu tố nào dưới mức cần xử lý.</p>}
          </div>
        ) : <p className="text-sm text-muted-foreground" data-testid="health-insufficient">Chưa đủ dữ liệu để chấm điểm sức khỏe (cơ hội mới tạo hoặc thiếu thông tin). Ghi nhận tương tác, người ra quyết định, ngân sách, bước tiếp theo… để có điểm.</p>}
      </Sec>

      <Sec title="Thông tin cơ hội" testId="info">
        <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
          <Kv k="Khách hàng"><Link href={`/tai-khoan/${d.account_id}`} className="text-primary hover:underline">{d.account_name}</Link></Kv><Kv k="Người liên hệ chính">{d.contact_id ? <Link href={`/lien-he/${d.contact_id}`} className="text-primary hover:underline">{d.contact_name}</Link> : null}</Kv>
          <Kv k="Pipeline">{d.pipeline_name}</Kv><Kv k="Loại cơ hội">{OPP_TYPES[d.opp_type]}</Kv><Kv k="Nguồn">{d.source_name}</Kv><Kv k="Bảng giá">{d.price_book_name}</Kv>
          <Kv k="Mục tiêu của khách hàng">{raw.goal as string}</Kv><Kv k="Nhu cầu">{raw.needs as string}</Kv><Kv k="Vấn đề cần giải quyết">{raw.problem as string}</Kv><Kv k="Phạm vi dịch vụ">{raw.scope as string}</Kv>
          <Kv k="Hiện trạng">{raw.current_situation as string}</Kv><Kv k="Giải pháp đề xuất">{raw.solution as string}</Kv>
          <Kv k="Ngân sách khách hàng">{raw.budget_amount ? `${vnd(Number(raw.budget_amount))} · ${raw.budget_verified ? "đã xác minh" : "chưa xác minh"}` : null}</Kv><Kv k="Thời gian thực hiện">{raw.duration_note as string}</Kv>
          <Kv k="Điều kiện thương mại">{raw.commercial_terms as string}</Kv><Kv k="Điều khoản thanh toán">{raw.payment_terms as string}</Kv>
          <Kv k="Giá trị giao dịch">{vnd(d.value)}</Kv><Kv k="Xác suất / giai đoạn">{Number(d.probability)}% · {d.stage_name}</Kv>
          <Kv k="Bước hành động tiếp theo">{d.next_step}{d.next_step_date ? ` (${formatDate(d.next_step_date)})` : ""}</Kv><Kv k="Nhân viên phụ trách">{d.owner_name}</Kv>
          <div className="sm:col-span-2"><Kv k="Ghi chú quản lý">{raw.manager_note as string}</Kv></div>
          <Kv k="Ngày tạo">{formatDate(d.created_at.slice(0, 10))}</Kv><Kv k="Cập nhật lần cuối">{formatDate(d.updated_at.slice(0, 10))}</Kv>
        </dl>
      </Sec>

      {canWrite && !closed ? (
        <Sec title="Đổi giai đoạn" hint="Backend kiểm tra quyền, điều kiện chuyển vào / ra, trường bắt buộc, checklist và phê duyệt." testId="stage-section">
          <div id="doi-giai-doan" />
          <StageChangeForm id={d.id} version={d.version} stages={d.stages} currentId={d.stage_id} />
        </Sec>
      ) : null}
      {canWrite && !closed && d.can.close && wonStage && lostStage ? (
        <Sec title="Đóng cơ hội" hint="Đóng thắng cần báo giá được khách chấp nhận và thông tin thắng; đóng thua cần lý do." testId="close-section">
          <div id="dong-co-hoi" />
          <div className="flex flex-col gap-3">
            <Disclosure summary="Đánh dấu thắng"><div className="p-4"><CloseForm id={d.id} version={d.version} kind="won" stageId={wonStage.id} value={d.value} quotes={(qs ?? []).map((q): Opt => [q.id as string, `${q.code} v${q.version}`])} blockers={wonStage.blockers} /></div></Disclosure>
            <Disclosure summary="Đánh dấu thua"><div className="p-4"><CloseForm id={d.id} version={d.version} kind="lost" stageId={lostStage.id} value={d.value} quotes={[]} blockers={lostStage.blockers.filter((b) => !b.startsWith("Checklist"))} /></div></Disclosure>
          </div>
        </Sec>
      ) : null}
      {closed && d.can.reopen && !d.deleted_at ? (
        <Sec title="Mở lại cơ hội" hint="Cần quyền; ghi nhật ký lý do. Không mở lại được khi có hợp đồng đang hiệu lực."><RpcButton rpc="reopen_opportunity" args={{ p_id: d.id }} label="Mở lại cơ hội" prompt={{ text: "Lý do mở lại cơ hội?", arg: "p_reason", required: true }} revalidate={["/co-hoi"]} /></Sec>
      ) : null}

      <Sec title={`Checklist giai đoạn “${d.stage_name}” (${(checklist ?? []).filter((c) => c.done).length}/${(checklist ?? []).length})`} hint="Mục bắt buộc phải xong trước khi chuyển tiếp." testId="checklist">
        {(checklist ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Giai đoạn này chưa có checklist.</p> : (
          <ul className="divide-y">{(checklist ?? []).map((c) => (
            <li key={c.id as string} className="flex flex-wrap items-center gap-2 py-1.5 text-sm" data-testid="checklist-item"><span className={cn("flex-1", c.done && "text-muted-foreground line-through")}>{c.label as string}{c.required ? <span className={cn(chip, "ml-2 bg-red-50 text-red-700")}>Bắt buộc</span> : null}</span>
              {canWrite && !closed ? <RpcButton rpc="set_checklist_item" args={{ p_id: c.id as string, p_done: !c.done }} label={c.done ? "Bỏ đánh dấu" : "Hoàn thành"} variant="ghost" revalidate={["/co-hoi"]} /> : c.done ? <span className="text-xs text-emerald-700">Đã xong</span> : null}</li>))}</ul>)}
        {canWrite && !closed ? <div className="mt-3"><ChecklistForm opp={d.id} canRequire={d.can.approve} /></div> : null}
      </Sec>

      <Sec title="Lịch sử giai đoạn" testId="stage-history">
        <ul className="divide-y text-sm">{(hist ?? []).map((h, i) => (
          <li key={i} className="flex flex-wrap items-center gap-x-2 py-1.5"><span className="text-xs text-muted-foreground">{formatDateTime(h.changed_at as string)}</span>
            <span>{h.from_stage_id ? `${stageName.get(h.from_stage_id as string) ?? "—"} → ` : "Tạo: "}<strong>{stageName.get(h.to_stage_id as string) ?? "—"}</strong></span>{h.days_in_prev !== null ? <span className="text-xs text-muted-foreground">({h.days_in_prev as number} ngày ở giai đoạn trước)</span> : null}{h.note ? <span className="text-muted-foreground">· {h.note as string}</span> : null}</li>))}</ul>
      </Sec>

      {canWrite && d.can.assign && !closed ? <Sec title="Chuyển người phụ trách"><div id="giao-nguoi" /><OppAssignForm opp={d.id} owner={d.owner_id} people={people} /></Sec> : null}
      {ctx.permissions.includes("crm.archive") ? (
        <div className="flex gap-2">{d.deleted_at ? <RpcButton rpc="restore_opportunities" args={{ p_ids: [d.id] }} label="Khôi phục cơ hội" revalidate={["/co-hoi"]} />
          : <RpcButton rpc="archive_opportunities" args={{ p_ids: [d.id], p_reason: null }} label="Lưu trữ cơ hội" confirm="Lưu trữ cơ hội này? Có thể khôi phục sau." revalidate={["/co-hoi"]} />}</div>
      ) : null}
    </div>
  );
}

async function CustomerTab({ d, canWrite }: { d: OppDetail; canWrite: boolean }) {
  const supabase = await createSupabaseServerClient();
  const [{ data: committee }, { data: acts }, { data: cts }, { data: acc }] = await Promise.all([
    supabase.from("opportunity_contacts").select("id, contact_id, role, influence, verified, verification_source").eq("opportunity_id", d.id),
    supabase.from("account_activities").select("kind, summary, occurred_at, result, contact_id").eq("account_id", d.account_id).order("occurred_at", { ascending: false }).limit(12),
    supabase.from("contacts").select("id, first_name, last_name, job_title").eq("account_id", d.account_id).is("deleted_at", null).order("last_name"),
    supabase.from("accounts").select("id, name, code, type, stage, province, owner_id").eq("id", d.account_id).maybeSingle(),
  ]);
  const name = new Map(((cts ?? []) as { id: string; first_name: string; last_name: string; job_title: string | null }[]).map((c) => [c.id, `${c.last_name} ${c.first_name}`.trim()]));
  const rows = (committee ?? []) as { id: string; contact_id: string; role: string; influence: string; verified: boolean; verification_source: string | null }[];
  const byRole = (r: string) => rows.filter((x) => x.role === r);
  const slot = (label: string, role: string) => { const m = byRole(role); return <Kv k={label}>{m.length ? m.map((x) => <span key={x.id} className="mr-2 inline-flex items-center gap-1"><Link href={`/lien-he/${x.contact_id}`} className="text-primary hover:underline">{name.get(x.contact_id) ?? "—"}</Link>{x.verified ? "✓" : <span className="text-xs text-amber-700">(chưa xác minh)</span>}</span>) : <span className="text-xs text-amber-700">Chưa có</span>}</Kv>; };
  return (
    <div className="flex flex-col gap-4">
      <Sec title="Doanh nghiệp khách hàng" testId="customer-block">
        <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2"><Kv k="Khách hàng"><Link href={`/tai-khoan/${d.account_id}`} className="text-primary hover:underline" data-testid="customer360-link">{d.account_name}</Link> <span className="font-mono text-xs text-muted-foreground">{d.account_code}</span></Kv>
          <Kv k="Ngành nghề">{d.industry_name}</Kv><Kv k="Khu vực">{acc?.province as string}</Kv><Kv k="Người liên hệ chính">{d.contact_id ? <Link href={`/lien-he/${d.contact_id}`} className="text-primary hover:underline" data-testid="contact360-link">{d.contact_name}</Link> : <span className="text-xs text-amber-700">Chưa có</span>}</Kv></dl>
      </Sec>
      <Sec title="Buying Committee" hint="Vai trò chỉ do người dùng gán và xác minh — hệ thống không suy ra từ chức danh. Cùng dữ liệu với tab Buying Committee của Contact 360." testId="committee">
        <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">{slot("Người ra quyết định", "decision_maker")}{slot("Người phê duyệt ngân sách", "economic_buyer")}{slot("Người đánh giá kỹ thuật", "technical_buyer")}{slot("Người sử dụng dịch vụ", "end_user")}{slot("Champion", "champion")}{slot("Mua hàng / pháp lý", "procurement")}</dl>
        {rows.length ? <div className={cn(TBL, "mt-3")}><table className="w-full text-sm" data-testid="committee-table"><thead><tr><th className={th}>Liên hệ</th><th className={th}>Vai trò</th><th className={th}>Ảnh hưởng</th><th className={th}>Xác minh</th></tr></thead>
          <tbody className="divide-y">{rows.map((m) => <tr key={m.id}><td className={td}><Link href={`/lien-he/${m.contact_id}?tab=so-do`} className="text-primary hover:underline">{name.get(m.contact_id) ?? "—"}</Link></td><td className={td}><span className={cn(chip, ROLES[m.role]?.tone)}>{ROLES[m.role]?.short ?? m.role}</span></td>
            <td className={td}>{INFLUENCE[m.influence]?.label}</td><td className={td}>{m.verified ? `Đã xác minh${m.verification_source ? ` · ${m.verification_source}` : ""}` : "Chưa xác minh"}</td></tr>)}</tbody></table></div> : <p className="mt-3 text-sm text-muted-foreground">Chưa gán vai trò nào.</p>}
        {canWrite ? <div className="mt-3"><Disclosure summary="Gán vai trò trong Buying Committee"><div className="p-4"><CommitteeAddForm opp={d.id} contacts={((cts ?? []) as { id: string }[]).map((c): Opt => [c.id, name.get(c.id) ?? "—"])} /></div></Disclosure></div> : null}
        <p className="mt-2 text-xs text-muted-foreground">Relationship Map của từng người xem ở Contact 360 → tab “Sơ đồ quan hệ”.</p>
      </Sec>
      <Sec title="Lịch sử tương tác với khách hàng" testId="customer-activities">
        {(acts ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Chưa có tương tác ghi nhận.</p> : <ul className="divide-y text-sm">{(acts ?? []).map((a, i) => <li key={i} className="py-1.5"><span className="text-xs text-muted-foreground">{formatDate((a.occurred_at as string).slice(0, 10))}</span> · {ACTIVITY_LABEL[a.kind as string] ?? a.kind}{a.contact_id ? ` · ${name.get(a.contact_id as string) ?? ""}` : ""}: {a.summary as string}</li>)}</ul>}
      </Sec>
    </div>
  );
}

type Line = { id: string; product_id: string | null; description: string; unit: string | null; quantity: number; unit_price: number; discount_percent: number; fee_percent: number; tax_percent: number; unit_cost: number; note: string | null; is_optional: boolean; recurring: boolean; total: number };
async function ProductsTab({ d, canWrite, closed }: { d: OppDetail; canWrite: boolean; closed: boolean }) {
  const supabase = await createSupabaseServerClient();
  const [{ data: lines }, { data: prods }, { data: pbs }] = await Promise.all([
    supabase.from("opportunity_products").select("id, product_id, description, unit, quantity, unit_price, discount_percent, fee_percent, tax_percent, unit_cost, note, is_optional, recurring, total").eq("opportunity_id", d.id).order("position").order("created_at"),
    supabase.from("products").select("id, name, code").eq("is_active", true).is("deleted_at", null).order("name").limit(500),
    supabase.from("price_book_products").select("product_id, min_unit_price").eq("price_book_id", d.price_book_id ?? "00000000-0000-0000-0000-000000000000"),
  ]);
  const rows = (lines ?? []) as Line[];
  const min = new Map(((pbs ?? []) as { product_id: string; min_unit_price: number | null }[]).map((p) => [p.product_id, p.min_unit_price]));
  const products: Opt[] = ((prods ?? []) as { id: string; name: string; code: string | null }[]).map((p) => [p.id, `${p.code ? `${p.code} · ` : ""}${p.name}`]);
  const edit = canWrite && !closed;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="value-tiles"><Tile label="Trước thuế (sau chiết khấu)" value={vnd(d.subtotal)} testId="tile-subtotal" /><Tile label="Chiết khấu" value={vnd(d.discount_total)} testId="tile-discount" /><Tile label="Thuế" value={vnd(d.tax_total)} testId="tile-tax" /><Tile label="Tổng giá trị cơ hội" value={vnd(d.value)} testId="tile-total" /></div>
      <p className="text-xs text-muted-foreground">Tổng giá trị = Σ dòng không tùy chọn. Mỗi dòng: tạm tính − chiết khấu + phí + thuế (quy tắc tính một nơi ở CSDL). Giá trị cơ hội ≠ hợp đồng ≠ doanh thu kế toán ≠ tiền thực thu.</p>
      {d.needs.length ? <Alert tone="warning" data-testid="needs-approval"><AlertTriangle className="mr-1.5 inline size-4" aria-hidden />Điều kiện thương mại hiện tại cần phê duyệt: {d.needs.map((n) => (n === "discount" ? "chiết khấu" : n === "below_min" ? "giá dưới mức tối thiểu" : "biên lợi nhuận thấp")).join(", ")}. <Link href={`/co-hoi/${d.id}?tab=phe-duyet`} className="underline">Gửi yêu cầu phê duyệt</Link></Alert> : null}
      {rows.length === 0 ? <EmptyState title="Chưa có sản phẩm / dịch vụ" description={edit ? "Thêm dòng bên dưới rồi tạo báo giá." : undefined} /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="line-table"><thead><tr><th className={th}>Nội dung</th><th className={th}>ĐVT</th><th className={cn(th, "text-right")}>SL</th><th className={cn(th, "text-right")}>Đơn giá</th><th className={cn(th, "text-right")}>CK</th><th className={cn(th, "text-right")}>Phí / Thuế</th>{d.cost_ok ? <th className={cn(th, "text-right")}>Giá vốn</th> : null}<th className={cn(th, "text-right")}>Thành tiền</th><th className={th}> </th></tr></thead>
          <tbody className="divide-y">{rows.map((l) => {
            const below = l.product_id && min.get(l.product_id) != null && Math.round(l.unit_price * (1 - l.discount_percent / 100)) < Number(min.get(l.product_id));
            return (
              <tr key={l.id} className={cn(l.is_optional && "text-muted-foreground")} data-testid="line-row"><td className={td}>{l.description}{l.is_optional ? <span className={cn(chip, "ml-1 bg-slate-100")}>Tùy chọn</span> : null}{l.recurring ? <span className={cn(chip, "ml-1 bg-sky-50 text-sky-700")}>Định kỳ</span> : null}{below ? <span className={cn(chip, "ml-1 bg-red-50 text-red-700")}>Dưới giá tối thiểu</span> : null}{l.note ? <span className="block text-xs text-muted-foreground">{l.note}</span> : null}</td>
                <td className={td}>{l.unit ?? "—"}</td><td className={cn(td, "text-right tabular-nums")}>{l.quantity}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(l.unit_price)}</td><td className={cn(td, "text-right tabular-nums")}>{Number(l.discount_percent)}%</td>
                <td className={cn(td, "text-right tabular-nums")}>{Number(l.fee_percent)}% / {Number(l.tax_percent)}%</td>{d.cost_ok ? <td className={cn(td, "text-right tabular-nums")}>{vnd(l.unit_cost)}</td> : null}<td className={cn(td, "text-right font-medium tabular-nums")}>{vnd(l.total)}</td>
                <td className={td}>{edit ? <RpcButton rpc="delete_opportunity_line" args={{ p_id: l.id }} label="Xóa" confirm="Xóa dòng này?" revalidate={["/co-hoi"]} /> : null}</td></tr>); })}</tbody></table></div>)}
      {edit ? <Sec title="Thêm sản phẩm / dịch vụ" hint="Giá theo bảng giá của cơ hội khi để trống đơn giá. Chiết khấu vượt ngưỡng cần phê duyệt trước khi gửi báo giá.">{<LineForm opp={d.id} products={products} canDiscount={d.can.discount} canCost={d.cost_ok} />}</Sec> : null}
      {edit && rows.length ? <Sec title="Sửa dòng">{rows.map((l) => <div key={l.id} className="mb-2"><Disclosure summary={`Sửa: ${l.description}`}><div className="p-4"><LineForm opp={d.id} products={products} line={l} canDiscount={d.can.discount} canCost={d.cost_ok} /></div></Disclosure></div>)}</Sec> : null}
      {!closed ? <PriceDiffPanel kind="opportunity" id={d.id} canWrite={canWrite} revalidate={[`/co-hoi/${d.id}`]} /> : null}
      <Sec title="Cấu hình thương mại (CPQ)" hint="Báo giá đã phát hành lưu bản chụp giá và điều kiện thương mại — không đổi khi bảng giá / danh mục cập nhật. Mỗi lần phát hành là một phiên bản." testId="cpq">
        <ul className="list-disc space-y-1 pl-5 text-sm"><li>Bảng giá: {d.price_book_name ?? "chưa chọn (chọn ở tab Chỉnh sửa)"}</li><li>Kiểm tra giá tối thiểu / biên lợi nhuận tối thiểu ({d.cfg.min_margin_pct}%): {d.needs.length ? "cần phê duyệt" : "đạt"}</li>
          <li>Ngưỡng phê duyệt chiết khấu: {d.cfg.discount_levels.map((l) => `> ${l.above}% (cấp ${l.level})`).join("; ") || "chưa cấu hình"}</li></ul>
      </Sec>
    </div>
  );
}

async function QuotesTab({ d, canWrite, closed }: { d: OppDetail; canWrite: boolean; closed: boolean }) {
  const supabase = await createSupabaseServerClient();
  const L = await loadLookups(["people"]);
  const { data } = await supabase.from("quotes").select("id, code, version, status, total, subtotal, tax_amount, expiry_date, sent_at, customer_response, customer_response_at, created_by, created_at, terms_snapshot").eq("opportunity_id", d.id).is("deleted_at", null).order("version", { ascending: false });
  const rows = (data ?? []) as { id: string; code: string; version: number; status: string; total: number; subtotal: number; tax_amount: number; expiry_date: string | null; sent_at: string | null; customer_response: string | null; customer_response_at: string | null; created_by: string | null; created_at: string; terms_snapshot: J | null }[];
  const who = (id: string | null) => (id ? L.people?.find(([v]) => v === id)?.[1] ?? "—" : "—");
  const [a, b] = rows;
  const cmp = a && b ? { dTotal: Number(a.total) - Number(b.total), dSub: Number(a.subtotal) - Number(b.subtotal) } : null;
  const liveValue = rows.filter((r) => !["rejected", "expired"].includes(r.status)).slice(0, 1).reduce((s, r) => s + Number(r.total), 0);
  return (
    <div className="flex flex-col gap-4">
      <Alert tone="info">Một cơ hội có nhiều phiên bản báo giá nhưng <strong>không</strong> cộng giá trị các phiên bản: giá trị cơ hội luôn lấy từ các dòng sản phẩm (hiện {vnd(d.value)}); phiên bản hiệu lực mới nhất {liveValue ? vnd(liveValue) : "—"}.</Alert>
      {rows.length === 0 ? <EmptyState title="Chưa có báo giá" description="Tạo báo giá từ các dòng sản phẩm của cơ hội." /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="quote-table"><thead><tr><th className={th}>Mã</th><th className={th}>Phiên bản</th><th className={cn(th, "text-right")}>Giá trị</th><th className={th}>Người lập</th><th className={th}>Ngày gửi</th><th className={th}>Hết hạn</th><th className={th}>Trạng thái</th><th className={th}>Phản hồi KH</th><th className={th}>File</th></tr></thead>
          <tbody className="divide-y">{rows.map((q) => (
            <tr key={q.id}><td className={td}><Link href={`/bao-gia/${q.id}`} className="font-medium text-primary hover:underline">{q.code}</Link></td><td className={td}>v{q.version}{q.terms_snapshot ? <span className={cn(chip, "ml-1 bg-slate-100")}>Đã chụp giá</span> : null}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(q.total)}</td><td className={td}>{who(q.created_by)}</td>
              <td className={td}>{q.sent_at ? formatDate(q.sent_at.slice(0, 10)) : "—"}</td><td className={td}>{q.expiry_date ? formatDate(q.expiry_date) : "—"}</td><td className={td}>{badge(QUOTE_STATUS, q.status)}</td>
              <td className={td}>{q.customer_response === "accepted" ? "Chấp nhận" : q.customer_response === "rejected" ? "Từ chối" : "—"}</td><td className={td}><a href={`/bao-gia/${q.id}/pdf`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline"><FileText className="size-3.5" aria-hidden />PDF</a></td></tr>))}</tbody></table></div>)}
      {cmp && a && b ? <Sec title={`So sánh phiên bản v${a.version} và v${b.version}`} testId="quote-compare"><p className="text-sm">Giá trị: {vnd(b.total)} → <strong>{vnd(a.total)}</strong> ({cmp.dTotal >= 0 ? "+" : ""}{vnd(cmp.dTotal)}) · Trước thuế: {cmp.dSub >= 0 ? "+" : ""}{vnd(cmp.dSub)}. Mở từng báo giá để xem chi tiết dòng.</p></Sec> : null}
      {canWrite && !closed && d.product_count > 0 ? <RunButton run={createQuoteAction.bind(null, d.id)} label="Tạo phiên bản báo giá mới" variant="default" testId="quote-new" /> : null}
    </div>
  );
}

async function ContractsTab({ d, canWrite, acceptedQuote }: { d: OppDetail; canWrite: boolean; acceptedQuote?: string }) {
  const supabase = await createSupabaseServerClient();
  const { data: cts } = await supabase.from("contracts").select("id, code, status, current_value, effective_date, expiry_date, duration_months, customer_signed_by, customer_signed_date, company_signed_date, company_signed_by_id, file_url, note").eq("opportunity_id", d.id).is("deleted_at", null).order("created_at", { ascending: false });
  const rows = (cts ?? []) as { id: string; code: string; status: string; current_value: number; effective_date: string | null; expiry_date: string | null; duration_months: number | null; customer_signed_by: string | null; customer_signed_date: string | null; company_signed_date: string | null; company_signed_by_id: string | null; file_url: string | null }[];
  const ids = rows.map((r) => r.id);
  const { data: ords } = ids.length ? await supabase.from("orders").select("id, code, status, total, contract_id").in("contract_id", ids).is("deleted_at", null) : { data: [] };
  const { data: pj } = await supabase.from("projects").select("id, code, name, stage").eq("opportunity_id", d.id).is("deleted_at", null);
  const projIds = (pj ?? []).map((p) => p.id as string);
  const { data: ms } = projIds.length ? await supabase.from("project_milestones").select("name, amount, due_date, payment").in("project_id", projIds).order("sort_order") : { data: [] };
  const L = await loadLookups(["people"]);
  const pv = d.can.project && rows.some((r) => r.status === "active") ? ((await supabase.rpc("opportunity_project_preview", { p_opp: d.id })).data as { can_create: boolean; blockers: string[]; existing_project: string | null; suggested: { name: string; start: string | null; end: string | null; budget: number; manager_id: string | null; tasks: string[]; scope: string | null; template: string } } | null) : null;
  return (
    <div className="flex flex-col gap-4">
      {rows.length === 0 ? <EmptyState title="Chưa có hợp đồng" description={acceptedQuote ? "Có báo giá được khách chấp nhận — tạo hợp đồng (không tự ký hay kích hoạt)." : "Hợp đồng được lập từ báo giá khách đã chấp nhận."} /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="contract-table"><thead><tr><th className={th}>Mã</th><th className={th}>Trạng thái</th><th className={cn(th, "text-right")}>Giá trị</th><th className={th}>Hiệu lực</th><th className={th}>Thời hạn</th><th className={th}>Người ký (KH)</th><th className={th}>Ký (công ty)</th><th className={th}>File</th></tr></thead>
          <tbody className="divide-y">{rows.map((c) => (
            <tr key={c.id}><td className={td}><Link href={`/hop-dong/${c.id}`} className="font-medium text-primary hover:underline">{c.code}</Link></td><td className={td}>{badge(CONTRACT_STATUS, c.status)}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(c.current_value)}</td>
              <td className={td}>{c.effective_date ? formatDate(c.effective_date) : "—"}</td><td className={td}>{c.duration_months ? `${c.duration_months} tháng` : c.expiry_date ? `đến ${formatDate(c.expiry_date)}` : "—"}</td><td className={td}>{c.customer_signed_by ?? "—"}{c.customer_signed_date ? ` · ${formatDate(c.customer_signed_date)}` : ""}</td>
              <td className={td}>{c.company_signed_date ? `${L.people?.find(([v]) => v === c.company_signed_by_id)?.[1] ?? "—"} · ${formatDate(c.company_signed_date)}` : "Chưa ký"}</td><td className={td}><span className="inline-flex gap-2"><a href={`/hop-dong/${c.id}/pdf`} target="_blank" rel="noreferrer" className="text-primary hover:underline">PDF</a>{c.file_url ? <a href={c.file_url} target="_blank" rel="noreferrer" className="text-primary hover:underline">Bản ký</a> : null}</span></td></tr>))}</tbody></table></div>)}
      {canWrite && acceptedQuote && rows.length === 0 ? <RunButton run={createContractAction.bind(null, acceptedQuote)} label="Tạo hợp đồng từ báo giá đã chấp nhận" confirm="Tạo hợp đồng nháp từ báo giá này? Hợp đồng chỉ có hiệu lực khi người có quyền kích hoạt." variant="default" testId="contract-new" /> : null}
      <Sec title="Đơn hàng">{(ords ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Chưa có đơn hàng (tạo từ hợp đồng đang hiệu lực).</p> : <ul className="divide-y text-sm">{(ords ?? []).map((o) => <li key={o.id as string} className="flex gap-3 py-1.5"><Link href={`/don-hang/${o.id}`} className="font-medium text-primary hover:underline">{o.code as string}</Link><span>{vnd(o.total as number)}</span><span className="text-muted-foreground">{String(o.status)}</span></li>)}</ul>}</Sec>
      <Sec title="Lịch thanh toán" hint="Lấy từ mốc thanh toán của dự án gắn cơ hội." testId="payment-schedule">{(ms ?? []).length === 0 ? <p className="text-sm text-muted-foreground">Chưa có dự án / mốc thanh toán.</p> : <ul className="divide-y text-sm">{(ms ?? []).map((m, i) => <li key={i} className="flex flex-wrap gap-3 py-1.5"><span className="flex-1">{m.name as string}</span><span className="tabular-nums">{vnd(m.amount as number)}</span><span className="text-muted-foreground">{m.due_date ? formatDate(m.due_date as string) : "—"}</span><span>{m.payment === "paid" ? "Đã thu" : m.payment === "invoiced" ? "Đã xuất HĐ" : "Chưa thu"}</span></li>)}</ul>}</Sec>
      <Sec title="Dự án" testId="projects">
        {(pj ?? []).length ? <ul className="divide-y text-sm">{(pj ?? []).map((p) => <li key={p.id as string} className="flex items-center gap-3 py-1.5"><Link href={`/du-an/${p.id}`} className="font-medium text-primary hover:underline">{p.code as string} · {p.name as string}</Link>{badge(PROJECT_STAGE, p.stage as string)}</li>)}</ul> : <p className="text-sm text-muted-foreground">Chưa có dự án. Thắng cơ hội không đồng nghĩa đã được cấp ngân sách dự án — dự án chỉ tạo khi hợp đồng đang hiệu lực.</p>}
        {pv && pv.can_create ? <div className="mt-3"><Disclosure summary="Tạo dự án từ hợp đồng (xem trước và xác nhận)"><div className="p-4"><ConvertForm opp={d.id} suggested={pv.suggested} managers={L.people ?? []} /></div></Disclosure></div> : pv && pv.blockers.length ? <p className="mt-2 text-xs text-muted-foreground">{pv.blockers.join(" · ")}</p> : null}
      </Sec>
    </div>
  );
}

async function DealRoom({ d, canWrite, ctx }: { d: OppDetail; canWrite: boolean; ctx: MyContext }) {
  const supabase = await createSupabaseServerClient();
  const L = await loadLookups(["people"]);
  const { data: mem } = await supabase.from("opportunity_members").select("id, user_id, role, responsibility, created_at").eq("opportunity_id", d.id).order("created_at");
  const people = L.people ?? [];
  const who = (id: string) => people.find(([v]) => v === id)?.[1] ?? "—";
  const isManager = ctx.roles.includes("manager") || ctx.roles.includes("system_admin");
  return (
    <div className="flex flex-col gap-4">
      <Sec title={`Thành viên Deal Room (${(mem ?? []).length})`} hint="Thành viên thấy được cơ hội này (kể cả khi không thuộc phạm vi khách hàng) và nhận thông báo." testId="members">
        <ul className="flex flex-wrap gap-2 text-sm">{d.owner_name ? <li className="flex items-center gap-2 rounded-lg border bg-muted/30 px-3 py-1.5"><Avatar name={d.owner_name} className="size-6 text-[10px]" /><span>{d.owner_name}<span className="block text-xs text-muted-foreground">Người phụ trách</span></span></li> : null}
          {(mem ?? []).map((m) => (
            <li key={m.id as string} className="flex items-center gap-2 rounded-lg border bg-card px-3 py-1.5" data-testid="member-item"><Avatar name={who(m.user_id as string)} className="size-6 text-[10px]" /><span>{who(m.user_id as string)}<span className="block text-xs text-muted-foreground">{MEMBER_ROLES[m.role as string]}{m.responsibility ? ` · ${m.responsibility as string}` : ""}</span></span>
              {canWrite ? <RpcButton rpc="remove_opportunity_member" args={{ p_id: m.id as string }} label="Gỡ" variant="ghost" confirm="Gỡ thành viên khỏi Deal Room?" revalidate={["/co-hoi"]} /> : null}</li>))}</ul>
        {canWrite ? <div className="mt-3"><Disclosure summary="Thêm thành viên"><div className="p-4"><MemberForm opp={d.id} people={people} /></div></Disclosure></div> : null}
      </Sec>
      <p className="text-xs text-muted-foreground">Thảo luận nội bộ, ghi chú, mention, quyết định nội bộ và công việc dùng chung hệ thống ghi chú / Công việc của HanaPower (không có kênh chat riêng).</p>
      {!d.deleted_at ? <div id="ghi-chu"><NotesPanel type="opportunity" id={d.id} canWrite={canWrite} userId={ctx.user_id} people={people} isManager={isManager} /></div> : null}
    </div>
  );
}

type TaskRow = { id: string; title: string; task_type: string; status: string; priority: string; scheduled_at: string | null; content: string | null };
async function TasksTab({ d, canWrite }: { d: OppDetail; canWrite: boolean }) {
  const supabase = await createSupabaseServerClient();
  const L = await loadLookups(["people"]);
  const { data } = await supabase.from("tasks").select("id, title, task_type, status, priority, scheduled_at, content").eq("related_type", "opportunity").eq("related_id", d.id).is("deleted_at", null).order("scheduled_at", { ascending: true, nullsFirst: false });
  const rows = (data ?? []) as TaskRow[];
  const ids = rows.map((r) => r.id);
  const { data: as } = ids.length ? await supabase.from("task_assignees").select("task_id, user_id").in("task_id", ids) : { data: [] };
  const who = new Map<string, string[]>();
  for (const a of (as ?? []) as { task_id: string; user_id: string }[]) who.set(a.task_id, [...(who.get(a.task_id) ?? []), L.people?.find(([v]) => v === a.user_id)?.[1] ?? "—"]);
  const now = new Date().toISOString();
  const group = (title: string, list: TaskRow[], testId: string) => (
    <Sec title={`${title} (${list.length})`} testId={testId}>{list.length === 0 ? <p className="text-sm text-muted-foreground">Không có.</p> : (
      <ul className="divide-y">{list.map((t) => (
        <li key={t.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2 text-sm"><div className="min-w-0 flex-1"><p className="font-medium"><Link href="/cong-viec" className="hover:underline">{t.title}</Link></p><p className="text-xs text-muted-foreground">{TASK_TYPE[t.task_type]} · {who.get(t.id)?.join(", ") || "Chưa giao"}{t.scheduled_at ? ` · ${formatDateTime(t.scheduled_at)}` : ""}</p>{t.content ? <p className="mt-0.5 text-xs">{t.content}</p> : null}</div>
          <span className="flex items-center gap-1.5">{badge(TASK_PRIORITY, t.priority)}{badge(TASK_STATUS, t.status)}{t.scheduled_at && t.scheduled_at < now && !["completed", "cancelled"].includes(t.status) ? <span className={cn(chip, "bg-red-50 text-red-700")}>Quá hạn</span> : null}</span></li>))}</ul>)}</Sec>
  );
  return (
    <div className="flex flex-col gap-4">
      {group("Cần thực hiện", rows.filter((r) => r.status === "not_started" || r.status === "deferred"), "tasks-todo")}{group("Đang xử lý", rows.filter((r) => r.status === "in_progress"), "tasks-doing")}{group("Đã hoàn thành", rows.filter((r) => r.status === "completed"), "tasks-done")}
      {canWrite ? <Sec title="Tạo công việc / lịch hẹn" hint="Gọi điện, gặp khách, khảo sát, trình bày giải pháp, gửi báo giá, thương lượng, ký hợp đồng… đồng bộ với module Công việc và nhắc việc theo giờ hẹn."><OppTaskForm opp={d.id} people={L.people ?? []} /></Sec> : null}
      <p className="text-xs text-muted-foreground">Công việc phụ thuộc lẫn nhau chưa được hỗ trợ (module Công việc hiện tại không có quan hệ phụ thuộc).</p>
    </div>
  );
}

async function PlaybookTab({ d }: { d: OppDetail }) {
  const supabase = await createSupabaseServerClient();
  const [{ data: st }, { data: ck }, { data: comm }] = await Promise.all([
    supabase.from("pipeline_stages").select("name, required_fields, playbook, checklist, expected_days").eq("id", d.stage_id).maybeSingle(),
    supabase.from("opportunity_checklist_items").select("label, required, done").eq("opportunity_id", d.id).eq("stage_id", d.stage_id),
    supabase.from("opportunity_contacts").select("role, verified").eq("opportunity_id", d.id),
  ]);
  const pb = ((st?.playbook as J) ?? {}) as { goal?: string; questions?: string[]; documents?: string[]; owner_role?: string; completion?: string; exit_criteria?: string; note_template?: string; email_template?: string; objections?: string[]; next_action?: string };
  const roles = (comm ?? []) as { role: string; verified: boolean }[];
  const ok = (v: boolean | string | null) => (v ? <span className="text-emerald-700">✓ Đã có</span> : <span className="text-amber-700">Chưa có</span>);
  const bant: [string, string, boolean][] = [["Budget — Ngân sách", "Ngân sách đã xác minh", d.budget_verified], ["Authority — Quyền quyết định", "Có người ra quyết định đã xác minh", d.dm_verified], ["Need — Nhu cầu", "Nhu cầu đã xác minh", d.need_verified], ["Timeline — Thời gian", "Có ngày dự kiến chốt", Boolean(d.expected_close_date)]];
  const medd: [string, string, boolean | null][] = [["Economic Buyer", "Có người phê duyệt ngân sách đã xác minh", roles.some((r) => r.role === "economic_buyer" && r.verified)], ["Champion", "Có Champion nội bộ", roles.some((r) => r.role === "champion")],
    ["Competition", "Đã ghi nhận đối thủ", d.competitor_count > 0], ["Metrics / Decision Criteria / Decision Process / Identify Pain / Paper Process", "Chưa có trường dữ liệu riêng — ghi vào Nhu cầu / Vấn đề / Ghi chú", null]];
  return (
    <div className="flex flex-col gap-4" data-testid="playbook">
      <Sec title={`Giai đoạn hiện tại: ${st?.name ?? d.stage_name}`} hint="Nội dung do quản trị cấu hình cho từng giai đoạn (Cơ hội → Cấu hình quy trình).">
        {pb.goal || pb.completion || pb.exit_criteria || (pb.questions ?? []).length ? (
          <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2"><Kv k="Mục tiêu">{pb.goal}</Kv><Kv k="Người chịu trách nhiệm">{pb.owner_role}</Kv><Kv k="Điều kiện hoàn thành">{pb.completion}</Kv><Kv k="Tiêu chí chuyển giai đoạn">{pb.exit_criteria}</Kv><Kv k="Bước hành động tiếp theo">{pb.next_action}</Kv><Kv k="Thời gian xử lý dự kiến">{st?.expected_days ? `${st.expected_days} ngày` : null}</Kv></dl>
        ) : <p className="text-sm text-muted-foreground">Giai đoạn này chưa có nội dung Playbook. Quản trị có thể bổ sung ở Cấu hình quy trình.</p>}
        {(pb.questions ?? []).length ? <div className="mt-3"><p className="text-sm font-medium">Câu hỏi cần xác minh</p><ul className="mt-1 list-disc pl-5 text-sm">{pb.questions!.map((q) => <li key={q}>{q}</li>)}</ul></div> : null}
        {(pb.documents ?? []).length ? <div className="mt-3"><p className="text-sm font-medium">Tài liệu cần chuẩn bị</p><ul className="mt-1 list-disc pl-5 text-sm">{pb.documents!.map((q) => <li key={q}>{q}</li>)}</ul></div> : null}
        {(pb.objections ?? []).length ? <div className="mt-3"><p className="text-sm font-medium">Hướng dẫn xử lý phản đối</p><ul className="mt-1 list-disc pl-5 text-sm">{pb.objections!.map((q) => <li key={q}>{q}</li>)}</ul></div> : null}
        {pb.note_template ? <div className="mt-3"><p className="text-sm font-medium">Mẫu ghi chú</p><pre className="mt-1 whitespace-pre-wrap rounded-lg bg-muted/40 p-2 text-xs">{pb.note_template}</pre></div> : null}
        {pb.email_template ? <div className="mt-3"><p className="text-sm font-medium">Mẫu email</p><pre className="mt-1 whitespace-pre-wrap rounded-lg bg-muted/40 p-2 text-xs">{pb.email_template}</pre></div> : null}
      </Sec>
      <Sec title="Điều kiện chuyển vào giai đoạn này">{(st?.required_fields as string[] | undefined)?.length ? <ul className="list-disc pl-5 text-sm">{(st!.required_fields as string[]).map((f) => <li key={f}>{REQUIRED_FIELDS[f] ?? f}</li>)}</ul> : <p className="text-sm text-muted-foreground">Không có trường bắt buộc.</p>}
        <p className="mt-2 text-sm">Checklist: {(ck ?? []).filter((c) => c.done).length}/{(ck ?? []).length} mục xong ({(ck ?? []).filter((c) => c.required && !c.done).length} mục bắt buộc còn lại).</p></Sec>
      <Sec title="Đánh giá cơ hội — BANT (tính từ dữ liệu thật)" hint="Không bắt buộc một phương pháp cho mọi loại hình; hiển thị tình trạng dựa trên trường đã có." testId="bant">
        <ul className="divide-y text-sm">{bant.map(([a, b, v]) => <li key={a} className="flex flex-wrap items-center gap-2 py-1.5"><span className="w-56 font-medium">{a}</span><span className="flex-1 text-muted-foreground">{b}</span>{ok(v)}</li>)}</ul></Sec>
      <Sec title="Đánh giá cơ hội — MEDDPICC (phần có dữ liệu)" testId="meddpicc">
        <ul className="divide-y text-sm">{medd.map(([a, b, v]) => <li key={a} className="flex flex-wrap items-center gap-2 py-1.5"><span className="w-56 font-medium">{a}</span><span className="flex-1 text-muted-foreground">{b}</span>{v === null ? <span className="text-xs text-muted-foreground">Chưa có dữ liệu</span> : ok(v)}</li>)}</ul></Sec>
    </div>
  );
}

type Comp = { id: string; name: string; account_id: string | null; product: string | null; verified_price: number | null; strengths: string | null; weaknesses: string | null; our_advantage: string | null; risk_level: string; customer_feedback: string | null; source: string; strategy: string | null; updated_at: string };
async function CompetitorsTab({ d, canWrite }: { d: OppDetail; canWrite: boolean }) {
  const supabase = await createSupabaseServerClient();
  const [{ data }, { data: accs }] = await Promise.all([supabase.from("opportunity_competitors").select("*").eq("opportunity_id", d.id).order("created_at"), supabase.from("accounts").select("id, name").eq("type", "competitor").is("deleted_at", null).order("name")]);
  const rows = (data ?? []) as Comp[];
  const accounts: Opt[] = (accs ?? []).map((a) => [a.id as string, a.name as string]);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">Chỉ ghi nhận thông tin có nguồn — mỗi đối thủ phải ghi nguồn thông tin. Không tạo dữ liệu đối thủ không có căn cứ.</p>
      {rows.length === 0 ? <EmptyState title="Chưa ghi nhận đối thủ nào" /> : (
        <ul className="flex flex-col gap-3" data-testid="competitor-list">{rows.map((c) => (
          <li key={c.id} className="rounded-xl border bg-card p-3 text-sm" data-testid="competitor-item">
            <p className="font-medium">{c.name} <span className={cn(chip, c.risk_level === "high" ? "bg-red-50 text-red-700" : c.risk_level === "medium" ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700")}>Rủi ro {RISK_LEVEL[c.risk_level]}</span></p>
            <dl className="mt-2 grid gap-x-4 gap-y-2 sm:grid-cols-2"><Kv k="Sản phẩm cạnh tranh">{c.product}</Kv><Kv k="Mức giá đã xác minh">{c.verified_price ? vnd(c.verified_price) : null}</Kv><Kv k="Điểm mạnh">{c.strengths}</Kv><Kv k="Điểm yếu">{c.weaknesses}</Kv><Kv k="Lợi thế của chúng ta">{c.our_advantage}</Kv><Kv k="Phản hồi khách hàng">{c.customer_feedback}</Kv><Kv k="Chiến lược xử lý">{c.strategy}</Kv><Kv k="Nguồn thông tin">{c.source} · cập nhật {formatDate(c.updated_at.slice(0, 10))}</Kv></dl>
            {canWrite ? <div className="mt-2 flex flex-wrap items-start gap-2"><Disclosure summary="Sửa"><div className="p-4"><CompetitorForm opp={d.id} accounts={accounts} c={c} /></div></Disclosure><RpcButton rpc="delete_opportunity_competitor" args={{ p_id: c.id }} label="Xóa" confirm="Xóa đối thủ này?" revalidate={["/co-hoi"]} /></div> : null}</li>))}</ul>)}
      {canWrite ? <Sec title="Thêm đối thủ"><CompetitorForm opp={d.id} accounts={accounts} /></Sec> : null}
    </div>
  );
}

async function FinanceTab({ d, canWrite }: { d: OppDetail; canWrite: boolean }) {
  if (!d.cost_ok) return <Alert tone="info" data-testid="finance-denied">Giá vốn, chi phí và lợi nhuận được bảo vệ bằng quyền riêng — bạn không có quyền xem. Giá trị cơ hội và doanh thu kỳ vọng xem ở các tab khác.</Alert>;
  const supabase = await createSupabaseServerClient();
  const [{ data: costs }, { data: pj }] = await Promise.all([
    supabase.from("opportunity_costs").select("id, category, basis, amount, note").eq("opportunity_id", d.id).order("created_at"),
    supabase.from("projects").select("id").eq("opportunity_id", d.id).is("deleted_at", null),
  ]);
  const pids = (pj ?? []).map((p) => p.id as string);
  const { data: exp } = pids.length ? await supabase.from("expenses").select("amount, approval").in("project_id", pids).is("deleted_at", null) : { data: [] };
  const actualProject = ((exp ?? []) as { amount: number; approval: string }[]).filter((e) => e.approval === "approved").reduce((s, e) => s + Number(e.amount), 0);
  const rows = (costs ?? []) as { id: string; category: string; basis: string; amount: number; note: string | null }[];
  const est = rows.filter((r) => r.basis === "estimate"), act = rows.filter((r) => r.basis === "actual");
  const lineCost = d.est_cost !== null ? d.est_cost - est.reduce((s, r) => s + Number(r.amount), 0) : 0;
  const byCat = Object.entries(COST_CATEGORY).map(([k, l]) => [l, est.filter((r) => r.category === k).reduce((s, r) => s + Number(r.amount), 0)] as [string, number]).filter(([, v]) => v > 0);
  type CRow = { id: string; status: string; expected_amount: number; eligible_amount: number; paid_amount: number; user_name: string; rule: string | null; opp: string };
  let myComm: CRow[] = [];
  if (d.can.commission) { const { data } = await supabase.rpc("commission_list", { p_status: null, p_limit: 200 }); myComm = (((data as { rows?: CRow[] } | null)?.rows) ?? []).filter((r) => r.opp === d.name); }
  return (
    <div className="flex flex-col gap-4" data-testid="finance-tab">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><Tile label="Giá trị cơ hội" value={vnd(d.value)} /><Tile label="Trước thuế" value={vnd(d.subtotal)} /><Tile label="Chiết khấu" value={vnd(d.discount_total)} /><Tile label="Thuế" value={vnd(d.tax_total)} />
        <Tile label="Chi phí dự toán" value={d.est_cost !== null ? vnd(d.est_cost) : "Chưa có"} testId="fin-cost" /><Tile label="Lợi nhuận gộp dự kiến" value={d.gross_profit !== null ? vnd(d.gross_profit) : "Chưa đủ dữ liệu"} tone={d.gross_profit !== null && d.gross_profit < 0 ? "red" : undefined} testId="fin-profit" />
        <Tile label="Biên lợi nhuận" value={d.margin_pct !== null ? `${d.margin_pct}%` : "Chưa đủ dữ liệu"} tone={d.margin_pct !== null && d.margin_pct < d.cfg.min_margin_pct ? "amber" : undefined} testId="fin-margin" /><Tile label="Doanh thu kỳ vọng" value={vnd(d.weighted)} /></div>
      <Sec title="Cấu trúc chi phí" hint="Dự toán = giá vốn các dòng sản phẩm + chi phí dự toán khai báo. Thực tế lấy từ chi phí khai báo thực tế và chi phí đã duyệt của dự án gắn cơ hội — không trộn với dự toán." testId="cost-breakdown">
        <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2"><Kv k="Giá vốn các dòng sản phẩm (dự toán)">{vnd(lineCost)}</Kv>{byCat.map(([l, v]) => <Kv key={l} k={`${l} (dự toán)`}>{vnd(v)}</Kv>)}<Kv k="Chi phí thực tế (khai báo)">{vnd(act.reduce((s, r) => s + Number(r.amount), 0))}</Kv><Kv k="Chi phí thực tế của dự án (đã duyệt)">{pids.length ? vnd(actualProject) : "Chưa có dự án"}</Kv></dl>
        {rows.length ? <div className={cn(TBL, "mt-3")}><table className="w-full text-sm"><thead><tr><th className={th}>Nhóm</th><th className={th}>Loại</th><th className={cn(th, "text-right")}>Số tiền</th><th className={th}>Ghi chú</th><th className={th}> </th></tr></thead>
          <tbody className="divide-y">{rows.map((r) => <tr key={r.id}><td className={td}>{COST_CATEGORY[r.category]}</td><td className={td}>{r.basis === "estimate" ? "Dự toán" : "Thực tế"}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(r.amount)}</td><td className={td}>{r.note ?? "—"}</td><td className={td}>{canWrite ? <RpcButton rpc="delete_opportunity_cost" args={{ p_id: r.id }} label="Xóa" confirm="Xóa khoản chi phí?" revalidate={["/co-hoi"]} /> : null}</td></tr>)}</tbody></table></div> : null}
        {canWrite ? <div className="mt-3"><CostForm opp={d.id} /></div> : null}
      </Sec>
      {d.can.commission ? (
        <Sec title="Hoa hồng" hint="Dự kiến ≠ đủ điều kiện ≠ đã chi. Hệ thống không tự tạo nghĩa vụ lương hay bút toán kế toán." testId="commission">
          {myComm.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có bản ghi hoa hồng cho cơ hội này.</p> : <div className={TBL}><table className="w-full text-sm"><thead><tr><th className={th}>Nhân viên</th><th className={th}>Quy tắc</th><th className={cn(th, "text-right")}>Dự kiến</th><th className={cn(th, "text-right")}>Đủ điều kiện</th><th className={cn(th, "text-right")}>Đã chi</th><th className={th}>Trạng thái</th><th className={th}> </th></tr></thead>
            <tbody className="divide-y">{myComm.map((r) => <tr key={r.id}><td className={td}>{r.user_name}</td><td className={td}>{r.rule ?? "—"}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(r.expected_amount)}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(r.eligible_amount)}</td><td className={cn(td, "text-right tabular-nums")}>{vnd(r.paid_amount)}</td>
              <td className={td}><span className={cn(chip, COMMISSION_STATUS[r.status]?.tone)}>{COMMISSION_STATUS[r.status]?.label}</span></td>
              <td className={td}>{d.can.approve ? <span className="inline-flex gap-1">{r.status === "eligible" ? <RpcButton rpc="set_commission_status" args={{ p_id: r.id, p_status: "approved" }} label="Duyệt" revalidate={["/co-hoi"]} /> : null}{r.status === "approved" ? <RpcButton rpc="set_commission_status" args={{ p_id: r.id, p_status: "paid" }} label="Ghi nhận đã chi" confirm="Ghi nhận đã chi hoa hồng? (không tạo bút toán kế toán)" revalidate={["/co-hoi"]} /> : null}</span> : null}</td></tr>)}</tbody></table></div>}
          {d.stage_kind === "won" && d.can.approve ? <div className="mt-3"><RunButton run={generateCommissionsAction.bind(null, d.id)} label="Tính hoa hồng theo quy tắc đang bật" /></div> : null}
        </Sec>) : null}
    </div>
  );
}

type Ap = { id: string; kind: string; status: string; level: number; levels_required: number; reason: string | null; comment: string | null; requested_by: string | null; requested_at: string; decided_by: string | null; decided_at: string | null; fingerprint: string | null };
async function ApprovalsTab({ d, canWrite, ctx }: { d: OppDetail; canWrite: boolean; ctx: MyContext }) {
  const supabase = await createSupabaseServerClient();
  const L = await loadLookups(["people"]);
  const { data } = await supabase.from("opportunity_approvals").select("id, kind, status, level, levels_required, reason, comment, requested_by, requested_at, decided_by, decided_at, fingerprint").eq("opportunity_id", d.id).order("requested_at", { ascending: false });
  const rows = (data ?? []) as Ap[];
  const who = (id: string | null) => (id ? L.people?.find(([v]) => v === id)?.[1] ?? "—" : "—");
  return (
    <div className="flex flex-col gap-4">
      {d.needs.length ? <Alert tone="warning" data-testid="needs-approval"><AlertTriangle className="mr-1.5 inline size-4" aria-hidden />Đang cần phê duyệt: {d.needs.map((n) => APPROVAL_KIND[n] ?? n).join(", ")}. Báo giá chưa gửi / hợp đồng chưa tạo được cho đến khi được duyệt.</Alert> : <Alert tone="success">Không có phê duyệt nào đang cần.</Alert>}
      {rows.length === 0 ? <EmptyState title="Chưa có yêu cầu phê duyệt" /> : (
        <ul className="flex flex-col gap-3" data-testid="approval-list">{rows.map((a) => {
          const stale = a.status === "approved" && a.fingerprint !== d.fingerprint;
          return (
            <li key={a.id} className="rounded-xl border bg-card p-3 text-sm" data-testid="approval-item" data-status={a.status}>
              <p className="flex flex-wrap items-center gap-2 font-medium">{APPROVAL_KIND[a.kind]}<span className={cn(chip, APPROVAL_STATUS[a.status]?.tone)}>{APPROVAL_STATUS[a.status]?.label}</span>{a.levels_required > 1 ? <span className="text-xs font-normal text-muted-foreground">Cấp {a.level}/{a.levels_required}</span> : null}
                {stale ? <span className={cn(chip, "bg-amber-50 text-amber-700")}>Hết hiệu lực — điều kiện đã thay đổi</span> : null}</p>
              <p className="mt-1 text-xs text-muted-foreground">Yêu cầu bởi {who(a.requested_by)} · {formatDateTime(a.requested_at)}{a.reason ? ` · ${a.reason}` : ""}</p>
              {a.decided_at ? <p className="text-xs text-muted-foreground">Quyết định bởi {who(a.decided_by)} · {formatDateTime(a.decided_at)}{a.comment ? ` · ${a.comment}` : ""}</p> : null}
              {a.status === "pending" ? <div className="mt-2 flex flex-wrap gap-2">
                {d.can.approve ? <><RpcButton rpc="decide_opportunity_approval" args={{ p_id: a.id, p_decision: "approve" }} label="Phê duyệt" prompt={{ text: "Ý kiến phê duyệt (không bắt buộc):", arg: "p_comment" }} revalidate={["/co-hoi"]} />
                  <RpcButton rpc="decide_opportunity_approval" args={{ p_id: a.id, p_decision: "reject" }} label="Từ chối" variant="destructive" prompt={{ text: "Lý do từ chối:", arg: "p_comment", required: true }} revalidate={["/co-hoi"]} /></> : null}
                {(a.requested_by === ctx.user_id || d.can.approve) ? <RpcButton rpc="cancel_opportunity_approval" args={{ p_id: a.id }} label="Hủy yêu cầu" variant="ghost" revalidate={["/co-hoi"]} /> : null}</div> : null}
            </li>); })}</ul>)}
      {canWrite && !d.deleted_at ? <Sec title="Gửi yêu cầu phê duyệt" hint="Chiết khấu vượt ngưỡng, giá dưới mức tối thiểu và biên lợi nhuận thấp là bắt buộc; các loại khác dùng khi cần xin ý kiến. Đổi điều kiện thương mại sau khi duyệt sẽ phải duyệt lại."><ApprovalForm opp={d.id} needs={d.needs} /></Sec> : null}
    </div>
  );
}

type FRow = { id: string; kind: string; name: string; mime: string; size_bytes: number; version: number; uploaded_by: string | null; created_at: string };
async function FilesTab({ d, canWrite, ctx }: { d: OppDetail; canWrite: boolean; ctx: MyContext }) {
  if (!can(ctx, "crm.files")) return <Alert tone="info" data-testid="files-denied">Bạn không có quyền xem hoặc tải tài liệu của cơ hội.</Alert>;
  const supabase = await createSupabaseServerClient();
  const L = await loadLookups(["people"]);
  const { data } = await supabase.from("crm_files").select("id, kind, name, mime, size_bytes, version, uploaded_by, created_at").eq("entity_type", "opportunity").eq("entity_id", d.id).is("deleted_at", null).order("created_at", { ascending: false });
  const rows = (data ?? []) as FRow[];
  const who = (id: string | null) => (id ? L.people?.find(([v]) => v === id)?.[1] ?? "—" : "—");
  const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  return (
    <div className="flex flex-col gap-4">
      {canWrite ? <Sec title="Tải tài liệu lên" hint="PDF, ảnh, Word, Excel, PowerPoint, ZIP — tối đa 10 MB/tệp. Tệp lưu trong hệ thống, không có đường dẫn công khai; mọi lượt tải kiểm tra quyền và ghi nhật ký. Video dung lượng lớn: dùng kho video của hệ thống (chưa tích hợp vào cơ hội)."><FileUploader entity={d.id} type="opportunity" kind="brief" labels={OPP_FILE_KIND} endpoint="/co-hoi/tep/tai-len" /></Sec> : null}
      {rows.length === 0 ? <EmptyState title="Chưa có tài liệu" /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="file-table"><thead><tr><th className={th}>Tên tệp</th><th className={th}>Phân loại</th><th className={th}>Phiên bản</th><th className={cn(th, "text-right")}>Dung lượng</th><th className={th}>Người tải</th><th className={th}>Ngày</th><th className={th}> </th></tr></thead>
          <tbody className="divide-y">{rows.map((f) => (
            <tr key={f.id} data-testid="file-row"><td className={cn(td, "max-w-64 truncate font-medium")}>{f.name}</td><td className={td}>{OPP_FILE_KIND[f.kind] ?? f.kind}</td><td className={td}>v{f.version}</td><td className={cn(td, "text-right tabular-nums")}>{size(f.size_bytes)}</td><td className={td}>{who(f.uploaded_by)}</td><td className={td}>{formatDate(f.created_at.slice(0, 10))}</td>
              <td className={td}><span className="inline-flex items-center gap-2">{/^(application\/pdf|image\/)/.test(f.mime) ? <a href={fileHref(f.id)!} target="_blank" rel="noreferrer" className="text-primary hover:underline" data-testid="file-preview">Xem</a> : null}<a href={fileHref(f.id, false)!} className="text-primary hover:underline" data-testid="file-download">Tải xuống</a>
                {canWrite ? <RpcButton rpc="delete_crm_file" args={{ p_id: f.id }} label="Xóa" confirm="Xóa tệp này?" revalidate={["/co-hoi"]} /> : null}</span></td></tr>))}</tbody></table></div>)}
    </div>
  );
}

type TItem = { kind: string; at: string; by: string | null; title: string; detail: string | null; href: string | null };
async function ActivityTab({ d, canWrite, sp }: { d: OppDetail; canWrite: boolean; sp: Record<string, string | undefined> }) {
  const supabase = await createSupabaseServerClient();
  const kind = sp.loai && /^[a-z:_]{1,30}$/.test(sp.loai) ? sp.loai : null; const text = (sp.tim ?? "").slice(0, 60);
  const { data } = await supabase.rpc("opportunity_timeline", { p_id: d.id, p_kind: kind, p_q: text || null, p_by: sp.nguoi && /^[0-9a-f-]{36}$/i.test(sp.nguoi) ? sp.nguoi : null, p_limit: 150 });
  const L = await loadLookups(["people"]);
  const items = (data ?? []) as TItem[];
  const kinds: [string, string][] = [["", "Tất cả"], ["activity", "Gọi điện / email / họp"], ["note", "Ghi chú"], ["task", "Công việc"], ["stage", "Chuyển giai đoạn"], ["change", "Giá trị / xác suất / ngày chốt"], ["product", "Sản phẩm"], ["quote", "Báo giá"], ["approval", "Phê duyệt"], ["contract", "Hợp đồng"], ["file", "Tài liệu"], ["member", "Deal Room"]];
  const dot = (k: string) => (k.startsWith("activity") ? "bg-emerald-500" : k === "stage" ? "bg-violet-500" : k === "quote" || k === "contract" ? "bg-sky-500" : k === "approval" ? "bg-amber-500" : "bg-slate-400");
  return (
    <div className="flex flex-col gap-4">
      {canWrite ? <Sec title="Ghi nhận cuộc gọi / email / cuộc họp" hint="Tương tác gần nhất được dùng cho điểm sức khỏe và nhắc cơ hội lâu không hoạt động."><OppActivityForm opp={d.id} /></Sec> : null}
      <form method="get" className="flex flex-wrap items-center gap-2" data-testid="timeline-filter"><input type="hidden" name="tab" value="hoat-dong" />
        <select name="loai" defaultValue={kind ?? ""} aria-label="Loại hoạt động" className="select-chevron h-9 rounded-lg border border-input bg-card px-2.5 pr-7 text-sm">{kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select name="nguoi" defaultValue={sp.nguoi ?? ""} aria-label="Người thực hiện" className="select-chevron h-9 rounded-lg border border-input bg-card px-2.5 pr-7 text-sm"><option value="">Mọi người</option>{(L.people ?? []).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <input name="tim" defaultValue={text} placeholder="Tìm trong nội dung…" aria-label="Tìm trong lịch sử" className="h-9 min-w-48 flex-1 rounded-lg border border-input bg-card px-2.5 text-sm" /><button type="submit" className="inline-flex h-9 items-center rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted">Lọc</button></form>
      {items.length === 0 ? <EmptyState title="Chưa có hoạt động" /> : (
        <ol className="flex flex-col" data-testid="activity-timeline">{items.map((i, n) => (
          <li key={n} className="flex gap-3 pb-4" data-kind={i.kind}><span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", dot(i.kind))} aria-hidden /><div className="min-w-0 flex-1"><p className="text-sm font-medium">{i.href ? <Link href={i.href} className="text-primary hover:underline">{i.title}</Link> : i.title}</p>{i.detail ? <p className="text-sm text-muted-foreground">{i.detail}</p> : null}<p className="text-xs text-muted-foreground">{formatDateTime(i.at)}{i.by ? ` · ${i.by}` : ""}</p></div></li>))}</ol>)}
    </div>
  );
}

type HItem = { at: string; action: string; by: string | null; details: Record<string, unknown> };
async function AuditTab({ d }: { d: OppDetail }) {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("opportunity_history", { p_id: d.id, p_limit: 200 });
  const items = (data ?? []) as HItem[];
  const title = (a: string) => ({ "opportunity.create": "Tạo cơ hội", "opportunity.update": "Chỉnh sửa thông tin", "opportunity.owner_change": "Đổi người phụ trách", "opportunity.value_change": "Thay đổi giá trị", "opportunity.close_date_change": "Thay đổi ngày dự kiến chốt",
    "opportunity.stage": "Đổi giai đoạn", "opportunity.reopen": "Mở lại cơ hội", "opportunity.archive": "Lưu trữ cơ hội", "opportunity.restore": "Khôi phục cơ hội", "opportunity.approval_request": "Yêu cầu phê duyệt", "opportunity.approval_decision": "Quyết định phê duyệt",
    "opportunity.line_add": "Thêm sản phẩm", "opportunity.line_update": "Sửa dòng sản phẩm", "opportunity.line_delete": "Xóa dòng sản phẩm", "opportunity.member": "Thêm thành viên Deal Room", "opportunity.competitor": "Cập nhật đối thủ", "opportunity.cost": "Cập nhật chi phí",
    "opportunity.file_add": "Tải tệp lên", "opportunity.file_delete": "Xóa tệp", "opportunity.file_download": "Tải tệp xuống", "opportunity.export": "Xuất dữ liệu", "opportunity.project_created": "Tạo dự án từ cơ hội", "quote.create": "Tạo báo giá", "quote.status": "Đổi trạng thái báo giá",
    "opportunity.commission_generate": "Tính hoa hồng", "opportunity.commission_status": "Đổi trạng thái hoa hồng" } as Record<string, string>)[a] ?? a;
  const val = (v: unknown): string => (v === null || v === undefined || v === "" ? "—" : typeof v === "boolean" ? (v ? "Có" : "Không") : Array.isArray(v) ? v.join(", ") : String(v));
  if (!items.length) return <EmptyState title="Chưa có nhật ký" />;
  return (
    <ol className="flex flex-col gap-3" data-testid="audit-list">{items.map((i, n) => {
      const ch = (i.details?.changes ?? null) as Record<string, { from: unknown; to: unknown }> | null;
      return (
        <li key={n} className="rounded-xl border bg-card p-3 text-sm" data-testid="audit-item" data-action={i.action}><p className="font-medium">{title(i.action)}<span className="ml-2 text-xs font-normal text-muted-foreground">{formatDateTime(i.at)} · {i.by ?? "Hệ thống"}</span></p>
          {ch ? <ul className="mt-1.5 text-xs">{Object.entries(ch).map(([k, c]) => <li key={k}><span className="text-muted-foreground">{FIELD_LABEL[k] ?? k}:</span> {val(c.from)} → <strong>{val(c.to)}</strong></li>)}</ul> : null}
          {i.action === "opportunity.stage" ? <p className="mt-1 text-xs">{val(i.details.from)} → <strong>{val(i.details.to)}</strong>{i.details.note ? ` · ${val(i.details.note)}` : ""}</p> : null}
          {i.action === "opportunity.approval_decision" ? <p className="mt-1 text-xs">{APPROVAL_KIND[String(i.details.kind)] ?? val(i.details.kind)}: {i.details.decision === "approve" ? "duyệt" : "từ chối"}{i.details.comment ? ` · ${val(i.details.comment)}` : ""}</p> : null}
          {["opportunity.file_add", "opportunity.file_delete", "opportunity.file_download"].includes(i.action) ? <p className="mt-1 text-xs text-muted-foreground">{val(i.details.name)}</p> : null}
          {i.action === "opportunity.export" ? <p className="mt-1 text-xs text-muted-foreground">{val(i.details.count)} bản ghi</p> : null}</li>);
    })}</ol>
  );
}

async function EditTab({ d, ctx }: { d: OppDetail; ctx: MyContext }) {
  const supabase = await createSupabaseServerClient();
  const [L, { data: cts }, { data: pl }] = await Promise.all([loadLookups(["people", "lead_sources", "accounts", "price_books"]), supabase.from("contacts").select("id, first_name, last_name").eq("account_id", d.account_id).is("deleted_at", null).order("last_name"), supabase.from("sales_pipelines").select("id, name").eq("is_active", true)]);
  return <OppForm mode="edit" id={d.id} values={d.raw} version={d.version} accounts={L.accounts ?? []} contacts={((cts ?? []) as { id: string; first_name: string; last_name: string }[]).map((c): Opt => [c.id, `${c.last_name} ${c.first_name}`.trim()])}
    people={L.people ?? []} sources={L.lead_sources ?? []} priceBooks={L.price_books ?? []} pipelines={(pl ?? []).map((p): Opt => [p.id as string, p.name as string])} canAssign={can(ctx, "crm.assign")} />;
}
