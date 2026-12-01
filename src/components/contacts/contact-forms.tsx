"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, UploadCloud } from "lucide-react";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/form-message";
import { ACTIVITY_KIND, CHANNELS, CONSENT, DOC_ROLES, FILE_KIND, INFLUENCE, LEVELS, PRIORITY, REL_KINDS, RESULT, ROLES, STATUSES, TICKET_KIND, TICKET_PRIORITY, TICKET_STATUS } from "@/lib/contact-ui";
import {
  addDocRoleAction, addProjectRoleAction, assignOneAction, checkDuplicatesAction, createContactOpportunityAction, createContactTaskAction, logActivityAction, saveAffiliationAction,
  saveContactAction, saveRelationshipAction, saveTicketAction, setCommitteeAction, setStatusAction,
} from "@/app/(app)/lien-he/actions";

type Opt = [string, string];
type Dup = { id: string; code: string; name: string; account: string | null; why: string[] };
const cb = "size-4 accent-[var(--primary)]";

/** Tạo / sửa liên hệ. Cảnh báo trùng (email, điện thoại, họ tên) khi rời ô nhập — chỉ cảnh báo, người dùng quyết định; quy tắc chặn nằm ở CSDL. */
export function ContactForm({ id, values = {}, accounts, people, sources, canAssign, canPii, mode, defaultAccount }: {
  id?: string; values?: Record<string, unknown>; accounts: Opt[]; people: Opt[]; sources: Opt[]; canAssign: boolean; canPii: boolean; mode: "create" | "edit"; defaultAccount?: string;
}) {
  const [state, action] = useActionState(saveContactAction, null);
  const [dups, setDups] = useState<Dup[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  const v = (k: string) => (values[k] === null || values[k] === undefined ? "" : String(values[k]));
  const tags = (k: string) => (Array.isArray(values[k]) ? (values[k] as string[]).join(", ") : "");
  const fields = ["salutation", "first_name", "last_name", "nickname", "account_id", "job_title", "department", "management_level", "preferred_channel", "work_address", "province", "source_id", "influence", "influence_source",
    "influence_verified", "priority", "next_care_date", "consent_status", "consent_source", "do_not_contact", "do_not_call", "is_primary", "is_decision_maker", "phones", "emails", "note",
    ...(canAssign ? ["owner_id"] : []), ...(canPii ? ["date_of_birth"] : []), ...(mode === "create" ? ["status"] : [])];
  const check = async () => {
    const f = formRef.current; if (!f) return;
    const g = (n: string) => String((f.elements.namedItem(n) as HTMLInputElement | null)?.value ?? "");
    if (!g("last_name").trim() && !g("phones").trim() && !g("emails").trim()) { setDups([]); return; }
    setDups(await checkDuplicatesAction({ id, first_name: g("first_name"), last_name: g("last_name"), phones: g("phones"), emails: g("emails") }));
  };
  return (
    <form ref={formRef} action={action} className="flex flex-col gap-5" data-testid="contact-form" noValidate>
      <input type="hidden" name="__id" value={id ?? ""} /><input type="hidden" name="__fields" value={fields.join(",")} />
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Thông tin cá nhân</legend>
        <Field label="Họ và tên đệm *" htmlFor="cf-ln"><Input id="cf-ln" name="last_name" required defaultValue={v("last_name")} onBlur={check} /></Field>
        <Field label="Tên" htmlFor="cf-fn"><Input id="cf-fn" name="first_name" defaultValue={v("first_name")} onBlur={check} /></Field>
        <Field label="Danh xưng" htmlFor="cf-sal"><Input id="cf-sal" name="salutation" defaultValue={v("salutation")} placeholder="Anh / Chị / Ông / Bà" /></Field>
        <Field label="Tên thường gọi" htmlFor="cf-nick"><Input id="cf-nick" name="nickname" defaultValue={v("nickname")} /></Field>
        {canPii ? <Field label="Ngày sinh" htmlFor="cf-dob" hint="Thông tin nhạy cảm — chỉ người có quyền xem"><Input id="cf-dob" type="date" name="date_of_birth" defaultValue={v("date_of_birth")} /></Field> : null}
        <Field label="Khu vực (tỉnh / thành)" htmlFor="cf-prov"><Input id="cf-prov" name="province" defaultValue={v("province")} /></Field>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Công ty & chức vụ</legend>
        <Field label="Công ty" htmlFor="cf-acc" hint="Đổi công ty sẽ lưu lại lịch sử công tác"><Select id="cf-acc" name="account_id" defaultValue={v("account_id") || defaultAccount || ""}><option value="">Chưa gắn công ty</option>{accounts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Chức danh" htmlFor="cf-jt"><Input id="cf-jt" name="job_title" defaultValue={v("job_title")} /></Field>
        <Field label="Phòng ban" htmlFor="cf-dp"><Input id="cf-dp" name="department" defaultValue={v("department")} /></Field>
        <Field label="Cấp quản lý" htmlFor="cf-lv"><Select id="cf-lv" name="management_level" defaultValue={v("management_level")}><option value="">—</option>{Object.entries(LEVELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Địa chỉ làm việc" htmlFor="cf-wa" className="sm:col-span-2"><Input id="cf-wa" name="work_address" defaultValue={v("work_address")} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_primary" defaultChecked={values.is_primary === true} className={cb} />Người đại diện chính của công ty</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_decision_maker" defaultChecked={values.is_decision_maker === true} className={cb} />Người ra quyết định</label>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Liên lạc</legend>
        <Field label="Điện thoại" htmlFor="cf-ph" hint="Nhiều số, cách nhau dấu phẩy — số đầu là số chính"><Input id="cf-ph" name="phones" defaultValue={tags("phones")} onBlur={check} /></Field>
        <Field label="Email" htmlFor="cf-em" hint="Nhiều email, cách nhau dấu phẩy — địa chỉ đầu là email chính"><Input id="cf-em" name="emails" defaultValue={tags("emails")} onBlur={check} /></Field>
        <Field label="Kênh liên hệ ưu tiên" htmlFor="cf-ch"><Select id="cf-ch" name="preferred_channel" defaultValue={v("preferred_channel")}><option value="">—</option>{Object.entries(CHANNELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Đồng ý nhận thông tin" htmlFor="cf-cs"><Select id="cf-cs" name="consent_status" defaultValue={v("consent_status") || "unknown"}>{Object.entries(CONSENT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Nguồn xác nhận đồng ý" htmlFor="cf-cso"><Input id="cf-cso" name="consent_source" defaultValue={v("consent_source")} placeholder="VD: biểu mẫu website, email xác nhận" /></Field>
        <div className="flex flex-col gap-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" name="do_not_contact" defaultChecked={values.do_not_contact === true} className={cb} />Không liên hệ (Do-not-contact)</label>
          <label className="flex items-center gap-2"><input type="checkbox" name="do_not_call" defaultChecked={values.do_not_call === true} className={cb} />Không gọi điện</label>
        </div>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Quản lý & đánh giá</legend>
        {canAssign ? <Field label="Nhân viên phụ trách" htmlFor="cf-own"><Select id="cf-own" name="owner_id" defaultValue={v("owner_id")}><option value="">Chưa giao</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field> : null}
        <Field label="Nguồn liên hệ" htmlFor="cf-src"><Select id="cf-src" name="source_id" defaultValue={v("source_id")}><option value="">—</option>{sources.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        {mode === "create" ? <Field label="Trạng thái ban đầu" htmlFor="cf-st"><Select id="cf-st" name="status" defaultValue="new">{STATUSES.slice(0, 4).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></Field> : null}
        <Field label="Mức ưu tiên" htmlFor="cf-pri"><Select id="cf-pri" name="priority" defaultValue={v("priority") || "normal"}>{Object.entries(PRIORITY).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</Select></Field>
        <Field label="Mức ảnh hưởng" htmlFor="cf-inf" hint="Chỉ tính vào điểm ảnh hưởng khi được đánh dấu đã xác minh"><Select id="cf-inf" name="influence" defaultValue={v("influence") || "unknown"}>{Object.entries(INFLUENCE).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</Select></Field>
        <Field label="Nguồn xác minh mức ảnh hưởng" htmlFor="cf-infs"><Input id="cf-infs" name="influence_source" defaultValue={v("influence_source")} placeholder="VD: họp ngày…, giới thiệu bởi…" /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="influence_verified" defaultChecked={values.influence_verified === true} className={cb} />Đã xác minh mức ảnh hưởng</label>
        <Field label="Ngày cần chăm sóc tiếp theo" htmlFor="cf-care"><Input id="cf-care" type="date" name="next_care_date" defaultValue={v("next_care_date")} /></Field>
        <Field label="Ghi chú" htmlFor="cf-note" className="sm:col-span-2"><Textarea id="cf-note" name="note" rows={3} defaultValue={v("note")} /></Field>
      </fieldset>
      {dups.length ? (
        <Alert tone="warning" data-testid="dup-warning">
          <div className="flex items-start gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div><p className="font-medium">Có thể trùng với liên hệ đã có:</p>
              <ul className="mt-1 list-disc pl-5">{dups.map((d) => <li key={d.id}><Link className="underline" href={`/lien-he/${d.id}`} target="_blank">{d.code} · {d.name}{d.account ? ` (${d.account})` : ""}</Link> — {d.why.join(", ")}</li>)}</ul></div></div>
        </Alert>
      ) : null}
      <FormMessage state={state} />
      <div><SubmitButton pendingText="Đang lưu…">{mode === "create" ? "Tạo liên hệ" : "Lưu thay đổi"}</SubmitButton></div>
    </form>
  );
}

function useResetOnOk(state: { ok?: boolean } | null) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return ref;
}

export function ActivityForm({ contact, opportunities }: { contact: string; opportunities: Opt[] }) {
  const [state, action] = useActionState(logActivityAction, null);
  const ref = useResetOnOk(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" data-testid="activity-form">
      <input type="hidden" name="contact" value={contact} />
      <Field label="Loại tương tác" htmlFor="ac-kind"><Select id="ac-kind" name="kind" defaultValue="call">{Object.entries(ACTIVITY_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Thời điểm (để trống = bây giờ)" htmlFor="ac-at"><Input id="ac-at" type="datetime-local" name="occurred_at" /></Field>
      <Field label="Chiều" htmlFor="ac-dir"><Select id="ac-dir" name="direction" defaultValue=""><option value="">—</option><option value="outbound">Chúng ta liên hệ (đi)</option><option value="inbound">Khách liên hệ (đến)</option></Select></Field>
      <Field label="Kết quả" htmlFor="ac-res"><Select id="ac-res" name="result" defaultValue=""><option value="">—</option>{Object.entries(RESULT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Cơ hội liên quan" htmlFor="ac-op"><Select id="ac-op" name="opportunity" defaultValue=""><option value="">—</option>{opportunities.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Ngày theo dõi tiếp" htmlFor="ac-fu"><Input id="ac-fu" type="date" name="follow_up" /></Field>
      <Field label="Nội dung *" htmlFor="ac-sum" className="sm:col-span-2"><Textarea id="ac-sum" name="summary" rows={2} required /></Field>
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Ghi nhận tương tác</SubmitButton></div>
    </form>
  );
}

export function TicketForm({ contact, account, people }: { contact: string; account: string | null; people: Opt[] }) {
  const [state, action] = useActionState(saveTicketAction, null);
  const ref = useResetOnOk(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" data-testid="ticket-form">
      <input type="hidden" name="contact_id" value={contact} />{account ? <input type="hidden" name="account_id" value={account} /> : null}
      <Field label="Loại" htmlFor="tk-kind"><Select id="tk-kind" name="kind" defaultValue="support">{Object.entries(TICKET_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Mức ưu tiên (quyết định hạn xử lý SLA)" htmlFor="tk-pri"><Select id="tk-pri" name="priority" defaultValue="normal">{Object.entries(TICKET_PRIORITY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Tiêu đề *" htmlFor="tk-sub" className="sm:col-span-2"><Input id="tk-sub" name="subject" required maxLength={200} /></Field>
      <Field label="Người xử lý" htmlFor="tk-as"><Select id="tk-as" name="assignee_id" defaultValue=""><option value="">Chưa giao</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Mô tả" htmlFor="tk-desc" className="sm:col-span-2"><Textarea id="tk-desc" name="description" rows={2} /></Field>
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Tạo yêu cầu</SubmitButton></div>
    </form>
  );
}

export function TicketUpdateForm({ id, status, resolution, satisfaction }: { id: string; status: string; resolution: string | null; satisfaction: number | null }) {
  const [state, action] = useActionState(saveTicketAction, null);
  return (
    <form action={action} className="mt-2 grid gap-2 sm:grid-cols-3" data-testid="ticket-update-form">
      <input type="hidden" name="id" value={id} />
      <Select name="status" defaultValue={status} aria-label="Trạng thái yêu cầu">{Object.entries(TICKET_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
      <Select name="satisfaction" defaultValue={satisfaction ? String(satisfaction) : ""} aria-label="Mức hài lòng"><option value="">Hài lòng: chưa đánh giá</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}/5</option>)}</Select>
      <Input name="resolution" defaultValue={resolution ?? ""} placeholder="Kết quả xử lý" aria-label="Kết quả xử lý" />
      <div className="sm:col-span-3"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Cập nhật yêu cầu</SubmitButton></div>
    </form>
  );
}

export function RelationshipForm({ from, others }: { from: string; others: Opt[] }) {
  const [state, action] = useActionState(saveRelationshipAction, null);
  const ref = useResetOnOk(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" data-testid="relationship-form">
      <input type="hidden" name="from" value={from} />
      <Field label="Quan hệ" htmlFor="rl-kind"><Select id="rl-kind" name="kind" defaultValue="reports_to">{Object.entries(REL_KINDS).map(([k, l]) => <option key={k} value={k}>Liên hệ này {l} …</option>)}</Select></Field>
      <Field label="Liên hệ kia *" htmlFor="rl-to"><Select id="rl-to" name="to" required defaultValue=""><option value="" disabled>Chọn liên hệ</option>{others.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Nguồn xác minh" htmlFor="rl-src"><Input id="rl-src" name="source" placeholder="VD: sơ đồ tổ chức khách gửi, họp ngày…" /></Field>
      <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="verified" className={cb} />Đã xác minh quan hệ này</label>
      <Field label="Ghi chú" htmlFor="rl-note" className="sm:col-span-2"><Input id="rl-note" name="note" /></Field>
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Lưu quan hệ</SubmitButton></div>
    </form>
  );
}

export function CommitteeForm({ contact, opportunities }: { contact: string; opportunities: Opt[] }) {
  const [state, action] = useActionState(setCommitteeAction, null);
  const ref = useResetOnOk(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" data-testid="committee-form">
      <input type="hidden" name="contact" value={contact} />
      <Field label="Cơ hội *" htmlFor="bc-opp"><Select id="bc-opp" name="opportunity" required defaultValue=""><option value="" disabled>Chọn cơ hội</option>{opportunities.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Vai trò trong Buying Committee *" htmlFor="bc-role"><Select id="bc-role" name="role" defaultValue="unknown">{Object.entries(ROLES).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}</Select></Field>
      <Field label="Mức ảnh hưởng với cơ hội" htmlFor="bc-inf"><Select id="bc-inf" name="influence" defaultValue="unknown">{Object.entries(INFLUENCE).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}</Select></Field>
      <Field label="Nguồn xác minh vai trò" htmlFor="bc-src"><Input id="bc-src" name="source" placeholder="VD: khách xác nhận qua email ngày…" /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="verified" className={cb} />Đã xác minh vai trò này</label>
      <Field label="Ghi chú" htmlFor="bc-note"><Input id="bc-note" name="note" /></Field>
      <div className="sm:col-span-2"><p className="mb-2 text-xs text-muted-foreground">Một người có thể giữ nhiều vai trò trong cùng một cơ hội — lưu lần lượt từng vai trò.</p><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Lưu vai trò</SubmitButton></div>
    </form>
  );
}

export function DocRoleForm({ contact, docs }: { contact: string; docs: Opt[] }) {
  const [state, action] = useActionState(addDocRoleAction, null);
  const ref = useResetOnOk(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" data-testid="docrole-form">
      <input type="hidden" name="contact" value={contact} />
      <Field label="Chứng từ *" htmlFor="dr-doc"><Select id="dr-doc" name="doc" required defaultValue=""><option value="" disabled>Chọn báo giá / hợp đồng</option>{docs.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Vai trò *" htmlFor="dr-role"><Select id="dr-role" name="role" defaultValue="quote_recipient">{Object.entries(DOC_ROLES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Gán vai trò</SubmitButton></div>
    </form>
  );
}

export function ProjectRoleForm({ contact, projects }: { contact: string; projects: Opt[] }) {
  const [state, action] = useActionState(addProjectRoleAction, null);
  const ref = useResetOnOk(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" data-testid="projectrole-form">
      <input type="hidden" name="contact" value={contact} />
      <Field label="Dự án *" htmlFor="pr-prj"><Select id="pr-prj" name="project" required defaultValue=""><option value="" disabled>Chọn dự án</option>{projects.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Vai trò trong dự án *" htmlFor="pr-role"><Input id="pr-role" name="role" required defaultValue="Đầu mối phía khách" maxLength={60} /></Field>
      <Field label="Ghi chú" htmlFor="pr-note" className="sm:col-span-2"><Input id="pr-note" name="note" /></Field>
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Thêm vào dự án</SubmitButton></div>
    </form>
  );
}

export function AffiliationForm({ contact, accounts, others }: { contact: string; accounts: Opt[]; others: Opt[] }) {
  const [state, action] = useActionState(saveAffiliationAction, null);
  const ref = useResetOnOk(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" data-testid="affiliation-form">
      <input type="hidden" name="contact" value={contact} />
      <Field label="Công ty (đã từng công tác) *" htmlFor="af-acc"><Select id="af-acc" name="account" required defaultValue=""><option value="" disabled>Chọn công ty</option>{accounts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Chức danh" htmlFor="af-title"><Input id="af-title" name="title" /></Field>
      <Field label="Phòng ban" htmlFor="af-dept"><Input id="af-dept" name="department" /></Field>
      <Field label="Quản lý trực tiếp" htmlFor="af-mgr"><Select id="af-mgr" name="manager" defaultValue=""><option value="">—</option>{others.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Bắt đầu" htmlFor="af-start"><Input id="af-start" type="date" name="started" /></Field>
      <Field label="Kết thúc" htmlFor="af-end"><Input id="af-end" type="date" name="ended" /></Field>
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Thêm vào lịch sử công tác</SubmitButton></div>
    </form>
  );
}

export function TaskForm({ contact, people }: { contact: string; people: Opt[] }) {
  const [state, action] = useActionState(createContactTaskAction, null);
  const ref = useResetOnOk(state);
  const TT: Opt[] = [["to_do", "Công việc"], ["call", "Gọi điện"], ["email", "Email"], ["meeting", "Cuộc họp"], ["appointment", "Lịch hẹn"], ["visit", "Thăm khách hàng"], ["other", "Khác"]];
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" data-testid="task-form">
      <input type="hidden" name="contact" value={contact} />
      <Field label="Tiêu đề *" htmlFor="tk-title" className="sm:col-span-2"><Input id="tk-title" name="title" required /></Field>
      <Field label="Loại" htmlFor="tk-type"><Select id="tk-type" name="task_type" defaultValue="to_do">{TT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Mức ưu tiên" htmlFor="tk-pri2"><Select id="tk-pri2" name="priority" defaultValue="normal"><option value="low">Thấp</option><option value="normal">Bình thường</option><option value="high">Cao</option><option value="urgent">Khẩn</option></Select></Field>
      <Field label="Thời hạn / giờ hẹn" htmlFor="tk-at"><Input id="tk-at" type="datetime-local" name="scheduled_at" /></Field>
      <Field label="Người thực hiện" htmlFor="tk-as2"><Select id="tk-as2" name="assignee" defaultValue=""><option value="">Tôi</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Nội dung" htmlFor="tk-ct" className="sm:col-span-2"><Textarea id="tk-ct" name="content" rows={2} /></Field>
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Tạo công việc</SubmitButton></div>
    </form>
  );
}

export function OpportunityForm({ contact }: { contact: string }) {
  const [state, action] = useActionState(createContactOpportunityAction, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" data-testid="opp-form">
      <input type="hidden" name="contact" value={contact} />
      <Field label="Tên cơ hội *" htmlFor="op-name" className="sm:col-span-2"><Input id="op-name" name="name" required /></Field>
      <Field label="Giá trị dự kiến (₫)" htmlFor="op-rev"><Input id="op-rev" name="expected_revenue" inputMode="numeric" /></Field>
      <Field label="Ngày dự kiến chốt" htmlFor="op-close"><Input id="op-close" type="date" name="expected_close_date" /></Field>
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang tạo…">Tạo cơ hội</SubmitButton></div>
    </form>
  );
}

export function StatusForm({ contact, status }: { contact: string; status: string }) {
  const [state, action] = useActionState(setStatusAction, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" data-testid="status-form">
      <input type="hidden" name="contact" value={contact} />
      <Field label="Trạng thái mới" htmlFor="st-new"><Select id="st-new" name="status" defaultValue={status}>{STATUSES.filter((s) => s.key !== "archived").map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></Field>
      <Field label="Ghi chú / lý do" htmlFor="st-note"><Input id="st-note" name="note" /></Field>
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Đổi trạng thái</SubmitButton></div>
    </form>
  );
}

export function AssignForm({ contact, owner, people }: { contact: string; owner: string | null; people: Opt[] }) {
  const [state, action] = useActionState(assignOneAction, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3" data-testid="assign-form">
      <input type="hidden" name="contact" value={contact} />
      <Field label="Nhân viên phụ trách mới" htmlFor="as-own" className="min-w-56 flex-1"><Select id="as-own" name="owner" required defaultValue={owner ?? ""}><option value="" disabled>Chọn nhân viên</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <SubmitButton pendingText="Đang lưu…">Giao</SubmitButton>
      <div className="w-full"><FormMessage state={state} /></div>
    </form>
  );
}

type Up = { name: string; pct: number; state: "up" | "ok" | "err"; msg?: string };
/** Tải nhiều tệp (kéo-thả hoặc chọn), có tiến độ từng tệp. Máy chủ kiểm tra phần mở rộng, chữ ký tệp, kích thước và quyền. */
export function FileUploader({ entity, type = "contact", kind: defaultKind = "other", kinds, labels, endpoint = "/lien-he/tep/tai-len" }: { entity: string; type?: "contact" | "account" | "opportunity" | "quote" | "contract" | "order"; kind?: string; kinds?: string[]; labels?: Record<string, string>; endpoint?: string }) {
  const router = useRouter();
  const [items, setItems] = useState<Up[]>([]);
  const [kind, setKind] = useState(defaultKind);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const L = labels ?? FILE_KIND;
  const opts = kinds ?? Object.keys(L).filter((k) => k !== "avatar");
  const upload = (files: File[]) => {
    const base = items.length;
    setItems((l) => [...l, ...files.map((f): Up => ({ name: f.name, pct: 0, state: "up" }))]);
    let done = 0;
    files.forEach((f, i) => {
      const idx = base + i;
      const fd = new FormData(); fd.set("entity", entity); fd.set("type", type); fd.set("kind", kind); fd.set("file", f);
      const xhr = new XMLHttpRequest();
      xhr.open("POST", endpoint);
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) setItems((l) => l.map((x, n) => (n === idx ? { ...x, pct: Math.round((e.loaded / e.total) * 100) } : x))); };
      xhr.onload = () => {
        let r: { ok?: boolean; error?: string } = {};
        try { r = JSON.parse(xhr.responseText); } catch { /* bỏ qua */ }
        setItems((l) => l.map((x, n) => (n === idx ? { ...x, pct: 100, state: r.ok ? "ok" : "err", msg: r.ok ? undefined : r.error ?? "Tải lên thất bại" } : x)));
        if (++done === files.length) router.refresh();
      };
      xhr.onerror = () => { setItems((l) => l.map((x, n) => (n === idx ? { ...x, state: "err", msg: "Lỗi mạng" } : x))); if (++done === files.length) router.refresh(); };
      xhr.send(fd);
    });
  };
  return (
    <div className="flex flex-col gap-3" data-testid="file-uploader">
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm text-muted-foreground" htmlFor="up-kind">Phân loại</label>
        <Select id="up-kind" value={kind} onChange={(e) => setKind(e.target.value)} className="w-56">{opts.map((k) => <option key={k} value={k}>{L[k]}</option>)}</Select>
      </div>
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); const f = [...e.dataTransfer.files]; if (f.length) upload(f); }}
        className={`flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-center text-sm ${over ? "border-primary bg-primary-soft" : "border-input bg-muted/30"}`} data-testid="dropzone">
        <UploadCloud className="size-6 text-muted-foreground" aria-hidden />
        <p>Kéo thả nhiều tệp vào đây hoặc <button type="button" className="font-medium text-primary underline" onClick={() => input.current?.click()}>chọn tệp</button></p>
        <p className="text-xs text-muted-foreground">PDF, ảnh, Word, Excel, PowerPoint, ZIP — tối đa 10 MB/tệp; ảnh đại diện / danh thiếp tối đa 2 MB. Tệp thực thi bị từ chối.</p>
        <input ref={input} type="file" multiple hidden data-testid="file-input" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) upload(f); }} />
      </div>
      {items.length ? (
        <ul className="flex flex-col gap-1.5 text-sm" data-testid="upload-list">{items.map((u, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2"><span className="min-w-0 flex-1 truncate">{u.name}</span>
            {u.state === "up" ? <progress value={u.pct} max={100} className="h-2 w-32" aria-label={`Tiến độ tải ${u.name}`} /> : null}
            {u.state === "ok" ? <span className="text-xs text-emerald-700">Đã tải lên</span> : null}{u.state === "err" ? <span className="text-xs text-red-700" role="alert">{u.msg}</span> : null}</li>))}</ul>
      ) : null}
    </div>
  );
}
