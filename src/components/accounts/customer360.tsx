import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ExternalLink, FileText, Mail, Phone } from "lucide-react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { can } from "@/lib/auth";
import { loadLookups } from "@/lib/entities";
import { STAGE_OPP } from "@/lib/entities";
import { CONTRACT_STATUS, PROJECT_STAGE, QUOTE_STATUS, TASK_PRIORITY, TASK_STATUS, TASK_TYPE, badge } from "@/lib/status-maps";
import { formatDate, formatDateTime } from "@/lib/dates";
import type { MyContext } from "@/lib/types";
import { getAccountDetail } from "@/lib/accounts";
import { ACTIVITY_KIND, DETAIL_TABS, PRIORITY, SEGMENTS, STAGE, STAGES, TIER, TYPES, sizeLabel, vnd, type AccountDetail, type ScoreFactor } from "@/lib/account-ui";
import { Avatar } from "@/components/ui/page-header";
import { Alert, EmptyState } from "@/components/ui/alert";
import { RpcForm } from "@/components/rpc-form";
import { RpcButton } from "@/components/rpc-button";
import { Disclosure } from "@/components/disclosure";
import { NotesPanel } from "@/components/notes-panel";
import { AccountForm, ActivityForm, ContactForm, OpportunityForm, TaskForm } from "@/components/accounts/customer-forms";
import { cn } from "@/lib/utils";

const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap";
const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap";
const TBL = "overflow-x-auto rounded-xl border bg-card";

function Sec({ title, hint, children, testId }: { title: string; hint?: string; children: React.ReactNode; testId?: string }) {
  return (
    <section className="rounded-xl border bg-card p-4" data-testid={testId}>
      <h3 className="text-sm font-semibold">{title}</h3>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}
function Kv({ k, children }: { k: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5 break-words text-sm">{children || "—"}</dd></div>;
}
function Tile({ label, value, tone, testId }: { label: string; value: React.ReactNode; tone?: "red" | "amber"; testId?: string }) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-0.5 text-lg font-semibold tabular-nums", tone === "red" && "text-red-700", tone === "amber" && "text-amber-700")} data-testid={testId}>{value}</p>
    </div>
  );
}

const FIELD_LABEL: Record<string, string> = {
  name: "Tên", short_name: "Tên viết tắt", type: "Loại", segment: "Phân khúc", industry_id: "Ngành nghề", employee_count: "Số nhân viên", annual_revenue: "Doanh thu năm", tax_code: "Mã số thuế",
  phones: "Điện thoại", emails: "Email", websites: "Website", billing_address: "Địa chỉ hóa đơn", shipping_address: "Địa chỉ giao nhận", representative: "Người đại diện", source_id: "Nguồn",
  province: "Khu vực", credit_limit: "Hạn mức tín dụng", priority: "Ưu tiên", next_care_date: "Ngày chăm sóc tiếp", owner_id: "Nhân viên phụ trách", stage: "Giai đoạn", is_active: "Đang hoạt động",
  note: "Ghi chú", parent_account_id: "Công ty mẹ", deleted_at: "Lưu trữ lúc", code: "Mã", updated_by: "Người sửa",
};

export async function Customer360({ id, tab, tabHref, variant, ctx }: { id: string; tab: string; tabHref: (k: string) => string; variant: "panel" | "page"; ctx: MyContext }) {
  const d = await getAccountDetail(id);
  if (!d) { if (variant === "page") notFound(); return <div className="p-6"><EmptyState title="Không tìm thấy khách hàng" description="Khách hàng không tồn tại hoặc bạn không có quyền xem." /></div>; }
  const canWrite = can(ctx, "crm.manage") && !d.deleted_at;
  const canAssign = can(ctx, "crm.assign");
  const canArchive = can(ctx, "crm.archive");
  const canAudit = can(ctx, "crm.audit");
  const tabs = DETAIL_TABS.filter((t) => (t.needs === "finance" ? d.money_ok : t.needs === "audit" ? canAudit : true));
  if (canWrite) tabs.push({ key: "chinh-sua", label: "Chỉnh sửa" });
  const active = tabs.some((t) => t.key === tab) ? tab : "tong-quan";
  const H = variant === "page" ? "h1" : "h2";
  const tier = d.tier ? TIER[d.tier] : null;

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-5" data-testid="customer360" data-account-id={id}>
      <header className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <Avatar name={d.short_name || d.name} className="size-12 text-base" />
          <div className="min-w-0 flex-1">
            <H className="break-words text-xl font-semibold leading-tight tracking-tight" data-testid="panel-title">{d.name}</H>
            <p className="mt-0.5 text-sm text-muted-foreground"><span className="font-mono" data-testid="panel-code">{d.code}</span>{d.short_name ? ` · ${d.short_name}` : ""}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className={cn(chip, "bg-muted text-foreground")}>{TYPES[d.type] ?? d.type}</span>
              <span className={cn(chip, STAGE[d.stage]?.tone)} data-testid="panel-stage">{STAGE[d.stage]?.label}</span>
              <span className={cn(chip, PRIORITY[d.priority]?.tone)}>Ưu tiên: {PRIORITY[d.priority]?.label}</span>
              {d.scored && d.score !== null ? <span className={cn(chip, tier?.tone)} data-testid="panel-score">Điểm {d.score} · {tier?.label}</span> : <span className={cn(chip, "bg-muted text-muted-foreground")} data-testid="panel-score">Chưa đủ dữ liệu chấm điểm</span>}
              {d.deleted_at ? <span className={cn(chip, "bg-red-50 text-red-700")}>Đã lưu trữ</span> : null}
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">
              {d.owner_name ? <><Avatar name={d.owner_name} className="size-5 text-[9px]" />Phụ trách: <span className="font-medium text-foreground">{d.owner_name}</span></> : <span className={cn(chip, "bg-amber-50 text-amber-700")}>Chưa giao người phụ trách</span>}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2" data-testid="quick-actions">
          {canWrite ? <Link href={tabHref("chinh-sua")} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Chỉnh sửa</Link> : null}
          {d.phone ? <a href={`tel:${d.phone.replace(/[^\d+]/g, "")}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted"><Phone className="size-3.5" aria-hidden />Gọi {d.phone}</a> : null}
          {d.email ? <a href={`mailto:${d.email}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted"><Mail className="size-3.5" aria-hidden />Gửi email</a> : null}
          {canWrite ? <Link href={tabHref("tuong-tac")} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Ghi tương tác</Link> : null}
          {canWrite ? <Link href={tabHref("cong-viec")} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Tạo công việc / lịch hẹn</Link> : null}
          {canWrite ? <Link href={tabHref("co-hoi")} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Tạo cơ hội</Link> : null}
          {canWrite ? <Link href={`${tabHref("tong-quan")}#ghi-chu`} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Thêm ghi chú</Link> : null}
        </div>
      </header>

      <nav aria-label="Các mục của khách hàng" className="-mx-4 overflow-x-auto border-b px-4 sm:-mx-5 sm:px-5" data-testid="panel-tabs">
        <ul className="flex min-w-max gap-1">
          {tabs.map((t) => (
            <li key={t.key}>
              <Link href={tabHref(t.key)} replace scroll={false} aria-current={t.key === active ? "page" : undefined} data-testid={`tab-${t.key}`}
                className={cn("inline-block whitespace-nowrap border-b-2 px-3 py-2 text-sm", t.key === active ? "border-primary font-medium text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>{t.label}</Link>
            </li>
          ))}
        </ul>
      </nav>

      <div data-testid={`tab-content-${active}`}>
        {active === "tong-quan" ? <Overview d={d} ctx={ctx} canWrite={canWrite} canAssign={canAssign} canArchive={canArchive} /> : null}
        {active === "lien-he" ? <ContactsTab d={d} canWrite={canWrite} /> : null}
        {active === "co-hoi" ? <OppTab d={d} canWrite={canWrite} /> : null}
        {active === "bao-gia" ? <QuotesTab d={d} /> : null}
        {active === "hop-dong" ? <ContractsTab d={d} /> : null}
        {active === "du-an" ? <ProjectsTab d={d} /> : null}
        {active === "tai-chinh" ? <FinanceTab d={d} /> : null}
        {active === "cong-viec" ? <TasksTab d={d} canWrite={canWrite} /> : null}
        {active === "tuong-tac" ? <TimelineTab d={d} canWrite={canWrite} /> : null}
        {active === "nhat-ky" ? <AuditTab d={d} /> : null}
        {active === "chinh-sua" ? <EditTab d={d} canAssign={canAssign} /> : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------
async function Overview({ d, ctx, canWrite, canAssign, canArchive }: { d: AccountDetail; ctx: MyContext; canWrite: boolean; canAssign: boolean; canArchive: boolean }) {
  const supabase = await createSupabaseServerClient();
  const [L, { data: hist }] = await Promise.all([
    loadLookups(["people", "lead_sources", "accounts"]),
    supabase.from("account_stage_history").select("from_stage, to_stage, changed_at, note, changed_by").eq("account_id", d.id).order("changed_at", { ascending: false }).limit(8),
  ]);
  const raw = d.raw as Record<string, unknown>;
  const name = (k: "people" | "lead_sources" | "accounts", v: unknown) => (v ? (L[k]?.find(([x]) => x === v)?.[1] ?? "—") : "");
  const people = L.people ?? [];
  const isManager = ctx.roles.includes("manager") || ctx.roles.includes("system_admin");
  const idx = STAGES.findIndex((s) => s.key === d.stage);
  const fmt = (f: ScoreFactor) => {
    if (f.value === null || f.value === undefined) return "—";
    switch (f.key) {
      case "revenue": case "contract": return `${vnd(f.value, true)} / mục tiêu ${vnd(f.target, true)}`;
      case "frequency": return `${f.value}/${f.target} giao dịch`;
      case "payment": return `${f.value}/${f.target} mốc trả đúng hạn`;
      case "debt": return `Quá hạn ${vnd(f.value, true)} / tổng mốc ${vnd(f.target, true)}`;
      case "interaction": return `${f.value} ngày trước`;
      case "renewal": return `${f.value} hợp đồng đã ký`;
      default: return String(f.value);
    }
  };
  const evaluable = d.score_factors.filter((f) => f.evaluable);
  const wsum = evaluable.reduce((s, f) => s + f.weight, 0) || 1;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="overview-tiles">
        <Tile label="Hợp đồng" value={`${d.contract_count} · ${vnd(d.contract_value, true)}`} />
        <Tile label="Dự án đang chạy" value={`${d.project_active}/${d.project_total}`} tone={d.project_late ? "amber" : undefined} />
        <Tile label="Cơ hội đang mở" value={`${d.opp_open} · ${vnd(d.opp_open_value, true)}`} />
        {d.money_ok ? <Tile label="Doanh thu thực tế" value={vnd(d.revenue, true)} testId="tile-revenue" /> : null}
        {d.money_ok ? <Tile label="Công nợ" value={vnd(d.debt, true)} tone={d.debt_overdue ? "red" : undefined} testId="tile-debt" /> : null}
        <Tile label="Tương tác gần nhất" value={d.last_interaction ? formatDate(d.last_interaction.slice(0, 10)) : "Chưa có"} tone={d.uncared ? "amber" : undefined} />
      </div>
      {d.expiring30 ? <Alert tone="warning"><AlertTriangle className="mr-1.5 inline size-4" aria-hidden />Có hợp đồng sắp hết hạn ({formatDate(d.next_expiry)}). Hãy lên kế hoạch tái ký.</Alert> : null}
      {d.debt_overdue ? <Alert tone="error"><AlertTriangle className="mr-1.5 inline size-4" aria-hidden />Công nợ quá hạn {vnd(d.debt_overdue)}{d.max_overdue_days ? ` (lâu nhất ${d.max_overdue_days} ngày)` : ""}.</Alert> : null}
      {d.uncared ? <Alert tone="warning">Khách hàng chưa được chăm sóc quá {d.score_settings.stale_days} ngày.</Alert> : null}

      <Sec title="Vòng đời khách hàng" hint={d.type === "customer" ? undefined : "Vòng đời chỉ áp dụng cho khách hàng."} testId="lifecycle">
        <ol className="flex flex-wrap gap-1.5" aria-label="Các giai đoạn">
          {STAGES.map((s, i) => (
            <li key={s.key} aria-current={s.key === d.stage ? "step" : undefined} className={cn(chip, s.key === d.stage ? `${s.tone} ring-2 ring-offset-1` : i < idx && s.key !== "churned" ? "bg-muted text-foreground" : "bg-muted/50 text-muted-foreground")} style={s.key === d.stage ? { ["--tw-ring-color" as string]: s.color } : undefined}>{s.label}</li>
          ))}
        </ol>
        {d.stage_changed_at ? <p className="mt-2 text-xs text-muted-foreground">Ở giai đoạn này từ {formatDate(d.stage_changed_at.slice(0, 10))}.</p> : null}
        {canWrite && d.type === "customer" ? (
          <div className="mt-3">
            <RpcForm rpc="set_account_stage" fixed={{ p_id: d.id }} submitLabel="Đổi giai đoạn" okMessage="Đã đổi giai đoạn." revalidate={["/tai-khoan"]} columns={2} variant="outline"
              fields={[
                { name: "p_stage", label: "Giai đoạn mới", type: "select", required: true, defaultValue: d.stage, options: STAGES.map((s) => [s.key, s.label]) },
                { name: "p_note", label: "Ghi chú / lý do", hint: "Bắt buộc khi chuyển sang Ngừng hợp tác" },
              ]} />
          </div>
        ) : null}
        {hist?.length ? (
          <ul className="mt-3 divide-y border-t text-sm" data-testid="stage-history">
            {hist.map((h, i) => (
              <li key={i} className="flex flex-wrap items-center gap-x-2 py-1.5"><span className="text-xs text-muted-foreground">{formatDateTime(h.changed_at as string)}</span>
                <span>{h.from_stage ? `${STAGE[h.from_stage as string]?.label} → ` : "Tạo mới: "}<strong>{STAGE[h.to_stage as string]?.label}</strong></span>
                {h.note ? <span className="text-muted-foreground">· {h.note as string}</span> : null}</li>
            ))}
          </ul>
        ) : null}
      </Sec>

      <Sec title="Điểm khách hàng" hint="Tính từ dữ liệu thực tế theo trọng số do quản trị cấu hình. Thiếu dữ liệu thì không tự bịa điểm." testId="score-card">
        {d.scored && d.score !== null ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-baseline gap-3"><span className="text-3xl font-semibold tabular-nums" data-testid="score-value">{d.score}</span><span className="text-sm text-muted-foreground">/ 100</span>
              <span className={cn(chip, d.tier ? TIER[d.tier]?.tone : "")}>{d.tier ? TIER[d.tier]?.label : ""}</span></div>
            <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th className={th}>Yếu tố</th><th className={cn(th, "text-right")}>Điểm</th><th className={cn(th, "text-right")}>Trọng số</th><th className={th}>Dữ liệu</th></tr></thead>
              <tbody className="divide-y">{d.score_factors.map((f) => (
                <tr key={f.key} className={cn(!f.evaluable && "text-muted-foreground")}>
                  <td className="px-3 py-1.5">{f.label}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{f.evaluable && f.score !== null ? f.score : "—"}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{f.evaluable ? `${Math.round((f.weight / wsum) * 100)}%` : "—"}</td>
                  <td className="px-3 py-1.5 text-xs">{f.evaluable ? fmt(f) : "Chưa có dữ liệu (không tính vào điểm)"}</td>
                </tr>))}</tbody></table></div>
            <p className="text-xs text-muted-foreground">Tính lúc {formatDateTime(d.score_settings.computed_at)}. Ngưỡng: VIP ≥ {d.score_settings.thresholds.vip}, Chiến lược ≥ {d.score_settings.thresholds.strategic}, Tiềm năng cao ≥ {d.score_settings.thresholds.high_potential}, Bình thường ≥ {d.score_settings.thresholds.normal}, Cần chăm sóc ≥ {d.score_settings.thresholds.needs_care}.</p>
          </div>
        ) : <p className="text-sm text-muted-foreground" data-testid="score-insufficient">Chưa đủ dữ liệu giao dịch (hợp đồng, dự án, thanh toán) để chấm điểm. Điểm sẽ xuất hiện khi khách hàng có phát sinh thực tế.</p>}
      </Sec>

      <Sec title="Thông tin doanh nghiệp" testId="info">
        <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
          <Kv k="Tên doanh nghiệp">{d.name}</Kv><Kv k="Tên viết tắt">{d.short_name}</Kv>
          <Kv k="Mã số thuế">{d.tax_code}</Kv><Kv k="Người đại diện">{d.representative}</Kv>
          <Kv k="Ngành nghề">{d.industry_name}</Kv><Kv k="Phân khúc">{d.segment ? SEGMENTS[d.segment] : null}</Kv>
          <Kv k="Quy mô">{d.employee_count !== null ? `${sizeLabel(d.employee_count)} · ${d.employee_count} nhân viên` : null}</Kv><Kv k="Doanh thu năm (ước tính)">{raw.annual_revenue ? vnd(raw.annual_revenue as number) : null}</Kv>
          <Kv k="Nguồn khách hàng">{name("lead_sources", d.source_id)}</Kv><Kv k="Khu vực">{d.province}</Kv>
          <Kv k="Điện thoại">{(raw.phones as string[] | undefined)?.join(", ")}</Kv><Kv k="Email">{(raw.emails as string[] | undefined)?.join(", ")}</Kv>
          <Kv k="Website">{(raw.websites as string[] | undefined)?.join(", ")}</Kv><Kv k="Công ty mẹ">{name("accounts", d.parent_account_id)}</Kv>
          <div className="sm:col-span-2"><Kv k="Địa chỉ xuất hóa đơn">{d.address}</Kv></div>
          <div className="sm:col-span-2"><Kv k="Địa chỉ giao nhận">{raw.shipping_address as string}</Kv></div>
          <Kv k="Nhân viên phụ trách">{d.owner_name}</Kv><Kv k="Phòng ban phụ trách">{d.owner_depts?.join(", ")}</Kv>
          <Kv k="Ngày cần chăm sóc tiếp">{d.next_care_date ? formatDate(d.next_care_date) : null}</Kv><Kv k="Hạn mức tín dụng">{d.money_ok ? (d.credit_limit ? vnd(d.credit_limit) : null) : "Không có quyền xem"}</Kv>
          <Kv k="Ngày tạo">{formatDate(d.created_at.slice(0, 10))}</Kv><Kv k="Cập nhật lần cuối">{formatDate(d.updated_at.slice(0, 10))}</Kv>
          <div className="sm:col-span-2"><Kv k="Ghi chú">{d.note}</Kv></div>
        </dl>
      </Sec>

      {canAssign && !d.deleted_at ? (
        <Sec title="Giao người phụ trách">
          <RpcForm rpc="assign_accounts" fixed={{ p_ids: [d.id] }} submitLabel="Giao" okMessage="Đã giao người phụ trách." revalidate={["/tai-khoan"]} columns={1} variant="outline"
            fields={[{ name: "p_owner", label: "Nhân viên phụ trách mới", type: "select", as: "uuid", required: true, defaultValue: d.owner_id, options: people }]} />
        </Sec>
      ) : null}
      {canArchive ? (
        <div className="flex gap-2">
          {d.deleted_at
            ? <RpcButton rpc="restore_accounts" args={{ p_ids: [d.id] }} label="Khôi phục khách hàng" revalidate={["/tai-khoan"]} />
            : <RpcButton rpc="archive_accounts" args={{ p_ids: [d.id] }} label="Lưu trữ khách hàng" confirm="Lưu trữ khách hàng này? Có thể khôi phục sau." revalidate={["/tai-khoan"]} />}
        </div>
      ) : null}
      {!d.deleted_at ? <div id="ghi-chu"><NotesPanel type="account" id={d.id} canWrite={canWrite} userId={ctx.user_id} people={people} isManager={isManager} /></div> : null}
    </div>
  );
}

async function ContactsTab({ d, canWrite }: { d: AccountDetail; canWrite: boolean }) {
  const supabase = await createSupabaseServerClient();
  const [{ data: contacts }, { data: acts }] = await Promise.all([
    supabase.from("contacts").select("id, first_name, last_name, job_title, department, emails, phones, is_primary, is_decision_maker").eq("account_id", d.id).is("deleted_at", null).order("is_primary", { ascending: false }).order("last_name"),
    supabase.from("account_activities").select("contact_id, kind, summary, occurred_at").eq("account_id", d.id).not("contact_id", "is", null).order("occurred_at", { ascending: false }).limit(200),
  ]);
  const list = (contacts ?? []) as { id: string; first_name: string; last_name: string; job_title: string | null; department: string | null; emails: string[]; phones: string[]; is_primary: boolean; is_decision_maker: boolean }[];
  const byContact = new Map<string, { kind: string; summary: string; occurred_at: string }[]>();
  for (const a of (acts ?? []) as { contact_id: string; kind: string; summary: string; occurred_at: string }[]) byContact.set(a.contact_id, [...(byContact.get(a.contact_id) ?? []), a]);
  return (
    <div className="flex flex-col gap-4">
      {list.length === 0 ? <EmptyState title="Chưa có người liên hệ" description={canWrite ? "Thêm người liên hệ đầu tiên bên dưới — người đầu tiên tự thành người liên hệ chính." : undefined} /> : (
        <ul className="flex flex-col gap-3" data-testid="contact-list">
          {list.map((c) => {
            const full = `${c.first_name} ${c.last_name}`.trim();
            const mine = byContact.get(c.id) ?? [];
            return (
              <li key={c.id} className="rounded-xl border bg-card p-3" data-testid="contact-item">
                <div className="flex items-start gap-3"><Avatar name={full} className="size-9 text-xs" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium"><Link href={`/lien-he/${c.id}`} className="text-primary hover:underline" data-testid="contact-360-link">{full}</Link>{c.is_primary ? <span className={cn(chip, "ml-2 bg-emerald-50 text-emerald-700")}>Liên hệ chính</span> : null}{c.is_decision_maker ? <span className={cn(chip, "ml-1 bg-violet-50 text-violet-700")}>Ra quyết định</span> : null}</p>
                    <p className="text-sm text-muted-foreground">{[c.job_title, c.department].filter(Boolean).join(" · ") || "—"}</p>
                    <p className="mt-1 text-sm">{c.phones.length ? c.phones.join(", ") : "—"} · <span className="break-all">{c.emails.length ? c.emails.join(", ") : "—"}</span></p>
                  </div></div>
                {mine.length ? <ul className="mt-2 border-t pt-2 text-xs text-muted-foreground">{mine.slice(0, 3).map((a, i) => <li key={i}>{formatDate(a.occurred_at.slice(0, 10))} · {ACTIVITY_KIND[a.kind]}: {a.summary}</li>)}{mine.length > 3 ? <li>… và {mine.length - 3} tương tác khác</li> : null}</ul> : <p className="mt-2 border-t pt-2 text-xs text-muted-foreground">Chưa có tương tác ghi nhận với người này.</p>}
                {canWrite ? <div className="mt-2"><Disclosure summary="Chỉnh sửa"><ContactForm account={d.id} contact={c} /></Disclosure></div> : null}
              </li>
            );
          })}
        </ul>
      )}
      {canWrite ? <Sec title="Thêm người liên hệ"><ContactForm account={d.id} /></Sec> : null}
    </div>
  );
}

async function OppTab({ d, canWrite }: { d: AccountDetail; canWrite: boolean }) {
  const supabase = await createSupabaseServerClient();
  const L = await loadLookups(["people"]);
  const { data } = await supabase.from("opportunities").select("id, name, stage, win_probability, expected_revenue, expected_close_date, owner_id, lost_reason").eq("account_id", d.id).is("deleted_at", null).order("created_at", { ascending: false });
  const rows = (data ?? []) as { id: string; name: string; stage: string; win_probability: number; expected_revenue: number; expected_close_date: string | null; owner_id: string | null; lost_reason: string | null }[];
  const who = (id: string | null) => (id ? (L.people?.find(([v]) => v === id)?.[1] ?? "—") : "—");
  const open = rows.filter((r) => r.stage !== "won" && r.stage !== "lost");
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Tile label="Đang mở" value={open.length} /><Tile label="Giá trị đang mở" value={vnd(open.reduce((s, r) => s + Number(r.expected_revenue), 0), true)} />
        <Tile label="Doanh thu dự kiến có trọng số" value={vnd(open.reduce((s, r) => s + Number(r.expected_revenue) * Number(r.win_probability) / 100, 0), true)} />
      </div>
      {rows.length === 0 ? <EmptyState title="Chưa có cơ hội kinh doanh" /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="opp-table"><thead><tr><th className={th}>Cơ hội</th><th className={th}>Giai đoạn</th><th className={cn(th, "text-right")}>Giá trị</th><th className={cn(th, "text-right")}>Xác suất</th><th className={th}>Dự kiến chốt</th><th className={th}>Phụ trách</th><th className={th}>Lý do</th></tr></thead>
          <tbody className="divide-y">{rows.map((r) => (
            <tr key={r.id}><td className="px-3 py-2"><Link href={`/co-hoi/${r.id}`} className="font-medium text-primary hover:underline">{r.name}</Link></td>
              <td className="px-3 py-2">{STAGE_OPP[r.stage]?.[0] ?? r.stage}</td><td className="px-3 py-2 text-right tabular-nums">{vnd(r.expected_revenue, true)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{Number(r.win_probability)}%</td><td className="px-3 py-2">{r.expected_close_date ? formatDate(r.expected_close_date) : "—"}</td>
              <td className="px-3 py-2">{who(r.owner_id)}</td><td className="px-3 py-2 text-xs text-muted-foreground">{r.stage === "lost" ? (r.lost_reason ?? "Chưa ghi lý do") : "—"}</td></tr>))}</tbody></table></div>
      )}
      {canWrite ? <Sec title="Tạo cơ hội kinh doanh" hint="Cơ hội đồng bộ với Sales Pipeline; sau khi tạo, báo giá và hợp đồng được lập từ trang cơ hội."><OpportunityForm account={d.id} /></Sec> : null}
    </div>
  );
}

async function QuotesTab({ d }: { d: AccountDetail }) {
  const supabase = await createSupabaseServerClient();
  const { data: opps } = await supabase.from("opportunities").select("id, name").eq("account_id", d.id).is("deleted_at", null);
  const ids = (opps ?? []).map((o) => o.id as string);
  const { data } = ids.length ? await supabase.from("quotes").select("id, code, version, status, total, expiry_date, accepted_at, created_at, opportunity_id, created_by").in("opportunity_id", ids).is("deleted_at", null).order("created_at", { ascending: false }) : { data: [] };
  const L = await loadLookups(["people"]);
  const rows = (data ?? []) as { id: string; code: string; version: number; status: string; total: number; expiry_date: string | null; accepted_at: string | null; created_at: string; opportunity_id: string; created_by: string | null }[];
  const oppName = new Map((opps ?? []).map((o) => [o.id as string, o.name as string]));
  if (!rows.length) return <EmptyState title="Chưa có báo giá" description="Báo giá được lập từ trang cơ hội kinh doanh." />;
  return (
    <div className={TBL}><table className="w-full text-sm" data-testid="quote-table"><thead><tr><th className={th}>Mã</th><th className={th}>Phiên bản</th><th className={th}>Cơ hội</th><th className={cn(th, "text-right")}>Giá trị</th><th className={th}>Người lập</th><th className={th}>Ngày lập</th><th className={th}>Hết hạn</th><th className={th}>Trạng thái</th><th className={th}>File</th></tr></thead>
      <tbody className="divide-y">{rows.map((r) => (
        <tr key={r.id}><td className="px-3 py-2"><Link href={`/bao-gia/${r.id}`} className="font-medium text-primary hover:underline">{r.code}</Link></td><td className="px-3 py-2">v{r.version}</td><td className="px-3 py-2">{oppName.get(r.opportunity_id) ?? "—"}</td>
          <td className="px-3 py-2 text-right tabular-nums">{vnd(r.total, true)}</td><td className="px-3 py-2">{r.created_by ? (L.people?.find(([v]) => v === r.created_by)?.[1] ?? "—") : "—"}</td>
          <td className="px-3 py-2">{formatDate(r.created_at.slice(0, 10))}</td><td className="px-3 py-2">{r.expiry_date ? formatDate(r.expiry_date) : "—"}</td>
          <td className="px-3 py-2">{badge(QUOTE_STATUS, r.status)}</td><td className="px-3 py-2"><a href={`/bao-gia/${r.id}/pdf`} className="inline-flex items-center gap-1 text-primary hover:underline" target="_blank" rel="noreferrer"><FileText className="size-3.5" aria-hidden />PDF</a></td></tr>))}</tbody></table></div>
  );
}

async function ContractsTab({ d }: { d: AccountDetail }) {
  const supabase = await createSupabaseServerClient();
  const { data: opps } = await supabase.from("opportunities").select("id").eq("account_id", d.id).is("deleted_at", null);
  const ids = (opps ?? []).map((o) => o.id as string);
  const { data } = ids.length ? await supabase.from("contracts").select("id, code, status, initial_value, current_value, effective_date, expiry_date, customer_signed_date, file_url").in("opportunity_id", ids).is("deleted_at", null).order("created_at", { ascending: false }) : { data: [] };
  const rows = (data ?? []) as { id: string; code: string; status: string; initial_value: number; current_value: number; effective_date: string | null; expiry_date: string | null; customer_signed_date: string | null; file_url: string | null }[];
  const { data: pj } = await supabase.from("projects").select("contract_id").eq("customer_id", d.id).is("deleted_at", null).not("contract_id", "is", null);
  const pjCount = new Map<string, number>();
  for (const p of (pj ?? []) as { contract_id: string }[]) pjCount.set(p.contract_id, (pjCount.get(p.contract_id) ?? 0) + 1);
  const today = new Date().toISOString().slice(0, 10);
  if (!rows.length) return <EmptyState title="Chưa có hợp đồng" description="Hợp đồng được lập từ báo giá đã duyệt của cơ hội." />;
  return (
    <div className="flex flex-col gap-3">
      <div className={TBL}><table className="w-full text-sm" data-testid="contract-table"><thead><tr><th className={th}>Mã</th><th className={th}>Trạng thái</th><th className={cn(th, "text-right")}>Giá trị hiện tại</th><th className={th}>Ngày ký</th><th className={th}>Hiệu lực</th><th className={th}>Hết hạn</th><th className={th}>Dự án</th><th className={th}>File</th></tr></thead>
        <tbody className="divide-y">{rows.map((r) => {
          const soon = r.status === "active" && r.expiry_date && r.expiry_date >= today && (Date.parse(r.expiry_date) - Date.parse(today)) / 86400000 <= 30;
          return (
            <tr key={r.id}><td className="px-3 py-2"><Link href={`/hop-dong/${r.id}`} className="font-medium text-primary hover:underline">{r.code}</Link></td><td className="px-3 py-2">{badge(CONTRACT_STATUS, r.status)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{vnd(r.current_value, true)}{Number(r.current_value) !== Number(r.initial_value) ? <span className="block text-xs text-muted-foreground">Ban đầu {vnd(r.initial_value, true)}</span> : null}</td>
              <td className="px-3 py-2">{r.customer_signed_date ? formatDate(r.customer_signed_date) : "—"}</td><td className="px-3 py-2">{r.effective_date ? formatDate(r.effective_date) : "—"}</td>
              <td className="px-3 py-2">{r.expiry_date ? formatDate(r.expiry_date) : "—"}{soon ? <span className={cn(chip, "ml-1 bg-amber-50 text-amber-700")} data-testid="expiring-flag">Sắp hết hạn</span> : null}</td>
              <td className="px-3 py-2">{pjCount.get(r.id) ?? 0}</td>
              <td className="px-3 py-2"><span className="inline-flex gap-2"><a href={`/hop-dong/${r.id}/pdf`} className="text-primary hover:underline" target="_blank" rel="noreferrer">PDF</a>{r.file_url ? <a href={r.file_url} className="inline-flex items-center gap-0.5 text-primary hover:underline" target="_blank" rel="noreferrer">Bản ký<ExternalLink className="size-3" aria-hidden /></a> : null}</span></td></tr>);
        })}</tbody></table></div>
      <p className="text-xs text-muted-foreground">Lịch thanh toán theo mốc xem ở tab Tài chính và trong từng dự án.</p>
    </div>
  );
}

type PRow = { id: string; code: string; name: string; stage: string; manager_names: string[]; member_count: number; progress: number; end_date: string | null; late: boolean; effective_risk: string; money_ok: boolean; contract_value: string | null; budget_cost: string | null; cost: string | null; next_due: string | null; next_name: string | null };
async function ProjectsTab({ d }: { d: AccountDetail }) {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("project_list", { p_customer: d.id, p_limit: 100, p_offset: 0, p_sort: "name", p_dir: "asc" });
  const rows = ((data as { rows?: PRow[] } | null)?.rows ?? []) as PRow[];
  if (!rows.length) return <EmptyState title="Chưa có dự án" description="Dự án khách hàng được tạo từ trang Dự án và liên kết với tài khoản này." />;
  const activeN = rows.filter((r) => ["planning", "in_progress", "acceptance"].includes(r.stage)).length;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><Tile label="Tổng số dự án" value={rows.length} /><Tile label="Đang thực hiện" value={activeN} /><Tile label="Hoàn thành" value={rows.filter((r) => r.stage === "completed").length} /><Tile label="Chậm tiến độ" value={rows.filter((r) => r.late).length} tone={rows.some((r) => r.late) ? "amber" : undefined} /></div>
      <div className={TBL}><table className="w-full text-sm" data-testid="project-table"><thead><tr><th className={th}>Dự án</th><th className={th}>Trạng thái</th><th className={th}>Quản lý</th><th className={cn(th, "text-right")}>Thành viên</th><th className={th}>Tiến độ</th><th className={th}>Deadline</th><th className={cn(th, "text-right")}>Ngân sách</th><th className={cn(th, "text-right")}>Chi phí thực tế</th></tr></thead>
        <tbody className="divide-y">{rows.map((r) => (
          <tr key={r.id}><td className="px-3 py-2"><Link href={`/du-an/${r.id}`} className="font-medium text-primary hover:underline">{r.code} · {r.name}</Link></td><td className="px-3 py-2">{badge(PROJECT_STAGE, r.stage)}</td>
            <td className="px-3 py-2">{r.manager_names.join(", ") || "—"}</td><td className="px-3 py-2 text-right tabular-nums">{r.member_count}</td>
            <td className="px-3 py-2"><div className="flex items-center gap-2"><div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{ width: `${r.progress}%` }} /></div><span className="tabular-nums text-xs">{r.progress}%</span></div></td>
            <td className={cn("px-3 py-2", r.late && "font-medium text-red-700")}>{r.end_date ? formatDate(r.end_date) : "—"}{r.late ? " · trễ" : ""}</td>
            <td className="px-3 py-2 text-right tabular-nums">{r.money_ok ? vnd(r.budget_cost, true) : "—"}</td><td className="px-3 py-2 text-right tabular-nums">{r.money_ok ? vnd(r.cost, true) : "—"}</td></tr>))}</tbody></table></div>
      <p className="text-xs text-muted-foreground">Mốc thanh toán và tài liệu của từng dự án xem trong trang dự án.</p>
    </div>
  );
}

type Fin = { revenue: number; by_month: { month: string; amount: number }[]; by_year: { year: number; amount: number }[]; contract_value: number; milestone_total: number; paid: number; debt: number; debt_overdue: number;
  expense: number; expense_count: number; credit_limit: number | null; payments: { id: string; occurred_on: string; amount: number; invoice_no: string | null; payment_method: string | null; project_code: string }[];
  milestones: { id: string; name: string; amount: number; due_date: string | null; payment: string; invoice_no: string | null; paid_at: string | null; project_code: string; project_id: string }[] };
async function FinanceTab({ d }: { d: AccountDetail }) {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("account_finance", { p_id: d.id });
  const f = data as Fin | null;
  if (!f) return <Alert tone="info" data-testid="finance-denied">Bạn không có quyền xem dữ liệu tài chính của khách hàng này.</Alert>;
  const max = Math.max(1, ...f.by_month.map((m) => Number(m.amount)));
  const over = f.credit_limit !== null && f.debt > Number(f.credit_limit);
  const today = new Date().toISOString().slice(0, 10);
  const profit = f.expense_count > 0 ? Number(f.revenue) - Number(f.expense) : null;
  return (
    <div className="flex flex-col gap-4" data-testid="finance-tab">
      {over ? <Alert tone="error" data-testid="credit-alert"><AlertTriangle className="mr-1.5 inline size-4" aria-hidden />Công nợ {vnd(f.debt)} vượt hạn mức tín dụng {vnd(f.credit_limit)}.</Alert> : null}
      {f.debt_overdue > 0 ? <Alert tone="error">Có {vnd(f.debt_overdue)} công nợ quá hạn thanh toán.</Alert> : null}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Tile label="Tổng doanh thu đã thu" value={vnd(f.revenue)} testId="fin-revenue" /><Tile label="Tổng giá trị hợp đồng" value={vnd(f.contract_value, true)} /><Tile label="Đã thanh toán (mốc)" value={vnd(f.paid, true)} />
        <Tile label="Công nợ hiện tại" value={vnd(f.debt)} tone={f.debt_overdue ? "red" : undefined} testId="fin-debt" /><Tile label="Công nợ quá hạn" value={vnd(f.debt_overdue)} tone={f.debt_overdue ? "red" : undefined} />
        <Tile label="Hạn mức tín dụng" value={f.credit_limit ? vnd(f.credit_limit, true) : "Chưa đặt"} />
        <Tile label="Chi phí phục vụ (đã duyệt)" value={f.expense_count ? vnd(f.expense, true) : "Chưa có dữ liệu"} />
        <Tile label="Lợi nhuận gộp" value={profit === null ? "Chưa đủ dữ liệu" : vnd(profit, true)} tone={profit !== null && profit < 0 ? "red" : undefined} />
      </div>
      <Sec title="Doanh thu 12 tháng gần nhất" testId="rev-chart">
        <div className="flex h-36 items-stretch gap-1" role="img" aria-label="Biểu đồ doanh thu theo tháng" data-testid="rev-bars">
          {f.by_month.map((m) => (
            <div key={m.month} className="flex min-w-0 flex-1 flex-col items-center gap-1" title={`${m.month}: ${vnd(m.amount)}`}>
              <div className="flex w-full flex-1 items-end"><div className="w-full rounded-t bg-primary/80" style={{ height: `${Number(m.amount) > 0 ? Math.max(4, (Number(m.amount) / max) * 100) : 0}%` }} data-amount={m.amount} /></div>
              <span className="text-[10px] text-muted-foreground">{m.month.slice(5)}/{m.month.slice(2, 4)}</span>
            </div>))}
        </div>
        {f.by_year.length ? <p className="mt-2 text-xs text-muted-foreground">Theo năm: {f.by_year.map((y) => `${y.year}: ${vnd(y.amount, true)}`).join(" · ")}</p> : null}
      </Sec>
      <Sec title="Lịch thanh toán theo mốc">
        {f.milestones.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có mốc thanh toán.</p> : (
          <div className={TBL}><table className="w-full text-sm"><thead><tr><th className={th}>Mốc</th><th className={th}>Dự án</th><th className={cn(th, "text-right")}>Số tiền</th><th className={th}>Hạn thu</th><th className={th}>Tình trạng</th></tr></thead>
            <tbody className="divide-y">{f.milestones.map((m) => {
              const late = m.payment !== "paid" && m.due_date && m.due_date < today;
              return <tr key={m.id}><td className="px-3 py-2">{m.name}</td><td className="px-3 py-2"><Link className="text-primary hover:underline" href={`/du-an/${m.project_id}`}>{m.project_code}</Link></td><td className="px-3 py-2 text-right tabular-nums">{vnd(m.amount, true)}</td>
                <td className={cn("px-3 py-2", late && "font-medium text-red-700")}>{m.due_date ? formatDate(m.due_date) : "—"}</td><td className="px-3 py-2">{m.payment === "paid" ? "Đã thu" : m.payment === "invoiced" ? (late ? "Đã xuất HĐ · quá hạn" : "Đã xuất HĐ") : late ? "Chưa thu · quá hạn" : "Chưa thu"}</td></tr>;
            })}</tbody></table></div>)}
      </Sec>
      <Sec title="Lịch sử thanh toán và hóa đơn">
        {f.payments.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có khoản thu.</p> : (
          <div className={TBL}><table className="w-full text-sm" data-testid="payments-table"><thead><tr><th className={th}>Ngày</th><th className={th}>Dự án</th><th className={th}>Hóa đơn</th><th className={th}>Hình thức</th><th className={cn(th, "text-right")}>Số tiền</th></tr></thead>
            <tbody className="divide-y">{f.payments.map((p) => <tr key={p.id}><td className="px-3 py-2">{formatDate(p.occurred_on)}</td><td className="px-3 py-2">{p.project_code}</td><td className="px-3 py-2">{p.invoice_no ?? "—"}</td><td className="px-3 py-2">{p.payment_method ?? "—"}</td><td className="px-3 py-2 text-right tabular-nums">{vnd(p.amount)}</td></tr>)}</tbody></table></div>)}
        <p className="mt-2 text-xs text-muted-foreground">Khoản thu không gắn dự án chưa được tính vào khách hàng.</p>
      </Sec>
    </div>
  );
}

type TaskRow = { id: string; title: string; task_type: string; status: string; priority: string; scheduled_at: string | null; content: string | null };
async function TasksTab({ d, canWrite }: { d: AccountDetail; canWrite: boolean }) {
  const supabase = await createSupabaseServerClient();
  const L = await loadLookups(["people"]);
  const { data } = await supabase.from("tasks").select("id, title, task_type, status, priority, scheduled_at, content").eq("related_type", "account").eq("related_id", d.id).is("deleted_at", null).order("scheduled_at", { ascending: true, nullsFirst: false });
  const rows = (data ?? []) as TaskRow[];
  const ids = rows.map((r) => r.id);
  const { data: as } = ids.length ? await supabase.from("task_assignees").select("task_id, user_id").in("task_id", ids) : { data: [] };
  const who = new Map<string, string[]>();
  for (const a of (as ?? []) as { task_id: string; user_id: string }[]) who.set(a.task_id, [...(who.get(a.task_id) ?? []), L.people?.find(([v]) => v === a.user_id)?.[1] ?? "—"]);
  const now = new Date().toISOString();
  const group = (title: string, list: TaskRow[], testId: string) => (
    <Sec title={`${title} (${list.length})`} testId={testId}>
      {list.length === 0 ? <p className="text-sm text-muted-foreground">Không có.</p> : (
        <ul className="divide-y">{list.map((t) => (
          <li key={t.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2 text-sm">
            <div className="min-w-0 flex-1"><p className="font-medium">{t.title}</p><p className="text-xs text-muted-foreground">{TASK_TYPE[t.task_type]} · {who.get(t.id)?.join(", ") || "Chưa giao"}{t.scheduled_at ? ` · ${formatDateTime(t.scheduled_at)}` : ""}</p>{t.content ? <p className="mt-0.5 text-xs">{t.content}</p> : null}</div>
            <span className="flex items-center gap-1.5">{badge(TASK_PRIORITY, t.priority)}{badge(TASK_STATUS, t.status)}{t.scheduled_at && t.scheduled_at < now && !["completed", "cancelled"].includes(t.status) ? <span className={cn(chip, "bg-red-50 text-red-700")}>Quá hạn</span> : null}</span>
          </li>))}</ul>)}
    </Sec>
  );
  return (
    <div className="flex flex-col gap-4">
      {group("Cần thực hiện", rows.filter((r) => r.status === "not_started" || r.status === "deferred"), "tasks-todo")}
      {group("Đang xử lý", rows.filter((r) => r.status === "in_progress"), "tasks-doing")}
      {group("Đã hoàn thành", rows.filter((r) => r.status === "completed"), "tasks-done")}
      {canWrite ? <Sec title="Tạo công việc / lịch hẹn" hint="Gọi điện, họp, chăm sóc… Có thể đặt giờ hẹn; việc xuất hiện trong Công việc của người được giao."><TaskForm account={d.id} people={L.people ?? []} /></Sec> : null}
      <p className="text-xs text-muted-foreground">Nhắc việc theo giờ hẹn do hệ thống Công việc gửi cho người được giao.</p>
    </div>
  );
}

type TItem = { kind: string; at: string; by: string | null; title: string; detail: string | null; href: string | null };
async function TimelineTab({ d, canWrite }: { d: AccountDetail; canWrite: boolean }) {
  const supabase = await createSupabaseServerClient();
  const [{ data }, { data: cts }] = await Promise.all([
    supabase.rpc("account_timeline", { p_id: d.id, p_limit: 80 }),
    supabase.from("contacts").select("id, first_name, last_name").eq("account_id", d.id).is("deleted_at", null).order("last_name"),
  ]);
  const items = (data ?? []) as TItem[];
  const contacts = ((cts ?? []) as { id: string; first_name: string; last_name: string }[]).map((c): [string, string] => [c.id, `${c.first_name} ${c.last_name}`.trim()]);
  const tone = (k: string) => (k.startsWith("activity:complaint") ? "bg-red-500" : k.startsWith("activity") ? "bg-emerald-500" : k === "contract" || k === "payment" ? "bg-sky-500" : k === "stage" ? "bg-violet-500" : "bg-slate-400");
  return (
    <div className="flex flex-col gap-4">
      {canWrite ? <Sec title="Ghi nhận tương tác" hint="Cuộc gọi, email, cuộc họp, chăm sóc, khiếu nại… Ngày tương tác gần nhất được dùng để nhắc chăm sóc và chấm điểm."><ActivityForm account={d.id} contacts={contacts} /></Sec> : null}
      {items.length === 0 ? <EmptyState title="Chưa có hoạt động" /> : (
        <ol className="flex flex-col" data-testid="activity-timeline">
          {items.map((i, n) => (
            <li key={n} className="flex gap-3 pb-4"><span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", tone(i.kind))} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{i.href ? <Link href={i.href} className="text-primary hover:underline">{i.title}</Link> : i.title}</p>
                {i.detail ? <p className="text-sm text-muted-foreground">{i.detail}</p> : null}
                <p className="text-xs text-muted-foreground">{formatDateTime(i.at)}{i.by ? ` · ${i.by}` : ""}</p>
              </div></li>))}
        </ol>)}
    </div>
  );
}

type HItem = { at: string; action: string; by: string | null; details: Record<string, unknown> };
async function AuditTab({ d }: { d: AccountDetail }) {
  const supabase = await createSupabaseServerClient();
  const [{ data }, L, ind] = await Promise.all([supabase.rpc("account_history", { p_id: d.id, p_limit: 80 }), loadLookups(["people", "lead_sources", "accounts"]), supabase.from("industries").select("id, name")]);
  const items = (data ?? []) as HItem[];
  const names = new Map<string, string>([...(L.people ?? []), ...(L.lead_sources ?? []), ...(L.accounts ?? []), ...((ind.data ?? []).map((r) => [r.id as string, r.name as string] as [string, string]))]);
  const val = (k: string, v: unknown): string => {
    if (v === null || v === undefined || v === "") return "—";
    if (k.endsWith("_id")) return names.get(String(v)) ?? "—";
    if (k === "stage") return STAGE[String(v)]?.label ?? String(v);
    if (k === "type") return TYPES[String(v)] ?? String(v);
    if (k === "priority") return PRIORITY[String(v)]?.label ?? String(v);
    if (k === "segment") return SEGMENTS[String(v)] ?? String(v);
    if (Array.isArray(v)) return v.join(", ") || "—";
    if (typeof v === "boolean") return v ? "Có" : "Không";
    return String(v);
  };
  const title = (a: string) => ({ "account.create": "Tạo khách hàng", "account.update": "Chỉnh sửa thông tin", "account.owner_change": "Thay đổi nhân viên phụ trách", "account.stage_change": "Thay đổi giai đoạn / trạng thái",
    "account.archive": "Lưu trữ khách hàng", "account.restore": "Khôi phục khách hàng", "account.export": "Xuất dữ liệu", "crm.import": "Nhập dữ liệu từ Excel" } as Record<string, string>)[a] ?? a;
  if (!items.length) return <EmptyState title="Chưa có nhật ký" />;
  return (
    <ol className="flex flex-col gap-3" data-testid="audit-list">
      {items.map((i, n) => {
        const ch = (i.details?.changes ?? null) as Record<string, { from: unknown; to: unknown }> | null;
        return (
          <li key={n} className="rounded-xl border bg-card p-3 text-sm" data-testid="audit-item" data-action={i.action}>
            <p className="font-medium">{title(i.action)}<span className="ml-2 text-xs font-normal text-muted-foreground">{formatDateTime(i.at)} · {i.by ?? "Hệ thống"}</span></p>
            {ch ? <ul className="mt-1.5 text-xs">{Object.entries(ch).map(([k, c]) => <li key={k}><span className="text-muted-foreground">{FIELD_LABEL[k] ?? k}:</span> {val(k, c.from)} → <strong>{val(k, c.to)}</strong></li>)}</ul> : null}
            {i.action === "account.export" ? <p className="mt-1 text-xs text-muted-foreground">{String(i.details.count ?? "")} bản ghi{i.details.note ? ` · ${String(i.details.note)}` : ""}</p> : null}
          </li>);
      })}
    </ol>
  );
}

async function EditTab({ d, canAssign }: { d: AccountDetail; canAssign: boolean }) {
  const supabase = await createSupabaseServerClient();
  const [L, { data: ind }] = await Promise.all([loadLookups(["people", "lead_sources"]), supabase.from("industries").select("id, name").eq("is_active", true).order("name")]);
  return <AccountForm mode="edit" id={d.id} values={d.raw} industries={(ind ?? []).map((r) => [r.id as string, r.name as string])} people={L.people ?? []} sources={L.lead_sources ?? []} canAssign={canAssign} money={d.money_ok} />;
}
