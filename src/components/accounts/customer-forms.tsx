"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/form-message";
import { ACTIVITY_KIND, PRIORITY, SEGMENTS, STAGES, TYPES } from "@/lib/account-ui";
import {
  checkDuplicatesAction, createAccountOpportunityAction, createAccountTaskAction, logActivityAction, saveAccountAction, saveContactAction, saveScoreSettingsAction, saveViewAction,
} from "@/app/(app)/tai-khoan/actions";

type Opt = [string, string];
type Dup = { id: string; code: string; name: string; why: string[] };

/** Tạo / sửa tài khoản. Kiểm tra trùng (mã số thuế, tên, điện thoại, email) khi rời ô nhập; quy tắc chặn nằm ở CSDL. */
export function AccountForm({ id, values = {}, industries, people, sources, canAssign, money, mode }: {
  id?: string; values?: Record<string, unknown>; industries: Opt[]; people: Opt[]; sources: Opt[]; canAssign: boolean; money: boolean; mode: "create" | "edit";
}) {
  const [state, action] = useActionState(saveAccountAction, null);
  const [dups, setDups] = useState<Dup[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  const v = (k: string) => (values[k] === null || values[k] === undefined ? "" : String(values[k]));
  const tags = (k: string) => (Array.isArray(values[k]) ? (values[k] as string[]).join(", ") : "");
  const fields = ["name", "short_name", "type", "segment", "industry_id", "tax_code", "representative", "source_id", "province", "priority", "next_care_date", "employee_count", "annual_revenue",
    "billing_address", "shipping_address", "phones", "emails", "websites", "note", ...(canAssign ? ["owner_id"] : []), ...(money ? ["credit_limit"] : []), ...(mode === "create" ? ["stage"] : [])];

  const check = async () => {
    const f = formRef.current;
    if (!f) return;
    const g = (n: string) => String((f.elements.namedItem(n) as HTMLInputElement | null)?.value ?? "");
    if (!g("name").trim() && !g("tax_code").trim() && !g("phones").trim() && !g("emails").trim()) { setDups([]); return; }
    setDups(await checkDuplicatesAction({ id, name: g("name"), tax_code: g("tax_code"), phones: g("phones"), emails: g("emails") }));
  };

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-5" data-testid="account-form" noValidate>
      <input type="hidden" name="__id" value={id ?? ""} />
      <input type="hidden" name="__fields" value={fields.join(",")} />
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Thông tin doanh nghiệp</legend>
        <Field label="Tên doanh nghiệp *" htmlFor="af-name" className="sm:col-span-2"><Input id="af-name" name="name" required defaultValue={v("name")} onBlur={check} /></Field>
        <Field label="Tên viết tắt" htmlFor="af-short"><Input id="af-short" name="short_name" defaultValue={v("short_name")} /></Field>
        <Field label="Loại tài khoản" htmlFor="af-type"><Select id="af-type" name="type" defaultValue={v("type") || "customer"}>{Object.entries(TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Phân khúc" htmlFor="af-seg"><Select id="af-seg" name="segment" defaultValue={v("segment")}><option value="">—</option>{Object.entries(SEGMENTS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Ngành nghề" htmlFor="af-ind"><Select id="af-ind" name="industry_id" defaultValue={v("industry_id")}><option value="">—</option>{industries.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Mã số thuế" htmlFor="af-tax" hint="10 số hoặc 13 số (10 số-3 số)"><Input id="af-tax" name="tax_code" inputMode="numeric" defaultValue={v("tax_code")} onBlur={check} /></Field>
        <Field label="Người đại diện" htmlFor="af-rep"><Input id="af-rep" name="representative" defaultValue={v("representative")} /></Field>
        <Field label="Số nhân viên" htmlFor="af-emp"><Input id="af-emp" name="employee_count" inputMode="numeric" defaultValue={v("employee_count")} /></Field>
        <Field label="Doanh thu năm (ước tính)" htmlFor="af-rev"><Input id="af-rev" name="annual_revenue" inputMode="numeric" defaultValue={v("annual_revenue")} /></Field>
        <Field label="Nguồn khách hàng" htmlFor="af-src"><Select id="af-src" name="source_id" defaultValue={v("source_id")}><option value="">—</option>{sources.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Khu vực (tỉnh / thành)" htmlFor="af-prov"><Input id="af-prov" name="province" defaultValue={v("province")} /></Field>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Liên hệ</legend>
        <Field label="Điện thoại" htmlFor="af-ph" hint="Nhiều số, cách nhau dấu phẩy"><Input id="af-ph" name="phones" defaultValue={tags("phones")} onBlur={check} /></Field>
        <Field label="Email" htmlFor="af-em" hint="Nhiều email, cách nhau dấu phẩy"><Input id="af-em" name="emails" defaultValue={tags("emails")} onBlur={check} /></Field>
        <Field label="Website" htmlFor="af-web" className="sm:col-span-2"><Input id="af-web" name="websites" defaultValue={tags("websites")} /></Field>
        <Field label="Địa chỉ xuất hóa đơn" htmlFor="af-ba" className="sm:col-span-2"><Input id="af-ba" name="billing_address" defaultValue={v("billing_address")} /></Field>
        <Field label="Địa chỉ giao nhận" htmlFor="af-sa" className="sm:col-span-2"><Input id="af-sa" name="shipping_address" defaultValue={v("shipping_address")} /></Field>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Quản lý</legend>
        {canAssign ? (
          <Field label="Nhân viên phụ trách" htmlFor="af-own"><Select id="af-own" name="owner_id" defaultValue={v("owner_id")}><option value="">Chưa giao</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        ) : null}
        <Field label="Mức độ ưu tiên" htmlFor="af-pri"><Select id="af-pri" name="priority" defaultValue={v("priority") || "normal"}>{Object.entries(PRIORITY).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</Select></Field>
        {mode === "create" ? (
          <Field label="Giai đoạn ban đầu" htmlFor="af-stage"><Select id="af-stage" name="stage" defaultValue="prospect">{STAGES.slice(0, 3).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></Field>
        ) : null}
        <Field label="Ngày cần chăm sóc tiếp theo" htmlFor="af-care"><Input id="af-care" type="date" name="next_care_date" defaultValue={v("next_care_date")} /></Field>
        {money ? <Field label="Hạn mức tín dụng (₫)" htmlFor="af-credit"><Input id="af-credit" name="credit_limit" inputMode="numeric" defaultValue={v("credit_limit")} /></Field> : null}
        <Field label="Ghi chú" htmlFor="af-note" className="sm:col-span-2"><Textarea id="af-note" name="note" rows={3} defaultValue={v("note")} /></Field>
      </fieldset>
      {dups.length ? (
        <Alert tone="warning" data-testid="dup-warning">
          <div className="flex items-start gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <div><p className="font-medium">Có thể trùng với khách hàng đã có:</p>
              <ul className="mt-1 list-disc pl-5">{dups.map((d) => <li key={d.id}><Link className="underline" href={`/tai-khoan/${d.id}`} target="_blank">{d.code} · {d.name}</Link> — {d.why.join(", ")}</li>)}</ul></div></div>
        </Alert>
      ) : null}
      <FormMessage state={state} />
      <div><SubmitButton pendingText="Đang lưu…">{mode === "create" ? "Tạo tài khoản" : "Lưu thay đổi"}</SubmitButton></div>
    </form>
  );
}

export function ActivityForm({ account, contacts }: { account: string; contacts: Opt[] }) {
  const [state, action] = useActionState(logActivityAction, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" data-testid="activity-form">
      <input type="hidden" name="account" value={account} />
      <Field label="Loại tương tác" htmlFor="ac-kind"><Select id="ac-kind" name="kind" defaultValue="call">{Object.entries(ACTIVITY_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Thời điểm (để trống = bây giờ)" htmlFor="ac-at"><Input id="ac-at" type="datetime-local" name="occurred_at" /></Field>
      <Field label="Người liên hệ" htmlFor="ac-ct"><Select id="ac-ct" name="contact" defaultValue=""><option value="">—</option>{contacts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Nội dung *" htmlFor="ac-sum" className="sm:col-span-2"><Textarea id="ac-sum" name="summary" rows={2} required /></Field>
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Ghi nhận tương tác</SubmitButton></div>
    </form>
  );
}

export function ContactForm({ account, contact }: { account: string; contact?: { id: string; first_name: string; last_name: string; job_title: string | null; department: string | null; emails: string[]; phones: string[]; is_primary: boolean; is_decision_maker: boolean } }) {
  const [state, action] = useActionState(saveContactAction, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok && !contact) ref.current?.reset(); }, [state, contact]);
  const k = contact?.id ?? "new";
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" data-testid={contact ? "contact-edit-form" : "contact-form"}>
      <input type="hidden" name="account" value={account} /><input type="hidden" name="id" value={contact?.id ?? ""} />
      <Field label="Họ và tên đệm *" htmlFor={`ct-ln-${k}`}><Input id={`ct-ln-${k}`} name="last_name" required defaultValue={contact?.last_name ?? ""} /></Field>
      <Field label="Tên" htmlFor={`ct-fn-${k}`}><Input id={`ct-fn-${k}`} name="first_name" defaultValue={contact?.first_name ?? ""} /></Field>
      <Field label="Chức vụ" htmlFor={`ct-jt-${k}`}><Input id={`ct-jt-${k}`} name="job_title" defaultValue={contact?.job_title ?? ""} /></Field>
      <Field label="Phòng ban" htmlFor={`ct-dp-${k}`}><Input id={`ct-dp-${k}`} name="department" defaultValue={contact?.department ?? ""} /></Field>
      <Field label="Điện thoại" htmlFor={`ct-ph-${k}`}><Input id={`ct-ph-${k}`} name="phones" defaultValue={contact?.phones.join(", ") ?? ""} /></Field>
      <Field label="Email" htmlFor={`ct-em-${k}`}><Input id={`ct-em-${k}`} name="emails" defaultValue={contact?.emails.join(", ") ?? ""} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_primary" defaultChecked={contact?.is_primary} className="size-4 accent-[var(--primary)]" />Người liên hệ chính</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_decision_maker" defaultChecked={contact?.is_decision_maker} className="size-4 accent-[var(--primary)]" />Người ra quyết định</label>
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">{contact ? "Lưu người liên hệ" : "Thêm người liên hệ"}</SubmitButton></div>
    </form>
  );
}

export function TaskForm({ account, people }: { account: string; people: Opt[] }) {
  const [state, action] = useActionState(createAccountTaskAction, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  const TT: Opt[] = [["to_do", "Công việc"], ["call", "Gọi điện"], ["email", "Email"], ["meeting", "Cuộc họp"], ["appointment", "Lịch hẹn"], ["visit", "Thăm khách hàng"], ["other", "Khác"]];
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" data-testid="task-form">
      <input type="hidden" name="account" value={account} />
      <Field label="Tiêu đề *" htmlFor="tk-title" className="sm:col-span-2"><Input id="tk-title" name="title" required /></Field>
      <Field label="Loại" htmlFor="tk-type"><Select id="tk-type" name="task_type" defaultValue="to_do">{TT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Mức ưu tiên" htmlFor="tk-pri"><Select id="tk-pri" name="priority" defaultValue="normal"><option value="low">Thấp</option><option value="normal">Bình thường</option><option value="high">Cao</option><option value="urgent">Khẩn</option></Select></Field>
      <Field label="Thời hạn / giờ hẹn" htmlFor="tk-at"><Input id="tk-at" type="datetime-local" name="scheduled_at" /></Field>
      <Field label="Người thực hiện" htmlFor="tk-as"><Select id="tk-as" name="assignee" defaultValue=""><option value="">Tôi</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Nội dung" htmlFor="tk-ct" className="sm:col-span-2"><Textarea id="tk-ct" name="content" rows={2} /></Field>
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Tạo công việc</SubmitButton></div>
    </form>
  );
}

export function OpportunityForm({ account }: { account: string }) {
  const [state, action] = useActionState(createAccountOpportunityAction, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" data-testid="opp-form">
      <input type="hidden" name="account" value={account} />
      <Field label="Tên cơ hội *" htmlFor="op-name" className="sm:col-span-2"><Input id="op-name" name="name" required /></Field>
      <Field label="Giá trị dự kiến (₫)" htmlFor="op-rev"><Input id="op-rev" name="expected_revenue" inputMode="numeric" /></Field>
      <Field label="Ngày dự kiến chốt" htmlFor="op-close"><Input id="op-close" type="date" name="expected_close_date" /></Field>
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang tạo…">Tạo cơ hội</SubmitButton></div>
    </form>
  );
}

export function SaveViewForm({ params, canShare }: { params: string; canShare: boolean }) {
  const [state, action] = useActionState(saveViewAction, null);
  return (
    <form action={action} className="flex flex-col gap-2" data-testid="save-view-form">
      <input type="hidden" name="params" value={params} />
      <Input name="name" placeholder="Tên góc nhìn" required maxLength={60} aria-label="Tên góc nhìn" />
      {canShare ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="shared" className="size-4 accent-[var(--primary)]" />Dùng chung cho cả doanh nghiệp</label> : null}
      <FormMessage state={state} />
      <SubmitButton pendingText="Đang lưu…">Lưu góc nhìn hiện tại</SubmitButton>
    </form>
  );
}

export function ScoreSettingsForm({ weights, thresholds, revenueTarget, contractTarget, staleDays }: {
  weights: Record<string, number>; thresholds: Record<string, number>; revenueTarget: number; contractTarget: number; staleDays: number;
}) {
  const [state, action] = useActionState(saveScoreSettingsAction, null);
  const W: [string, string][] = [["revenue", "Doanh thu"], ["frequency", "Tần suất giao dịch"], ["payment", "Lịch sử thanh toán"], ["debt", "Công nợ quá hạn"], ["interaction", "Tương tác gần đây"], ["contract", "Giá trị hợp đồng"], ["renewal", "Khả năng tái ký"]];
  const T: [string, string][] = [["vip", "VIP từ"], ["strategic", "Chiến lược từ"], ["high_potential", "Tiềm năng cao từ"], ["normal", "Bình thường từ"], ["needs_care", "Cần chăm sóc từ (dưới ngưỡng này = Nguy cơ rời bỏ)"]];
  return (
    <form action={action} className="flex flex-col gap-6" data-testid="score-settings-form">
      <fieldset className="grid gap-3 sm:grid-cols-3"><legend className="mb-2 text-sm font-semibold">Trọng số (0–100)</legend>
        {W.map(([k, l]) => <Field key={k} label={l} htmlFor={`w_${k}`}><Input id={`w_${k}`} name={`w_${k}`} inputMode="numeric" defaultValue={weights[k] ?? 0} /></Field>)}
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-3"><legend className="mb-2 text-sm font-semibold">Ngưỡng điểm (giảm dần)</legend>
        {T.map(([k, l]) => <Field key={k} label={l} htmlFor={`t_${k}`}><Input id={`t_${k}`} name={`t_${k}`} inputMode="numeric" defaultValue={thresholds[k] ?? 0} /></Field>)}
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-3"><legend className="mb-2 text-sm font-semibold">Mục tiêu và chu kỳ</legend>
        <Field label="Doanh thu đạt điểm tối đa (₫)" htmlFor="revenue_target"><Input id="revenue_target" name="revenue_target" inputMode="numeric" defaultValue={revenueTarget} /></Field>
        <Field label="Giá trị hợp đồng đạt điểm tối đa (₫)" htmlFor="contract_target"><Input id="contract_target" name="contract_target" inputMode="numeric" defaultValue={contractTarget} /></Field>
        <Field label="Số ngày không tương tác = chưa chăm sóc" htmlFor="stale_days"><Input id="stale_days" name="stale_days" inputMode="numeric" defaultValue={staleDays} /></Field>
      </fieldset>
      <FormMessage state={state} />
      <div><SubmitButton pendingText="Đang lưu…">Lưu cấu hình</SubmitButton></div>
    </form>
  );
}
