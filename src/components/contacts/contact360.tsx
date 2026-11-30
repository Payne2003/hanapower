import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, FileText, Mail, Phone } from "lucide-react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { can } from "@/lib/auth";
import { loadLookups, STAGE_OPP } from "@/lib/entities";
import { CONTRACT_STATUS, PROJECT_STAGE, QUOTE_STATUS, TASK_PRIORITY, TASK_STATUS, TASK_TYPE, badge } from "@/lib/status-maps";
import { formatDate, formatDateTime } from "@/lib/dates";
import type { MyContext } from "@/lib/types";
import { getContactDetail } from "@/lib/contacts";
import {
  CHANNELS, CLASS, CONSENT, DETAIL_TABS, DOC_ROLES, FILE_KIND, INFLUENCE, LEVELS, PRIORITY, ROLES, STATUS, TICKET_KIND, TICKET_PRIORITY, TICKET_STATUS, fileHref,
  type ContactDetail, type ScoreFactor,
} from "@/lib/contact-ui";
import { Avatar } from "@/components/ui/page-header";
import { Alert, EmptyState } from "@/components/ui/alert";
import { RpcButton } from "@/components/rpc-button";
import { Disclosure } from "@/components/disclosure";
import { NotesPanel } from "@/components/notes-panel";
import { ActivityForm, AffiliationForm, AssignForm, CommitteeForm, ContactForm, DocRoleForm, FileUploader, OpportunityForm, ProjectRoleForm, RelationshipForm, StatusForm, TaskForm, TicketForm, TicketUpdateForm } from "@/components/contacts/contact-forms";
import { RelationshipMap, type MapEdge, type MapNode } from "@/components/contacts/relationship-map";
import { cn } from "@/lib/utils";

const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap";
const th = "px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground whitespace-nowrap";
const TBL = "overflow-x-auto rounded-xl border bg-card";
const td = "px-3 py-2";
type Opt = [string, string];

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
  first_name: "Tên", last_name: "Họ", nickname: "Tên gọi", salutation: "Danh xưng", account_id: "Công ty", job_title: "Chức danh", department: "Phòng ban", management_level: "Cấp quản lý", phones: "Điện thoại", emails: "Email",
  preferred_channel: "Kênh ưu tiên", work_address: "Địa chỉ làm việc", province: "Khu vực", owner_id: "Nhân viên phụ trách", source_id: "Nguồn", influence: "Mức ảnh hưởng", influence_verified: "Xác minh ảnh hưởng",
  status: "Trạng thái", priority: "Ưu tiên", next_care_date: "Ngày chăm sóc tiếp", consent_status: "Đồng ý nhận thông tin", do_not_contact: "Không liên hệ", do_not_call: "Không gọi điện", is_primary: "Đại diện chính",
  is_decision_maker: "Ra quyết định", note: "Ghi chú", date_of_birth: "Ngày sinh", deleted_at: "Lưu trữ lúc", merged_into_id: "Đã gộp vào", avatar_file_id: "Ảnh đại diện", card_file_id: "Danh thiếp",
};

export async function Contact360({ id, tab, tabHref, variant, ctx, sp = {} }: { id: string; tab: string; tabHref: (k: string) => string; variant: "panel" | "page"; ctx: MyContext; sp?: Record<string, string | undefined> }) {
  const d = await getContactDetail(id);
  if (!d) { if (variant === "page") notFound(); return <div className="p-6"><EmptyState title="Không tìm thấy liên hệ" description="Liên hệ không tồn tại hoặc bạn không có quyền xem." /></div>; }
  const canWrite = can(ctx, "crm.manage") && !d.deleted_at;
  const tabs = DETAIL_TABS.filter((t) => (t.needs === "audit" ? can(ctx, "crm.audit") : true));
  if (canWrite) tabs.push({ key: "chinh-sua", label: "Chỉnh sửa" });
  const active = tabs.some((t) => t.key === tab) ? tab : "tong-quan";
  const H = variant === "page" ? "h1" : "h2";
  const cls = d.relationship_class ? CLASS[d.relationship_class] : null;
  const phones = (d.raw.phones as string[] | undefined) ?? [], emails = (d.raw.emails as string[] | undefined) ?? [];

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-5" data-testid="contact360" data-contact-id={id}>
      <header className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {d.avatar_file_id ? <img src={fileHref(d.avatar_file_id, false)!} alt="" className="size-12 rounded-full object-cover" /> : <Avatar name={d.full_name} className="size-12 text-base" />}
          <div className="min-w-0 flex-1">
            <H className="break-words text-xl font-semibold leading-tight tracking-tight" data-testid="panel-title">{d.full_name}</H>
            <p className="mt-0.5 text-sm text-muted-foreground"><span className="font-mono" data-testid="panel-code">{d.code}</span>{d.job_title ? ` · ${d.job_title}` : ""}{d.account_name ? <> · <Link href={`/tai-khoan/${d.account_id}`} className="text-primary hover:underline">{d.account_name}</Link></> : null}</p>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className={cn(chip, STATUS[d.status]?.tone)} data-testid="panel-status">{STATUS[d.status]?.label}</span>
              <span className={cn(chip, PRIORITY[d.priority]?.tone)}>Ưu tiên: {PRIORITY[d.priority]?.label}</span>
              {cls ? <span className={cn(chip, cls.tone)} data-testid="panel-class">{cls.label}</span> : <span className={cn(chip, "bg-muted text-muted-foreground")} data-testid="panel-class">Chưa đủ dữ liệu phân loại</span>}
              {d.is_primary ? <span className={cn(chip, "bg-emerald-50 text-emerald-700")}>Đại diện chính</span> : null}{d.is_decision_maker ? <span className={cn(chip, "bg-violet-50 text-violet-700")}>Ra quyết định</span> : null}
              {d.labels?.map((l) => <span key={l.id} className={cn(chip, "text-white")} style={{ background: l.color }}>{l.name}</span>)}
              {d.deleted_at ? <span className={cn(chip, "bg-red-50 text-red-700")}>Đã lưu trữ</span> : null}
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground">
              {d.owner_name ? <><Avatar name={d.owner_name} className="size-5 text-[9px]" />Phụ trách: <span className="font-medium text-foreground">{d.owner_name}</span></> : <span className={cn(chip, "bg-amber-50 text-amber-700")}>Chưa giao người phụ trách</span>}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2" data-testid="quick-actions">
          {canWrite ? <Link href={tabHref("chinh-sua")} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Chỉnh sửa</Link> : null}
          {d.phone && !d.do_not_contact ? <a href={`tel:${d.phone.replace(/[^\d+]/g, "")}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted"><Phone className="size-3.5" aria-hidden />Gọi {d.phone}</a> : null}
          {d.email && !d.do_not_contact ? <a href={`mailto:${d.email}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted"><Mail className="size-3.5" aria-hidden />Gửi email</a> : null}
          {canWrite ? <Link href={tabHref("tuong-tac")} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Ghi tương tác</Link> : null}
          {canWrite ? <Link href={tabHref("cong-viec")} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Tạo công việc / lịch hẹn</Link> : null}
          {canWrite && d.account_id ? <Link href={tabHref("co-hoi")} className="inline-flex h-8 items-center rounded-lg border bg-card px-3 text-xs font-medium hover:bg-muted">Tạo cơ hội</Link> : null}
          {can(ctx, "contacts.merge") && d.dup_level ? <Link href="/lien-he/trung-lap" className="inline-flex h-8 items-center rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-medium text-amber-800 hover:bg-amber-100">Xử lý nghi trùng</Link> : null}
        </div>
      </header>

      <nav aria-label="Các mục của liên hệ" className="-mx-4 overflow-x-auto border-b px-4 sm:-mx-5 sm:px-5" data-testid="panel-tabs">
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
        {active === "tong-quan" ? <Overview d={d} ctx={ctx} canWrite={canWrite} phones={phones} emails={emails} /> : null}
        {active === "cong-ty" ? <CompanyTab d={d} canWrite={canWrite} /> : null}
        {active === "so-do" ? <MapTab d={d} canWrite={canWrite} /> : null}
        {active === "buying-committee" ? <CommitteeTab d={d} canWrite={canWrite} /> : null}
        {active === "co-hoi" ? <OppTab d={d} canWrite={canWrite} ctx={ctx} /> : null}
        {active === "chung-tu" ? <DocsTab d={d} canWrite={canWrite} ctx={ctx} /> : null}
        {active === "du-an" ? <ProjectsTab d={d} canWrite={canWrite} /> : null}
        {active === "cong-viec" ? <TasksTab d={d} canWrite={canWrite} /> : null}
        {active === "tuong-tac" ? <TimelineTab d={d} canWrite={canWrite} sp={sp} /> : null}
        {active === "tai-lieu" ? <FilesTab d={d} canWrite={canWrite} ctx={ctx} /> : null}
        {active === "ho-tro" ? <SupportTab d={d} canWrite={canWrite} /> : null}
        {active === "nhat-ky" ? <AuditTab d={d} /> : null}
        {active === "chinh-sua" ? <EditTab d={d} ctx={ctx} /> : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------
function factorText(f: ScoreFactor): string {
  const v = f.value;
  if (v === null || v === undefined) return "—";
  switch (f.key) {
    case "frequency": return `${v} tương tác / 90 ngày (mục tiêu ${f.target})`;
    case "recency": return `${v} ngày kể từ tương tác gần nhất`;
    case "response": return `${v}% phản hồi khi chủ động liên hệ`;
    case "satisfaction": return `${v}/5 điểm hài lòng trung bình`;
    case "project": return `${v} dự án tham gia`;
    case "opportunity": return `${v} cơ hội`;
    case "completeness": return `${v}% hồ sơ đầy đủ`;
    case "role": return `Vai trò đã xác minh: ${ROLES[String(v)]?.short ?? String(v)}`;
    case "influence": return `Mức ảnh hưởng đã xác minh: ${INFLUENCE[String(v)]?.label ?? String(v)}`;
    default: return String(v);
  }
}
function FactorTable({ title, list, testId }: { title: string; list: ScoreFactor[]; testId: string }) {
  const ev = list.filter((f) => f.evaluable); const wsum = ev.reduce((s, f) => s + f.weight, 0) || 1;
  return (
    <div className="overflow-x-auto" data-testid={testId}><p className="mb-1 text-xs font-semibold">{title}</p>
      <table className="w-full text-sm"><thead><tr><th className={th}>Yếu tố</th><th className={cn(th, "text-right")}>Điểm</th><th className={cn(th, "text-right")}>Tỷ trọng</th><th className={th}>Dữ liệu</th></tr></thead>
        <tbody className="divide-y">{list.map((f) => (
          <tr key={f.key} className={cn(!f.evaluable && "text-muted-foreground")}><td className="px-3 py-1.5">{f.label}</td><td className="px-3 py-1.5 text-right tabular-nums">{f.evaluable && f.score !== null ? f.score : "—"}</td>
            <td className="px-3 py-1.5 text-right tabular-nums">{f.evaluable ? `${Math.round((f.weight / wsum) * 100)}%` : "—"}</td><td className="px-3 py-1.5 text-xs">{f.evaluable ? factorText(f) : "Chưa có dữ liệu (không tính vào điểm)"}</td></tr>))}</tbody></table></div>
  );
}

async function Overview({ d, ctx, canWrite, phones, emails }: { d: ContactDetail; ctx: MyContext; canWrite: boolean; phones: string[]; emails: string[] }) {
  const supabase = await createSupabaseServerClient();
  const [L, { data: hist }, { data: cardFile }] = await Promise.all([
    loadLookups(["people", "lead_sources"]),
    supabase.from("contact_status_history").select("from_status, to_status, changed_at, note").eq("contact_id", d.id).order("changed_at", { ascending: false }).limit(8),
    d.raw.card_file_id ? supabase.from("crm_files").select("id, name").eq("id", String(d.raw.card_file_id)).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const people = L.people ?? [];
  const isManager = ctx.roles.includes("manager") || ctx.roles.includes("system_admin");
  const raw = d.raw;
  const src = L.lead_sources?.find(([k]) => k === d.source_id)?.[1];
  const canFiles = can(ctx, "crm.files");
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-testid="overview-tiles">
        <Tile label="Cơ hội" value={`${d.opp_count} (${d.opp_open} đang mở)`} /><Tile label="Vai trò Buying Committee" value={d.committee_roles.length ? d.committee_roles.map((r) => ROLES[r]?.short ?? r).join(", ") : "Chưa gán"} />
        <Tile label="Dự án tham gia" value={d.project_count} /><Tile label="Tương tác gần nhất" value={d.last_interaction ? formatDate(d.last_interaction.slice(0, 10)) : "Chưa có"} tone={d.uncared ? "amber" : undefined} />
        <Tile label="Yêu cầu hỗ trợ" value={`${d.ticket_count} (${d.ticket_open} đang mở)`} tone={d.ticket_open ? "amber" : undefined} /><Tile label="Hồ sơ hoàn thiện" value={`${d.completeness}%`} tone={d.completeness < 60 ? "amber" : undefined} testId="tile-completeness" />
      </div>
      {d.do_not_contact ? <Alert tone="error"><AlertTriangle className="mr-1.5 inline size-4" aria-hidden />Liên hệ này đã đặt “Không liên hệ”. Các thao tác gọi / gửi email nhanh bị ẩn.</Alert> : null}
      {d.dup_level ? <Alert tone="warning"><AlertTriangle className="mr-1.5 inline size-4" aria-hidden />Nghi trùng với {d.dup_count} liên hệ khác ({d.dup_level === "strong" ? "trùng mạnh" : d.dup_level === "likely" ? "có khả năng trùng" : "cần kiểm tra"}).{can(ctx, "contacts.merge") ? <> <Link href="/lien-he/trung-lap" className="underline">Xem và xử lý</Link></> : null}</Alert> : null}
      {d.uncared ? <Alert tone="warning">Liên hệ chưa được chăm sóc quá {d.score_settings.stale_days} ngày.</Alert> : null}
      {d.status === "moved" ? <Alert tone="warning">Liên hệ đã chuyển công tác — hãy xác minh công ty / chức danh mới ở tab “Công ty & tổ chức”.</Alert> : null}

      <Sec title="Điểm liên hệ" hint="Điểm ảnh hưởng và điểm tương tác tính riêng từ dữ liệu thực tế, theo trọng số do quản trị cấu hình. Thiếu dữ liệu thì không tự bịa điểm; không dùng thuộc tính nhạy cảm." testId="score-card">
        <div className="grid gap-4 sm:grid-cols-2">
          <div><p className="text-xs text-muted-foreground">Điểm ảnh hưởng</p>{d.influence_scored && d.influence_score !== null ? <p className="text-3xl font-semibold tabular-nums" data-testid="influence-score">{d.influence_score}<span className="text-sm font-normal text-muted-foreground"> / 100</span></p> : <p className="text-sm text-muted-foreground" data-testid="influence-insufficient">Chưa đủ dữ liệu (cần vai trò hoặc mức ảnh hưởng đã xác minh)</p>}</div>
          <div><p className="text-xs text-muted-foreground">Điểm tương tác</p>{d.engagement_scored && d.engagement_score !== null ? <p className="text-3xl font-semibold tabular-nums" data-testid="engagement-score">{d.engagement_score}<span className="text-sm font-normal text-muted-foreground"> / 100</span></p> : <p className="text-sm text-muted-foreground" data-testid="engagement-insufficient">Chưa đủ dữ liệu (chưa có tương tác ghi nhận)</p>}</div>
        </div>
        <div className="mt-3 flex flex-col gap-3"><FactorTable title="Thành phần điểm tương tác" list={d.score_factors.engagement} testId="factors-engagement" /><FactorTable title="Thành phần điểm ảnh hưởng" list={d.score_factors.influence} testId="factors-influence" /></div>
        <p className="mt-2 text-xs text-muted-foreground">Tính lúc {formatDateTime(d.score_settings.computed_at)} · ngưỡng ảnh hưởng cao ≥ {d.score_settings.thresholds.inf_high}, tương tác cao ≥ {d.score_settings.thresholds.eng_high}, tương tác thấp &lt; {d.score_settings.thresholds.eng_low}.</p>
      </Sec>

      <Sec title="Thông tin cá nhân & liên lạc" testId="info">
        <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
          <Kv k="Họ tên">{d.full_name}</Kv><Kv k="Tên thường gọi">{d.nickname}</Kv><Kv k="Danh xưng">{d.salutation}</Kv>
          <Kv k="Ngày sinh">{d.pii_ok ? (raw.date_of_birth ? formatDate(String(raw.date_of_birth)) : null) : "Không có quyền xem"}</Kv>
          <Kv k="Điện thoại">{phones.join(", ")}</Kv><Kv k="Email">{emails.join(", ")}</Kv>
          <Kv k="Kênh ưu tiên">{d.preferred_channel ? CHANNELS[d.preferred_channel] : null}</Kv><Kv k="Khu vực">{d.province}</Kv>
          <div className="sm:col-span-2"><Kv k="Địa chỉ làm việc">{d.work_address}</Kv></div>
          <Kv k="Cấp quản lý">{d.management_level ? LEVELS[d.management_level] : null}</Kv><Kv k="Phòng ban">{d.department}</Kv>
          <Kv k="Nguồn liên hệ">{src}</Kv><Kv k="Mức ảnh hưởng">{INFLUENCE[d.influence]?.label}{d.influence_verified ? " (đã xác minh)" : " (chưa xác minh)"}{raw.influence_source ? ` — ${String(raw.influence_source)}` : ""}</Kv>
          <Kv k="Đồng ý nhận thông tin">{CONSENT[d.consent_status]}{raw.consent_at ? ` · ${formatDate(String(raw.consent_at).slice(0, 10))}` : ""}{raw.consent_source ? ` · ${String(raw.consent_source)}` : ""}</Kv>
          <Kv k="Ngày cần chăm sóc tiếp">{d.next_care_date ? formatDate(d.next_care_date) : null}</Kv>
          <Kv k="Ngày tạo">{formatDate(d.created_at.slice(0, 10))}</Kv><Kv k="Cập nhật lần cuối">{formatDate(d.updated_at.slice(0, 10))}</Kv>
          <div className="sm:col-span-2"><Kv k="Ghi chú">{raw.note as string}</Kv></div>
        </dl>
        {cardFile && canFiles ? <p className="mt-3 text-sm">Danh thiếp: <a className="text-primary hover:underline" href={fileHref(cardFile.id as string)!} target="_blank" rel="noreferrer">{cardFile.name as string}</a></p> : null}
      </Sec>

      <Sec title="Vòng đời liên hệ" hint="Tách biệt với trạng thái Lead / Cơ hội." testId="lifecycle">
        <p className="text-sm">Hiện tại: <span className={cn(chip, STATUS[d.status]?.tone)}>{STATUS[d.status]?.label}</span> <span className="text-xs text-muted-foreground">từ {formatDate(d.status_changed_at.slice(0, 10))}</span></p>
        {canWrite ? <div className="mt-3"><StatusForm contact={d.id} status={d.status} /></div> : null}
        {hist?.length ? (
          <ul className="mt-3 divide-y border-t text-sm" data-testid="status-history">{hist.map((h, i) => (
            <li key={i} className="flex flex-wrap items-center gap-x-2 py-1.5"><span className="text-xs text-muted-foreground">{formatDateTime(h.changed_at as string)}</span>
              <span>{h.from_status ? `${STATUS[h.from_status as string]?.label} → ` : "Tạo mới: "}<strong>{STATUS[h.to_status as string]?.label}</strong></span>{h.note ? <span className="text-muted-foreground">· {h.note as string}</span> : null}</li>))}</ul>
        ) : null}
      </Sec>

      {canWrite ? (
        <Sec title="Ảnh đại diện & danh thiếp" hint="Ảnh PNG / JPG / WEBP tối đa 2 MB.">
          <div className="grid gap-4 sm:grid-cols-2"><div><p className="mb-1 text-xs font-medium">Ảnh đại diện</p><FileUploader entity={d.id} kind="avatar" kinds={["avatar"]} /></div><div><p className="mb-1 text-xs font-medium">Danh thiếp</p><FileUploader entity={d.id} kind="business_card" kinds={["business_card"]} /></div></div>
        </Sec>
      ) : null}
      {can(ctx, "crm.assign") && !d.deleted_at ? <Sec title="Giao người phụ trách"><AssignForm contact={d.id} owner={d.owner_id} people={people} /></Sec> : null}
      {can(ctx, "crm.archive") ? (
        <div className="flex gap-2">
          {d.deleted_at ? <RpcButton rpc="restore_contacts" args={{ p_ids: [d.id] }} label="Khôi phục liên hệ" revalidate={["/lien-he"]} />
            : <RpcButton rpc="archive_contacts" args={{ p_ids: [d.id], p_reason: null }} label="Lưu trữ liên hệ" confirm="Lưu trữ liên hệ này? Có thể khôi phục sau." revalidate={["/lien-he"]} />}
        </div>
      ) : null}
      {!d.deleted_at ? <div id="ghi-chu"><NotesPanel type="contact" id={d.id} canWrite={canWrite} userId={ctx.user_id} people={people} isManager={isManager} /></div> : null}
    </div>
  );
}

type Aff = { id: string; account_id: string; job_title: string | null; department: string | null; manager_contact_id: string | null; started_on: string | null; ended_on: string | null; is_current: boolean };
async function CompanyTab({ d, canWrite }: { d: ContactDetail; canWrite: boolean }) {
  const supabase = await createSupabaseServerClient();
  const [{ data: affs }, { data: col }, L] = await Promise.all([
    supabase.from("contact_affiliations").select("id, account_id, job_title, department, manager_contact_id, started_on, ended_on, is_current").eq("contact_id", d.id).order("is_current", { ascending: false }).order("started_on", { ascending: false, nullsFirst: false }),
    d.account_id ? supabase.from("contacts").select("id, first_name, last_name, job_title, department, is_primary, is_decision_maker").eq("account_id", d.account_id).neq("id", d.id).is("deleted_at", null).order("is_primary", { ascending: false }).limit(50) : Promise.resolve({ data: [] }),
    loadLookups(["accounts", "contacts"]),
  ]);
  const list = (affs ?? []) as Aff[];
  const accName = new Map((L.accounts ?? []).map(([k, l]) => [k, l]));
  const conName = new Map((L.contacts ?? []).map(([k, l]) => [k, l]));
  const colleagues = ((col ?? []) as { id: string; first_name: string; last_name: string; job_title: string | null; department: string | null; is_primary: boolean; is_decision_maker: boolean }[]);
  const mgr = list.find((a) => a.is_current && a.manager_contact_id);
  return (
    <div className="flex flex-col gap-4">
      <Sec title="Công ty hiện tại" testId="current-company">
        {d.account_id ? (
          <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
            <Kv k="Công ty"><Link href={`/tai-khoan/${d.account_id}`} className="text-primary hover:underline">{d.account_name}</Link> <span className="text-xs text-muted-foreground">{d.account_code}</span></Kv>
            <Kv k="Ngành nghề">{d.industry_name}</Kv><Kv k="Chức danh">{d.job_title}</Kv><Kv k="Phòng ban">{d.department}</Kv>
            <Kv k="Quản lý trực tiếp">{mgr?.manager_contact_id ? <Link href={`/lien-he/${mgr.manager_contact_id}`} className="text-primary hover:underline">{conName.get(mgr.manager_contact_id) ?? "—"}</Link> : null}</Kv>
            <Kv k="Vai trò đại diện">{d.is_primary ? "Người đại diện chính" : d.is_decision_maker ? "Người ra quyết định" : "Liên hệ thường"}</Kv>
            <Kv k="Bắt đầu">{list.find((a) => a.is_current)?.started_on ? formatDate(list.find((a) => a.is_current)!.started_on!) : null}</Kv>
          </dl>
        ) : <p className="text-sm text-muted-foreground">Liên hệ chưa gắn công ty. Gắn công ty ở tab “Chỉnh sửa”.</p>}
      </Sec>
      <Sec title="Lịch sử công tác" hint="Đổi công ty / chức danh được lưu lại tự động; hồ sơ không bị nhân bản." testId="affiliations">
        {list.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có lịch sử.</p> : (
          <div className={TBL}><table className="w-full text-sm"><thead><tr><th className={th}>Công ty</th><th className={th}>Chức danh</th><th className={th}>Phòng ban</th><th className={th}>Từ</th><th className={th}>Đến</th><th className={th}> </th></tr></thead>
            <tbody className="divide-y">{list.map((a) => (
              <tr key={a.id} data-testid="affiliation-row"><td className={td}><Link href={`/tai-khoan/${a.account_id}`} className="text-primary hover:underline">{accName.get(a.account_id) ?? "—"}</Link></td><td className={td}>{a.job_title ?? "—"}</td><td className={td}>{a.department ?? "—"}</td>
                <td className={td}>{a.started_on ? formatDate(a.started_on) : "—"}</td><td className={td}>{a.is_current ? <span className={cn(chip, "bg-emerald-50 text-emerald-700")}>Hiện tại</span> : a.ended_on ? formatDate(a.ended_on) : "—"}</td>
                <td className={td}>{canWrite && !a.is_current ? <RpcButton rpc="delete_affiliation" args={{ p_id: a.id }} label="Xóa" confirm="Xóa dòng lịch sử này?" revalidate={["/lien-he"]} /> : null}</td></tr>))}</tbody></table></div>)}
        {canWrite ? <div className="mt-3"><Disclosure summary="Thêm công ty đã từng công tác"><div className="p-4"><AffiliationForm contact={d.id} accounts={L.accounts ?? []} others={(L.contacts ?? []).filter(([k]) => k !== d.id)} /></div></Disclosure></div> : null}
      </Sec>
      <Sec title={`Đồng nghiệp tại công ty (${colleagues.length})`} testId="colleagues">
        {colleagues.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có liên hệ khác trong cùng công ty.</p> : (
          <ul className="divide-y text-sm">{colleagues.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 py-1.5"><Link href={`/lien-he/${c.id}`} className="font-medium text-primary hover:underline">{`${c.last_name} ${c.first_name}`.trim()}</Link><span className="text-muted-foreground">{[c.job_title, c.department].filter(Boolean).join(" · ") || "—"}</span>
              {c.is_primary ? <span className={cn(chip, "bg-emerald-50 text-emerald-700")}>Đại diện chính</span> : null}{c.is_decision_maker ? <span className={cn(chip, "bg-violet-50 text-violet-700")}>Ra quyết định</span> : null}</li>))}</ul>)}
        <p className="mt-2 text-xs text-muted-foreground">Hệ thống chưa có dữ liệu chi nhánh riêng; phòng ban lấy từ thông tin do người dùng khai báo.</p>
      </Sec>
    </div>
  );
}

async function MapTab({ d, canWrite }: { d: ContactDetail; canWrite: boolean }) {
  const supabase = await createSupabaseServerClient();
  const { data: first } = await supabase.from("contact_relationships").select("id, from_contact_id, to_contact_id, kind, verified, source, note").or(`from_contact_id.eq.${d.id},to_contact_id.eq.${d.id}`).limit(200);
  const ids = new Set<string>([d.id]);
  for (const r of first ?? []) { ids.add(r.from_contact_id as string); ids.add(r.to_contact_id as string); }
  const idList = [...ids];
  const [{ data: all }, { data: cts }, { data: oc }, { data: opps }, L] = await Promise.all([
    supabase.from("contact_relationships").select("id, from_contact_id, to_contact_id, kind, verified, source, note").in("from_contact_id", idList).in("to_contact_id", idList),
    supabase.from("contacts").select("id, first_name, last_name, job_title, department, account_id").in("id", idList),
    supabase.from("opportunity_contacts").select("contact_id, opportunity_id").in("contact_id", idList),
    supabase.from("opportunities").select("id, name").is("deleted_at", null).order("created_at", { ascending: false }).limit(200),
    loadLookups(["accounts", "contacts"]),
  ]);
  const accName = new Map((L.accounts ?? []).map(([k, l]) => [k, l]));
  const nodes: MapNode[] = ((cts ?? []) as { id: string; first_name: string; last_name: string; job_title: string | null; department: string | null; account_id: string | null }[]).map((c) => ({
    id: c.id, name: `${c.last_name} ${c.first_name}`.trim(), title: c.job_title, department: c.department, company: c.account_id ? accName.get(c.account_id) ?? null : null,
    opps: ((oc ?? []) as { contact_id: string; opportunity_id: string }[]).filter((o) => o.contact_id === c.id).map((o) => o.opportunity_id),
  }));
  const edges: MapEdge[] = ((all ?? []) as { id: string; from_contact_id: string; to_contact_id: string; kind: string; verified: boolean; source: string | null; note: string | null }[]).map((e) => ({ id: e.id, from: e.from_contact_id, to: e.to_contact_id, kind: e.kind, verified: e.verified, source: e.source, note: e.note }));
  const depts = [...new Set(nodes.map((n) => n.department).filter((x): x is string => Boolean(x)))].sort();
  const oppIds = new Set(nodes.flatMap((n) => n.opps));
  const oppOpts: Opt[] = ((opps ?? []) as { id: string; name: string }[]).filter((o) => oppIds.has(o.id)).map((o) => [o.id, o.name]);
  return (
    <div className="flex flex-col gap-4">
      {edges.length === 0 ? <EmptyState title="Chưa có quan hệ nào được khai báo" description={canWrite ? "Thêm quan hệ báo cáo / giới thiệu / ảnh hưởng bên dưới. Hệ thống không tự suy ra quan hệ từ chức danh." : "Hệ thống không tự suy ra quan hệ từ chức danh."} /> : (
        <RelationshipMap focus={d.id} nodes={nodes} edges={edges} departments={depts} opportunities={oppOpts} canWrite={canWrite} />)}
      {canWrite ? <Sec title="Thêm / cập nhật quan hệ" hint="Đánh dấu “đã xác minh” và ghi nguồn khi có căn cứ; quan hệ chưa xác minh hiển thị nét đứt."><RelationshipForm from={d.id} others={(L.contacts ?? []).filter(([k]) => k !== d.id)} /></Sec> : null}
    </div>
  );
}

type OC = { id: string; opportunity_id: string; role: string; influence: string; verified: boolean; verification_source: string | null; note: string | null };
async function CommitteeTab({ d, canWrite }: { d: ContactDetail; canWrite: boolean }) {
  const supabase = await createSupabaseServerClient();
  const [{ data: mine }, { data: hist }, { data: opps }] = await Promise.all([
    supabase.from("opportunity_contacts").select("id, opportunity_id, role, influence, verified, verification_source, note").eq("contact_id", d.id).order("created_at", { ascending: false }),
    supabase.from("opportunity_contact_history").select("opportunity_id, role, action, changed_at, details").eq("contact_id", d.id).order("changed_at", { ascending: false }).limit(30),
    supabase.from("opportunities").select("id, name, stage, account_id").is("deleted_at", null).order("created_at", { ascending: false }).limit(300),
  ]);
  const list = (mine ?? []) as OC[];
  const oppName = new Map(((opps ?? []) as { id: string; name: string }[]).map((o) => [o.id, o.name]));
  const oppIds = [...new Set(list.map((m) => m.opportunity_id))];
  const { data: others } = oppIds.length ? await supabase.from("opportunity_contacts").select("opportunity_id, contact_id, role").in("opportunity_id", oppIds) : { data: [] };
  const L = await loadLookups(["contacts"]);
  const cname = new Map((L.contacts ?? []).map(([k, l]) => [k, l]));
  const byOpp = new Map<string, OC[]>();
  for (const m of list) byOpp.set(m.opportunity_id, [...(byOpp.get(m.opportunity_id) ?? []), m]);
  const eligible: Opt[] = ((opps ?? []) as { id: string; name: string; account_id: string }[]).filter((o) => !d.account_id || o.account_id === d.account_id).map((o) => [o.id, o.name]);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">Mỗi người có thể giữ nhiều vai trò trong một cơ hội và tham gia nhiều cơ hội. Vai trò chỉ được gán thủ công — hệ thống không tự đoán theo chức danh.</p>
      {list.length === 0 ? <EmptyState title="Liên hệ chưa có vai trò trong cơ hội nào" /> : (
        <div className="flex flex-col gap-3" data-testid="committee-list">{[...byOpp.entries()].map(([oid, ms]) => (
          <section key={oid} className="rounded-xl border bg-card p-3" data-testid="committee-opp">
            <p className="font-medium"><Link href={`/co-hoi/${oid}`} className="text-primary hover:underline">{oppName.get(oid) ?? "Cơ hội"}</Link></p>
            <ul className="mt-2 flex flex-col gap-1.5 text-sm">{ms.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-2" data-testid="committee-role"><span className={cn(chip, ROLES[m.role]?.tone)}>{ROLES[m.role]?.short ?? m.role}</span><span className={cn(chip, INFLUENCE[m.influence]?.tone)}>Ảnh hưởng: {INFLUENCE[m.influence]?.label}</span>
                <span className="text-xs text-muted-foreground">{m.verified ? `Đã xác minh${m.verification_source ? ` · ${m.verification_source}` : ""}` : "Chưa xác minh"}{m.note ? ` · ${m.note}` : ""}</span>
                {canWrite ? <RpcButton rpc="remove_opportunity_contact" args={{ p_id: m.id }} label="Bỏ vai trò" confirm="Bỏ vai trò này?" revalidate={["/lien-he"]} /> : null}</li>))}</ul>
            <p className="mt-2 border-t pt-2 text-xs text-muted-foreground">Cùng ủy ban: {((others ?? []) as { opportunity_id: string; contact_id: string; role: string }[]).filter((o) => o.opportunity_id === oid && o.contact_id !== d.id).map((o) => `${cname.get(o.contact_id) ?? "—"} (${ROLES[o.role]?.short ?? o.role})`).join(", ") || "chưa có người khác"}</p>
          </section>))}</div>)}
      {canWrite ? <Sec title="Gán vai trò trong cơ hội">{eligible.length ? <CommitteeForm contact={d.id} opportunities={eligible} /> : <p className="text-sm text-muted-foreground">Công ty của liên hệ chưa có cơ hội nào để gán vai trò.</p>}</Sec> : null}
      <Sec title="Lịch sử thay đổi vai trò" testId="committee-history">
        {!hist?.length ? <p className="text-sm text-muted-foreground">Chưa có thay đổi.</p> : (
          <ul className="divide-y text-sm">{hist.map((h, i) => <li key={i} className="py-1.5"><span className="text-xs text-muted-foreground">{formatDateTime(h.changed_at as string)}</span> · {{ added: "Thêm", updated: "Cập nhật", removed: "Bỏ" }[h.action as string]} vai trò <strong>{ROLES[h.role as string]?.short ?? (h.role as string)}</strong> — {oppName.get(h.opportunity_id as string) ?? "Cơ hội"}</li>)}</ul>)}
      </Sec>
    </div>
  );
}

async function OppTab({ d, canWrite, ctx }: { d: ContactDetail; canWrite: boolean; ctx: MyContext }) {
  const supabase = await createSupabaseServerClient();
  const money = can(ctx, "finance.view");
  const { data: roles } = await supabase.from("opportunity_contacts").select("opportunity_id, role").eq("contact_id", d.id);
  const ids = [...new Set([...(roles ?? []).map((r) => r.opportunity_id as string)])];
  const [{ data: direct }, { data: viaRole }] = await Promise.all([
    supabase.from("opportunities").select("id, name, stage, win_probability, expected_revenue, expected_close_date, lost_reason").eq("contact_id", d.id).is("deleted_at", null),
    ids.length ? supabase.from("opportunities").select("id, name, stage, win_probability, expected_revenue, expected_close_date, lost_reason").in("id", ids).is("deleted_at", null) : Promise.resolve({ data: [] }),
  ]);
  const map = new Map<string, { id: string; name: string; stage: string; win_probability: number; expected_revenue: number; expected_close_date: string | null; lost_reason: string | null }>();
  for (const o of [...(direct ?? []), ...(viaRole ?? [])] as { id: string; name: string; stage: string; win_probability: number; expected_revenue: number; expected_close_date: string | null; lost_reason: string | null }[]) map.set(o.id, o);
  const rows = [...map.values()];
  const rolesOf = (oid: string) => (roles ?? []).filter((r) => r.opportunity_id === oid).map((r) => ROLES[r.role as string]?.short ?? (r.role as string));
  return (
    <div className="flex flex-col gap-4">
      {rows.length === 0 ? <EmptyState title="Liên hệ chưa tham gia cơ hội nào" /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="opp-table"><thead><tr><th className={th}>Cơ hội</th><th className={th}>Giai đoạn</th><th className={th}>Vai trò của liên hệ</th>{money ? <th className={cn(th, "text-right")}>Giá trị</th> : null}<th className={cn(th, "text-right")}>Xác suất</th><th className={th}>Dự kiến chốt</th></tr></thead>
          <tbody className="divide-y">{rows.map((r) => (
            <tr key={r.id}><td className={td}><Link href={`/co-hoi/${r.id}`} className="font-medium text-primary hover:underline">{r.name}</Link></td><td className={td}>{STAGE_OPP[r.stage]?.[0] ?? r.stage}</td>
              <td className={td}>{rolesOf(r.id).join(", ") || (r.id && direct?.some((o) => o.id === r.id) ? "Đầu mối chính" : "—")}</td>{money ? <td className={cn(td, "text-right tabular-nums")}>{Number(r.expected_revenue).toLocaleString("vi-VN")} ₫</td> : null}
              <td className={cn(td, "text-right tabular-nums")}>{Number(r.win_probability)}%</td><td className={td}>{r.expected_close_date ? formatDate(r.expected_close_date) : "—"}</td></tr>))}</tbody></table></div>)}
      {canWrite && d.account_id ? <Sec title="Tạo cơ hội kinh doanh" hint="Cơ hội đồng bộ với Sales Pipeline và Customer 360 của công ty."><OpportunityForm contact={d.id} /></Sec> : canWrite ? <Alert tone="info">Gắn công ty cho liên hệ trước khi tạo cơ hội.</Alert> : null}
    </div>
  );
}

async function DocsTab({ d, canWrite, ctx }: { d: ContactDetail; canWrite: boolean; ctx: MyContext }) {
  const supabase = await createSupabaseServerClient();
  const money = can(ctx, "finance.view");
  const { data: dc } = await supabase.from("document_contacts").select("id, doc_type, doc_id, role").eq("contact_id", d.id);
  const rows = (dc ?? []) as { id: string; doc_type: "quote" | "contract" | "order"; doc_id: string; role: string }[];
  const pick = (t: string) => rows.filter((r) => r.doc_type === t).map((r) => r.doc_id);
  const [q, c, o, qAll, cAll] = await Promise.all([
    pick("quote").length ? supabase.from("quotes").select("id, code, status, total").in("id", pick("quote")) : Promise.resolve({ data: [] }),
    pick("contract").length ? supabase.from("contracts").select("id, code, status, current_value").in("id", pick("contract")) : Promise.resolve({ data: [] }),
    pick("order").length ? supabase.from("orders").select("id, code, status, total").in("id", pick("order")) : Promise.resolve({ data: [] }),
    d.account_id ? supabase.from("quotes").select("id, code, opportunity_id").is("deleted_at", null).order("created_at", { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
    d.account_id ? supabase.from("contracts").select("id, code, opportunity_id").is("deleted_at", null).order("created_at", { ascending: false }).limit(100) : Promise.resolve({ data: [] }),
  ]);
  const { data: acOpps } = d.account_id ? await supabase.from("opportunities").select("id").eq("account_id", d.account_id).is("deleted_at", null) : { data: [] };
  const oppSet = new Set((acOpps ?? []).map((x) => x.id as string));
  type Doc = { id: string; code: string; status: string; total?: number; current_value?: number };
  const info = new Map<string, Doc & { type: string }>();
  for (const x of (q.data ?? []) as Doc[]) info.set(`quote:${x.id}`, { ...x, type: "quote" });
  for (const x of (c.data ?? []) as Doc[]) info.set(`contract:${x.id}`, { ...x, type: "contract" });
  for (const x of (o.data ?? []) as Doc[]) info.set(`order:${x.id}`, { ...x, type: "order" });
  const href = (t: string, id: string) => (t === "quote" ? `/bao-gia/${id}` : t === "contract" ? `/hop-dong/${id}` : `/don-hang/${id}`);
  const label = { quote: "Báo giá", contract: "Hợp đồng", order: "Đơn hàng" } as const;
  const opts: Opt[] = [
    ...((qAll.data ?? []) as { id: string; code: string; opportunity_id: string }[]).filter((x) => oppSet.has(x.opportunity_id)).map((x): Opt => [`quote:${x.id}`, `Báo giá ${x.code}`]),
    ...((cAll.data ?? []) as { id: string; code: string; opportunity_id: string }[]).filter((x) => oppSet.has(x.opportunity_id)).map((x): Opt => [`contract:${x.id}`, `Hợp đồng ${x.code}`]),
  ];
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">Chỉ hiển thị chứng từ mà liên hệ được gán vai trò rõ ràng — hệ thống không tự gán theo công ty.</p>
      {rows.length === 0 ? <EmptyState title="Chưa gán vai trò trên báo giá / hợp đồng / đơn hàng nào" /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="docrole-table"><thead><tr><th className={th}>Chứng từ</th><th className={th}>Trạng thái</th><th className={th}>Vai trò của liên hệ</th>{money ? <th className={cn(th, "text-right")}>Giá trị</th> : null}<th className={th}> </th></tr></thead>
          <tbody className="divide-y">{rows.map((r) => { const i = info.get(`${r.doc_type}:${r.doc_id}`); return (
            <tr key={r.id}><td className={td}>{i ? <Link href={href(r.doc_type, r.doc_id)} className="font-medium text-primary hover:underline"><FileText className="mr-1 inline size-3.5" aria-hidden />{label[r.doc_type]} {i.code}</Link> : <span className="text-muted-foreground">{label[r.doc_type]} (ngoài phạm vi xem)</span>}</td>
              <td className={td}>{i ? (r.doc_type === "quote" ? badge(QUOTE_STATUS, i.status) : r.doc_type === "contract" ? badge(CONTRACT_STATUS, i.status) : i.status) : "—"}</td><td className={td}>{DOC_ROLES[r.role] ?? r.role}</td>
              {money ? <td className={cn(td, "text-right tabular-nums")}>{i ? Number(i.total ?? i.current_value ?? 0).toLocaleString("vi-VN") : "—"}</td> : null}
              <td className={td}>{canWrite ? <RpcButton rpc="remove_document_contact" args={{ p_id: r.id }} label="Bỏ vai trò" confirm="Bỏ vai trò này?" revalidate={["/lien-he"]} /> : null}</td></tr>); })}</tbody></table></div>)}
      {canWrite && opts.length ? <Sec title="Gán vai trò trên chứng từ"><DocRoleForm contact={d.id} docs={opts} /></Sec> : null}
    </div>
  );
}

async function ProjectsTab({ d, canWrite }: { d: ContactDetail; canWrite: boolean }) {
  const supabase = await createSupabaseServerClient();
  const { data: pc } = await supabase.from("project_contacts").select("id, project_id, role, note").eq("contact_id", d.id);
  const ids = (pc ?? []).map((p) => p.project_id as string);
  const [{ data: pj }, { data: allPj }] = await Promise.all([
    ids.length ? supabase.from("projects").select("id, code, name, stage, end_date").in("id", ids) : Promise.resolve({ data: [] }),
    canWrite ? supabase.from("projects").select("id, code, name, customer_id").is("deleted_at", null).order("created_at", { ascending: false }).limit(200) : Promise.resolve({ data: [] }),
  ]);
  const info = new Map(((pj ?? []) as { id: string; code: string; name: string; stage: string; end_date: string | null }[]).map((p) => [p.id, p]));
  const opts: Opt[] = ((allPj ?? []) as { id: string; code: string; name: string; customer_id: string | null }[]).filter((p) => !d.account_id || p.customer_id === d.account_id).map((p) => [p.id, `${p.code} · ${p.name}`]);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">Chỉ liệt kê dự án mà liên hệ được ghi nhận tham gia thật.</p>
      {(pc ?? []).length === 0 ? <EmptyState title="Liên hệ chưa tham gia dự án nào" /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="project-table"><thead><tr><th className={th}>Dự án</th><th className={th}>Trạng thái</th><th className={th}>Vai trò</th><th className={th}>Deadline</th><th className={th}> </th></tr></thead>
          <tbody className="divide-y">{(pc ?? []).map((p) => { const i = info.get(p.project_id as string); return (
            <tr key={p.id as string}><td className={td}>{i ? <Link href={`/du-an/${i.id}`} className="font-medium text-primary hover:underline">{i.code} · {i.name}</Link> : "Dự án (ngoài phạm vi xem)"}</td><td className={td}>{i ? badge(PROJECT_STAGE, i.stage) : "—"}</td>
              <td className={td}>{p.role as string}{p.note ? <span className="block text-xs text-muted-foreground">{p.note as string}</span> : null}</td><td className={td}>{i?.end_date ? formatDate(i.end_date) : "—"}</td>
              <td className={td}>{canWrite ? <RpcButton rpc="remove_project_contact" args={{ p_id: p.id as string }} label="Bỏ khỏi dự án" confirm="Bỏ liên hệ khỏi dự án?" revalidate={["/lien-he"]} /> : null}</td></tr>); })}</tbody></table></div>)}
      {canWrite && opts.length ? <Sec title="Thêm vào dự án"><ProjectRoleForm contact={d.id} projects={opts} /></Sec> : null}
    </div>
  );
}

type TaskRow = { id: string; title: string; task_type: string; status: string; priority: string; scheduled_at: string | null; content: string | null };
async function TasksTab({ d, canWrite }: { d: ContactDetail; canWrite: boolean }) {
  const supabase = await createSupabaseServerClient();
  const L = await loadLookups(["people"]);
  const { data } = await supabase.from("tasks").select("id, title, task_type, status, priority, scheduled_at, content").eq("related_type", "contact").eq("related_id", d.id).is("deleted_at", null).order("scheduled_at", { ascending: true, nullsFirst: false });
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
            <div className="min-w-0 flex-1"><p className="font-medium"><Link href="/cong-viec" className="hover:underline">{t.title}</Link></p><p className="text-xs text-muted-foreground">{TASK_TYPE[t.task_type]} · {who.get(t.id)?.join(", ") || "Chưa giao"}{t.scheduled_at ? ` · ${formatDateTime(t.scheduled_at)}` : ""}</p>{t.content ? <p className="mt-0.5 text-xs">{t.content}</p> : null}</div>
            <span className="flex items-center gap-1.5">{badge(TASK_PRIORITY, t.priority)}{badge(TASK_STATUS, t.status)}{t.scheduled_at && t.scheduled_at < now && !["completed", "cancelled"].includes(t.status) ? <span className={cn(chip, "bg-red-50 text-red-700")}>Quá hạn</span> : null}</span>
          </li>))}</ul>)}
    </Sec>
  );
  return (
    <div className="flex flex-col gap-4">
      {group("Cần thực hiện", rows.filter((r) => r.status === "not_started" || r.status === "deferred"), "tasks-todo")}
      {group("Đang xử lý", rows.filter((r) => r.status === "in_progress"), "tasks-doing")}
      {group("Đã hoàn thành", rows.filter((r) => r.status === "completed"), "tasks-done")}
      {canWrite ? <Sec title="Tạo công việc / lịch hẹn" hint="Việc và lịch hẹn đồng bộ với module Công việc; nhắc việc theo giờ hẹn do hệ thống Công việc gửi."><TaskForm contact={d.id} people={L.people ?? []} /></Sec> : null}
    </div>
  );
}

type TItem = { kind: string; at: string; by: string | null; title: string; detail: string | null; result: string | null; follow_up: string | null; href: string | null; related: string | null };
async function TimelineTab({ d, canWrite, sp }: { d: ContactDetail; canWrite: boolean; sp: Record<string, string | undefined> }) {
  const supabase = await createSupabaseServerClient();
  const kind = sp.loai && /^[a-z:_]{1,30}$/.test(sp.loai) ? sp.loai : null;
  const text = (sp.tim ?? "").slice(0, 60);
  const [{ data }, { data: opps }] = await Promise.all([
    supabase.rpc("contact_timeline", { p_id: d.id, p_kind: kind, p_q: text || null, p_limit: 120 }),
    supabase.from("opportunities").select("id, name").eq("account_id", d.account_id ?? "00000000-0000-0000-0000-000000000000").is("deleted_at", null).limit(100),
  ]);
  const items = (data ?? []) as TItem[];
  const kinds: [string, string][] = [["", "Tất cả"], ["activity", "Tương tác"], ["note", "Ghi chú"], ["task", "Công việc"], ["opportunity", "Cơ hội"], ["committee", "Buying Committee"], ["quote", "Báo giá"], ["contract", "Hợp đồng"], ["ticket", "Hỗ trợ"], ["status", "Trạng thái"], ["change", "Thay đổi hồ sơ"]];
  const dot = (k: string) => (k.startsWith("activity:complaint") ? "bg-red-500" : k.startsWith("activity") ? "bg-emerald-500" : k === "contract" || k === "quote" ? "bg-sky-500" : k === "status" ? "bg-violet-500" : "bg-slate-400");
  return (
    <div className="flex flex-col gap-4">
      {canWrite ? <Sec title="Ghi nhận tương tác" hint="Cuộc gọi, email, cuộc họp, chăm sóc, khiếu nại… Tương tác gần nhất dùng để nhắc chăm sóc và chấm điểm."><ActivityForm contact={d.id} opportunities={(opps ?? []).map((o) => [o.id as string, o.name as string])} /></Sec> : null}
      <form method="get" className="flex flex-wrap items-center gap-2" data-testid="timeline-filter">
        <input type="hidden" name="tab" value="tuong-tac" />
        <select name="loai" defaultValue={kind ?? ""} aria-label="Loại hoạt động" className="select-chevron h-9 rounded-lg border border-input bg-card px-2.5 pr-7 text-sm">{kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <input name="tim" defaultValue={text} placeholder="Tìm trong nội dung…" aria-label="Tìm trong lịch sử" className="h-9 min-w-48 flex-1 rounded-lg border border-input bg-card px-2.5 text-sm" />
        <button type="submit" className="inline-flex h-9 items-center rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted">Lọc</button>
      </form>
      {items.length === 0 ? <EmptyState title="Chưa có hoạt động" /> : (
        <ol className="flex flex-col" data-testid="activity-timeline">{items.map((i, n) => (
          <li key={n} className="flex gap-3 pb-4" data-kind={i.kind}><span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", dot(i.kind))} aria-hidden />
            <div className="min-w-0 flex-1"><p className="text-sm font-medium">{i.href ? <Link href={i.href} className="text-primary hover:underline">{i.title}</Link> : i.title}</p>
              {i.detail ? <p className="text-sm text-muted-foreground">{i.detail}</p> : null}
              <p className="text-xs text-muted-foreground">{formatDateTime(i.at)}{i.by ? ` · ${i.by}` : ""}{i.result ? ` · ${i.result}` : ""}{i.related ? ` · ${i.related}` : ""}{i.follow_up ? ` · theo dõi ${formatDate(i.follow_up)}` : ""}</p></div></li>))}</ol>)}
    </div>
  );
}

type FRow = { id: string; kind: string; name: string; mime: string; size_bytes: number; version: number; uploaded_by: string | null; created_at: string };
async function FilesTab({ d, canWrite, ctx }: { d: ContactDetail; canWrite: boolean; ctx: MyContext }) {
  if (!can(ctx, "crm.files")) return <Alert tone="info" data-testid="files-denied">Bạn không có quyền xem hoặc tải tài liệu của liên hệ.</Alert>;
  const supabase = await createSupabaseServerClient();
  const L = await loadLookups(["people"]);
  const { data } = await supabase.from("crm_files").select("id, kind, name, mime, size_bytes, version, uploaded_by, created_at").eq("entity_type", "contact").eq("entity_id", d.id).is("deleted_at", null).neq("kind", "avatar").order("created_at", { ascending: false });
  const rows = (data ?? []) as FRow[];
  const who = (id: string | null) => (id ? L.people?.find(([v]) => v === id)?.[1] ?? "—" : "—");
  const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  return (
    <div className="flex flex-col gap-4">
      {canWrite ? <Sec title="Tải tài liệu lên" hint="Tệp lưu trong hệ thống, không có đường dẫn công khai; mọi lượt tải đều kiểm tra quyền và ghi nhật ký."><FileUploader entity={d.id} /></Sec> : null}
      {rows.length === 0 ? <EmptyState title="Chưa có tài liệu" /> : (
        <div className={TBL}><table className="w-full text-sm" data-testid="file-table"><thead><tr><th className={th}>Tên tệp</th><th className={th}>Phân loại</th><th className={th}>Phiên bản</th><th className={cn(th, "text-right")}>Dung lượng</th><th className={th}>Người tải</th><th className={th}>Ngày</th><th className={th}> </th></tr></thead>
          <tbody className="divide-y">{rows.map((f) => (
            <tr key={f.id} data-testid="file-row"><td className={cn(td, "max-w-64 truncate font-medium")}>{f.name}</td><td className={td}>{FILE_KIND[f.kind] ?? f.kind}</td><td className={td}>v{f.version}</td><td className={cn(td, "text-right tabular-nums")}>{size(f.size_bytes)}</td><td className={td}>{who(f.uploaded_by)}</td><td className={td}>{formatDate(f.created_at.slice(0, 10))}</td>
              <td className={td}><span className="inline-flex items-center gap-2">{/^(application\/pdf|image\/)/.test(f.mime) ? <a href={fileHref(f.id)!} target="_blank" rel="noreferrer" className="text-primary hover:underline" data-testid="file-preview">Xem</a> : null}<a href={fileHref(f.id, false)!} className="text-primary hover:underline" data-testid="file-download">Tải xuống</a>
                {canWrite ? <RpcButton rpc="delete_crm_file" args={{ p_id: f.id }} label="Xóa" confirm="Xóa tệp này?" revalidate={["/lien-he"]} /> : null}</span></td></tr>))}</tbody></table></div>)}
    </div>
  );
}

type Tk = { id: string; code: string; kind: string; subject: string; priority: string; status: string; due_at: string | null; resolved_at: string | null; resolution: string | null; satisfaction: number | null; created_at: string };
async function SupportTab({ d, canWrite }: { d: ContactDetail; canWrite: boolean }) {
  const supabase = await createSupabaseServerClient();
  const L = await loadLookups(["people"]);
  const { data } = await supabase.from("support_tickets").select("id, code, kind, subject, priority, status, due_at, resolved_at, resolution, satisfaction, created_at").eq("contact_id", d.id).is("deleted_at", null).order("created_at", { ascending: false });
  const rows = (data ?? []) as Tk[];
  const now = new Date().toISOString();
  const sats = rows.filter((r) => r.satisfaction !== null);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><Tile label="Tổng yêu cầu" value={rows.length} /><Tile label="Đang mở" value={rows.filter((r) => !["resolved", "closed"].includes(r.status)).length} tone={rows.some((r) => !["resolved", "closed"].includes(r.status)) ? "amber" : undefined} />
        <Tile label="Quá hạn SLA" value={rows.filter((r) => !["resolved", "closed"].includes(r.status) && r.due_at && r.due_at < now).length} tone="red" /><Tile label="Hài lòng trung bình" value={sats.length ? `${(sats.reduce((s, r) => s + Number(r.satisfaction), 0) / sats.length).toFixed(1)}/5` : "Chưa có đánh giá"} /></div>
      {rows.length === 0 ? <EmptyState title="Chưa có yêu cầu hỗ trợ" /> : (
        <ul className="flex flex-col gap-3" data-testid="ticket-list">{rows.map((t) => {
          const open = !["resolved", "closed"].includes(t.status); const late = open && t.due_at && t.due_at < now;
          return (
            <li key={t.id} className="rounded-xl border bg-card p-3 text-sm" data-testid="ticket-item">
              <p className="font-medium"><span className="font-mono text-xs text-muted-foreground">{t.code}</span> {t.subject}</p>
              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs"><span className={cn(chip, "bg-muted")}>{TICKET_KIND[t.kind]}</span><span className={cn(chip, "bg-muted")}>{TICKET_STATUS[t.status]}</span><span className={cn(chip, "bg-muted")}>Ưu tiên {TICKET_PRIORITY[t.priority]}</span>
                {t.due_at ? <span className={cn(chip, late ? "bg-red-50 text-red-700" : "bg-muted")} data-testid="ticket-sla">{open ? `Hạn xử lý ${formatDateTime(t.due_at)}${late ? " · quá hạn" : ""}` : t.resolved_at ? `Xử lý ${formatDateTime(t.resolved_at)}` : ""}</span> : null}
                {t.satisfaction ? <span className={cn(chip, "bg-emerald-50 text-emerald-700")}>Hài lòng {t.satisfaction}/5</span> : null}</p>
              {t.resolution ? <p className="mt-1 text-xs text-muted-foreground">Kết quả: {t.resolution}</p> : null}
              {canWrite ? <div className="mt-2"><Disclosure summary="Cập nhật yêu cầu"><div className="p-4"><TicketUpdateForm id={t.id} status={t.status} resolution={t.resolution} satisfaction={t.satisfaction} /></div></Disclosure></div> : null}
            </li>); })}</ul>)}
      {canWrite ? <Sec title="Tạo yêu cầu hỗ trợ / khiếu nại" hint="Hạn xử lý (SLA) tính theo mức ưu tiên: Khẩn 4 giờ, Cao 8 giờ, Bình thường 24 giờ, Thấp 72 giờ."><TicketForm contact={d.id} account={d.account_id} people={L.people ?? []} /></Sec> : null}
    </div>
  );
}

type HItem = { at: string; action: string; by: string | null; details: Record<string, unknown> };
async function AuditTab({ d }: { d: ContactDetail }) {
  const supabase = await createSupabaseServerClient();
  const [{ data }, L, ind] = await Promise.all([supabase.rpc("contact_history", { p_id: d.id, p_limit: 100 }), loadLookups(["people", "lead_sources", "accounts"]), supabase.from("industries").select("id, name")]);
  const items = (data ?? []) as HItem[];
  const names = new Map<string, string>([...(L.people ?? []), ...(L.lead_sources ?? []), ...(L.accounts ?? []), ...((ind.data ?? []).map((r) => [r.id as string, r.name as string] as [string, string]))]);
  const val = (k: string, v: unknown): string => {
    if (v === null || v === undefined || v === "") return "—";
    if (k.endsWith("_id")) return names.get(String(v)) ?? "—";
    if (k === "status") return STATUS[String(v)]?.label ?? String(v);
    if (k === "priority") return PRIORITY[String(v)]?.label ?? String(v);
    if (k === "influence") return INFLUENCE[String(v)]?.label ?? String(v);
    if (k === "management_level") return LEVELS[String(v)] ?? String(v);
    if (k === "preferred_channel") return CHANNELS[String(v)] ?? String(v);
    if (Array.isArray(v)) return v.join(", ") || "—";
    if (typeof v === "boolean") return v ? "Có" : "Không";
    return String(v);
  };
  const title = (a: string) => ({ "contact.create": "Tạo liên hệ", "contact.update": "Chỉnh sửa thông tin", "contact.owner_change": "Đổi nhân viên phụ trách", "contact.company_change": "Đổi công ty", "contact.title_change": "Đổi chức danh",
    "contact.status_change": "Đổi trạng thái vòng đời", "contact.archive": "Lưu trữ liên hệ", "contact.restore": "Khôi phục liên hệ", "contact.merge": "Gộp liên hệ trùng", "contact.merge_restore": "Khôi phục sau khi gộp", "contact.file_add": "Tải tệp lên",
    "contact.file_delete": "Xóa tệp", "contact.file_download": "Tải tệp xuống", "contact.export": "Xuất dữ liệu", "contact_merge.merge": "Gộp liên hệ trùng", "contact_merge.restore": "Khôi phục sau khi gộp" } as Record<string, string>)[a] ?? a;
  if (!items.length) return <EmptyState title="Chưa có nhật ký" />;
  return (
    <ol className="flex flex-col gap-3" data-testid="audit-list">{items.map((i, n) => {
      const ch = (i.details?.changes ?? null) as Record<string, { from: unknown; to: unknown }> | null;
      return (
        <li key={n} className="rounded-xl border bg-card p-3 text-sm" data-testid="audit-item" data-action={i.action}>
          <p className="font-medium">{title(i.action)}<span className="ml-2 text-xs font-normal text-muted-foreground">{formatDateTime(i.at)} · {i.by ?? "Hệ thống"}</span></p>
          {ch ? <ul className="mt-1.5 text-xs">{Object.entries(ch).map(([k, c]) => <li key={k}><span className="text-muted-foreground">{FIELD_LABEL[k] ?? k}:</span> {val(k, c.from)} → <strong>{val(k, c.to)}</strong></li>)}</ul> : null}
          {i.details?.name ? <p className="mt-1 text-xs text-muted-foreground">{String(i.details.name)}</p> : null}
        </li>);
    })}</ol>
  );
}

async function EditTab({ d, ctx }: { d: ContactDetail; ctx: MyContext }) {
  const L = await loadLookups(["people", "lead_sources", "accounts"]);
  return <ContactForm mode="edit" id={d.id} values={d.raw} accounts={L.accounts ?? []} people={L.people ?? []} sources={L.lead_sources ?? []} canAssign={can(ctx, "crm.assign")} canPii={d.pii_ok} />;
}
