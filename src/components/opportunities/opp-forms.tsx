"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/form-message";
import { ACTIVITY_LABEL, APPROVAL_KIND, COST_CATEGORY, LOST_REASONS, MEMBER_ROLES, OPP_PRIORITY, OPP_TYPES, RISK_LEVEL, FORECAST_CAT, vnd, type StageOpt } from "@/lib/opp-ui";
import { setCommitteeAction } from "@/app/(app)/lien-he/actions";
import { ROLES, INFLUENCE } from "@/lib/contact-ui";
import {
  addChecklistAction, assignOneOppAction, changeStageFormAction, closeOppAction, convertProjectAction, createOppTaskAction, logOppActivityAction, requestApprovalAction, saveCompetitorAction, saveCostAction, saveLineAction,
  saveMemberAction, saveOppAction,
} from "@/app/(app)/co-hoi/actions";

type Opt = [string, string];
const cb = "size-4 accent-[var(--primary)]";
function useReset(state: { ok?: boolean } | null) { const ref = useRef<HTMLFormElement>(null); useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]); return ref; }

/** Tạo / sửa cơ hội: mọi quy tắc (khách hàng, người liên hệ, xác suất, ngày, khóa phiên bản) kiểm tra ở CSDL. */
export function OppForm({ id, values = {}, accounts, contacts, people, sources, priceBooks, pipelines, canAssign, mode, version, defaultAccount }: {
  id?: string; values?: Record<string, unknown>; accounts: Opt[]; contacts: Opt[]; people: Opt[]; sources: Opt[]; priceBooks: Opt[]; pipelines: Opt[]; canAssign: boolean; mode: "create" | "edit"; version?: number; defaultAccount?: string;
}) {
  const [state, action] = useActionState(saveOppAction, null);
  const v = (k: string) => (values[k] === null || values[k] === undefined ? "" : String(values[k]));
  const fields = ["name", "contact_id", "price_book_id", "opp_type", "source_id", "priority", "expected_close_date", "next_step", "next_step_date", "forecast", "probability", "current_situation", "needs", "solution", "goal", "problem", "scope", "duration_note",
    "commercial_terms", "payment_terms", "manager_note", "budget_amount", "budget_verified", "need_verified", ...(canAssign ? ["owner_id"] : []), ...(mode === "create" ? ["account_id", "pipeline_id"] : [])];
  return (
    <form action={action} className="flex flex-col gap-5" data-testid="opp-form" noValidate>
      <input type="hidden" name="__id" value={id ?? ""} /><input type="hidden" name="__fields" value={fields.join(",")} />{version !== undefined ? <input type="hidden" name="__version" value={version} /> : null}
      <fieldset className="grid gap-4 sm:grid-cols-2"><legend className="mb-2 text-sm font-semibold">Thông tin cơ hội</legend>
        <Field label="Tên cơ hội *" htmlFor="of-name" className="sm:col-span-2"><Input id="of-name" name="name" required defaultValue={v("name")} /></Field>
        {mode === "create" ? <Field label="Khách hàng *" htmlFor="of-acc"><Select id="of-acc" name="account_id" required defaultValue={defaultAccount ?? ""}><option value="" disabled>Chọn khách hàng</option>{accounts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field> : null}
        <Field label="Người liên hệ chính" htmlFor="of-con"><Select id="of-con" name="contact_id" defaultValue={v("contact_id")}><option value="">—</option>{contacts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        {mode === "create" && pipelines.length > 1 ? <Field label="Quy trình bán hàng" htmlFor="of-pipe"><Select id="of-pipe" name="pipeline_id" defaultValue="">{pipelines.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field> : null}
        <Field label="Loại cơ hội" htmlFor="of-type"><Select id="of-type" name="opp_type" defaultValue={v("opp_type") || "new_business"}>{Object.entries(OPP_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Nguồn cơ hội" htmlFor="of-src"><Select id="of-src" name="source_id" defaultValue={v("source_id")}><option value="">—</option>{sources.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        {canAssign ? <Field label="Nhân viên phụ trách" htmlFor="of-own"><Select id="of-own" name="owner_id" defaultValue={v("owner_id")}><option value="">Chưa giao</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field> : null}
        <Field label="Mức ưu tiên" htmlFor="of-pri"><Select id="of-pri" name="priority" defaultValue={v("priority") || "normal"}>{Object.entries(OPP_PRIORITY).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}</Select></Field>
        <Field label="Bảng giá" htmlFor="of-pb" hint="Giá sản phẩm lấy theo bảng giá này"><Select id="of-pb" name="price_book_id" defaultValue={v("price_book_id")}><option value="">—</option>{priceBooks.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Ngày dự kiến chốt" htmlFor="of-close"><Input id="of-close" type="date" name="expected_close_date" defaultValue={v("expected_close_date")} /></Field>
        <Field label="Xác suất thành công (%)" htmlFor="of-prob" hint="Mặc định theo giai đoạn; từ 0 đến 100"><Input id="of-prob" name="probability" inputMode="decimal" defaultValue={mode === "edit" ? v("win_probability") : ""} /></Field>
        <Field label="Forecast Category" htmlFor="of-fc"><Select id="of-fc" name="forecast" defaultValue={mode === "edit" && v("forecast") !== "closed" ? v("forecast") : ""}><option value="">Theo giai đoạn</option>{["pipeline", "best_case", "commit", "omitted"].map((k) => <option key={k} value={k}>{FORECAST_CAT[k]?.label}</option>)}</Select></Field>
        <Field label="Bước hành động tiếp theo" htmlFor="of-next"><Input id="of-next" name="next_step" defaultValue={v("next_step")} /></Field>
        <Field label="Ngày thực hiện bước tiếp theo" htmlFor="of-nextd"><Input id="of-nextd" type="date" name="next_step_date" defaultValue={v("next_step_date")} /></Field>
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-2"><legend className="mb-2 text-sm font-semibold">Nhu cầu và phạm vi</legend>
        <Field label="Mục tiêu của khách hàng" htmlFor="of-goal"><Textarea id="of-goal" name="goal" rows={2} defaultValue={v("goal")} /></Field>
        <Field label="Nhu cầu của khách hàng" htmlFor="of-needs"><Textarea id="of-needs" name="needs" rows={2} defaultValue={v("needs")} /></Field>
        <Field label="Vấn đề cần giải quyết" htmlFor="of-prob2"><Textarea id="of-prob2" name="problem" rows={2} defaultValue={v("problem")} /></Field>
        <Field label="Hiện trạng của khách" htmlFor="of-sit"><Textarea id="of-sit" name="current_situation" rows={2} defaultValue={v("current_situation")} /></Field>
        <Field label="Phạm vi dịch vụ" htmlFor="of-scope"><Textarea id="of-scope" name="scope" rows={2} defaultValue={v("scope")} /></Field>
        <Field label="Giải pháp đề xuất" htmlFor="of-sol"><Textarea id="of-sol" name="solution" rows={2} defaultValue={v("solution")} /></Field>
        <Field label="Thời gian thực hiện" htmlFor="of-dur"><Input id="of-dur" name="duration_note" defaultValue={v("duration_note")} /></Field>
        <Field label="Ngân sách khách hàng (₫)" htmlFor="of-bud"><Input id="of-bud" name="budget_amount" inputMode="numeric" defaultValue={v("budget_amount")} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="budget_verified" defaultChecked={values.budget_verified === true} className={cb} />Ngân sách đã được xác minh</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="need_verified" defaultChecked={values.need_verified === true} className={cb} />Nhu cầu đã được xác minh</label>
        <Field label="Điều kiện thương mại" htmlFor="of-terms"><Textarea id="of-terms" name="commercial_terms" rows={2} defaultValue={v("commercial_terms")} /></Field>
        <Field label="Điều khoản thanh toán" htmlFor="of-pay" hint="Đổi sau khi đã phê duyệt sẽ phải phê duyệt lại"><Textarea id="of-pay" name="payment_terms" rows={2} defaultValue={v("payment_terms")} /></Field>
        <Field label="Ghi chú quản lý" htmlFor="of-mgr" className="sm:col-span-2" hint="Chỉ quản lý sửa được"><Textarea id="of-mgr" name="manager_note" rows={2} defaultValue={v("manager_note")} /></Field>
      </fieldset>
      <FormMessage state={state} />
      <div><SubmitButton pendingText="Đang lưu…">{mode === "create" ? "Tạo cơ hội" : "Lưu thay đổi"}</SubmitButton></div>
    </form>
  );
}

/** Đổi giai đoạn (giai đoạn mở / tạm hoãn): hiện sẵn điều kiện chưa đạt của từng giai đoạn; backend kiểm tra lại khi lưu. */
export function StageChangeForm({ id, version, stages, currentId }: { id: string; version: number; stages: StageOpt[]; currentId: string }) {
  const [state, action] = useActionState(changeStageFormAction, null);
  const [pick, setPick] = useState("");
  const targets = stages.filter((s) => s.id !== currentId && (s.kind === "open" || s.kind === "hold"));
  const sel = targets.find((s) => s.id === pick);
  return (
    <form action={action} className="flex flex-col gap-3" data-testid="stage-form">
      <input type="hidden" name="id" value={id} /><input type="hidden" name="version" value={version} />
      <Field label="Giai đoạn mới" htmlFor="sc-stage"><Select id="sc-stage" name="stage" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Chọn giai đoạn…</option>{targets.map((s) => <option key={s.id} value={s.id}>{s.name}{s.blockers.length ? " (chưa đủ điều kiện)" : ""}</option>)}</Select></Field>
      {sel?.blockers.length ? <Alert tone="warning" data-testid="stage-blockers"><p className="font-medium">Chưa thể chuyển sang “{sel.name}”:</p><ul className="mt-1 list-disc pl-5 text-sm">{sel.blockers.map((b) => <li key={b}>{b}</li>)}</ul></Alert> : null}
      <Field label="Ghi chú" htmlFor="sc-note"><Input id="sc-note" name="note" /></Field>
      <FormMessage state={state} />
      <div><SubmitButton pendingText="Đang chuyển…" disabled={!pick}>Đổi giai đoạn</SubmitButton></div>
    </form>
  );
}

/** Đánh dấu thắng / thua: bắt buộc ghi nhận thông tin win/loss. */
export function CloseForm({ id, version, kind, stageId, value, quotes, blockers }: { id: string; version: number; kind: "won" | "lost"; stageId: string; value: number; quotes: Opt[]; blockers: string[] }) {
  const [state, action] = useActionState(closeOppAction, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" data-testid={`close-${kind}-form`}>
      <input type="hidden" name="id" value={id} /><input type="hidden" name="stage" value={stageId} /><input type="hidden" name="kind" value={kind} /><input type="hidden" name="version" value={version} />
      {blockers.length ? <Alert tone="warning" className="sm:col-span-2" data-testid="close-blockers"><p className="font-medium">Chưa đủ điều kiện:</p><ul className="mt-1 list-disc pl-5 text-sm">{blockers.map((b) => <li key={b}>{b}</li>)}</ul></Alert> : null}
      {kind === "won" ? (<>
        <Field label="Lý do thắng *" htmlFor="cw-reason" className="sm:col-span-2"><Textarea id="cw-reason" name="reason" rows={2} required /></Field>
        <Field label="Giá trị đã thống nhất (₫)" htmlFor="cw-val" hint={`Để trống = giá trị cơ hội (${vnd(value)})`}><Input id="cw-val" name="agreed_value" inputMode="numeric" /></Field>
        <Field label="Báo giá được chấp nhận" htmlFor="cw-q"><Select id="cw-q" name="quote_id" defaultValue=""><option value="">Báo giá mới nhất được chấp nhận</option>{quotes.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Đối thủ liên quan" htmlFor="cw-comp"><Input id="cw-comp" name="competitor" /></Field>
        <Field label="Bước bàn giao tiếp theo *" htmlFor="cw-hand"><Input id="cw-hand" name="handover" required placeholder="VD: Họp khởi động dự án ngày…" /></Field>
        <Field label="Ghi chú" htmlFor="cw-note" className="sm:col-span-2"><Input id="cw-note" name="note" /></Field>
      </>) : (<>
        <Field label="Lý do thua *" htmlFor="cl-code"><Select id="cl-code" name="code" defaultValue="price">{Object.entries(LOST_REASONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Đối thủ đã thắng (nếu có)" htmlFor="cl-comp"><Input id="cl-comp" name="competitor" /></Field>
        <Field label="Ghi chú chi tiết" htmlFor="cl-note" className="sm:col-span-2" hint="Bắt buộc khi chọn “Lý do khác”. Tài liệu bằng chứng tải ở tab Hồ sơ & tài liệu."><Textarea id="cl-note" name="note" rows={2} /></Field>
      </>)}
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">{kind === "won" ? "Xác nhận thắng" : "Xác nhận thua"}</SubmitButton></div>
    </form>
  );
}

export function LineForm({ opp, products, line, canDiscount, canCost }: {
  opp: string; products: Opt[]; line?: { id: string; product_id: string | null; description: string; unit: string | null; quantity: number; unit_price: number; discount_percent: number; fee_percent: number; tax_percent: number; unit_cost: number; note: string | null; is_optional: boolean; recurring: boolean };
  canDiscount: boolean; canCost: boolean;
}) {
  const [state, action] = useActionState(saveLineAction, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok && !line) ref.current?.reset(); }, [state, line]);
  const k = line?.id ?? "new";
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-3" data-testid={line ? "line-edit-form" : "line-form"}>
      <input type="hidden" name="opp" value={opp} /><input type="hidden" name="id" value={line?.id ?? ""} />
      <Field label="Sản phẩm / dịch vụ" htmlFor={`ln-p-${k}`} className="sm:col-span-2"><Select id={`ln-p-${k}`} name="product_id" defaultValue={line?.product_id ?? ""}><option value="">Nhập tay (không theo danh mục)</option>{products.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</Select></Field>
      <Field label="Nội dung" htmlFor={`ln-d-${k}`} hint="Để trống nếu chọn sản phẩm"><Input id={`ln-d-${k}`} name="description" defaultValue={line?.description ?? ""} /></Field>
      <Field label="Số lượng" htmlFor={`ln-q-${k}`}><Input id={`ln-q-${k}`} name="quantity" inputMode="decimal" defaultValue={line?.quantity ?? 1} /></Field>
      <Field label="Đơn giá (₫)" htmlFor={`ln-u-${k}`} hint="Để trống = giá theo bảng giá"><Input id={`ln-u-${k}`} name="unit_price" inputMode="decimal" defaultValue={line?.unit_price ?? ""} /></Field>
      <Field label="Đơn vị tính" htmlFor={`ln-un-${k}`}><Input id={`ln-un-${k}`} name="unit" defaultValue={line?.unit ?? ""} /></Field>
      <Field label="Chiết khấu (%)" htmlFor={`ln-c-${k}`} hint={canDiscount ? undefined : "Cần quyền thay đổi chiết khấu"}><Input id={`ln-c-${k}`} name="discount_percent" inputMode="decimal" defaultValue={line?.discount_percent ?? 0} disabled={!canDiscount} /></Field>
      <Field label="Phí (%)" htmlFor={`ln-f-${k}`}><Input id={`ln-f-${k}`} name="fee_percent" inputMode="decimal" defaultValue={line?.fee_percent ?? ""} /></Field>
      <Field label="Thuế (%)" htmlFor={`ln-t-${k}`}><Input id={`ln-t-${k}`} name="tax_percent" inputMode="decimal" defaultValue={line?.tax_percent ?? ""} /></Field>
      {canCost ? <Field label="Giá vốn / đơn vị (₫)" htmlFor={`ln-co-${k}`}><Input id={`ln-co-${k}`} name="unit_cost" inputMode="decimal" defaultValue={line?.unit_cost ?? 0} /></Field> : null}
      <Field label="Ghi chú" htmlFor={`ln-n-${k}`} className={canCost ? "" : "sm:col-span-2"}><Input id={`ln-n-${k}`} name="note" defaultValue={line?.note ?? ""} /></Field>
      <div className="flex flex-wrap items-center gap-4 text-sm sm:col-span-3">
        <label className="flex items-center gap-1.5"><input type="checkbox" name="is_optional" defaultChecked={line?.is_optional} className={cb} />Sản phẩm tùy chọn (không tính vào giá trị)</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" name="recurring" defaultChecked={line?.recurring} className={cb} />Dịch vụ định kỳ</label>
      </div>
      <div className="sm:col-span-3"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">{line ? "Lưu dòng" : "Thêm dòng"}</SubmitButton></div>
    </form>
  );
}

export function CostForm({ opp }: { opp: string }) {
  const [state, action] = useActionState(saveCostAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-4" data-testid="cost-form"><input type="hidden" name="opp" value={opp} />
      <Field label="Nhóm chi phí" htmlFor="cs-cat"><Select id="cs-cat" name="category" defaultValue="production">{Object.entries(COST_CATEGORY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Loại" htmlFor="cs-basis"><Select id="cs-basis" name="basis" defaultValue="estimate"><option value="estimate">Dự toán</option><option value="actual">Thực tế</option></Select></Field>
      <Field label="Số tiền (₫) *" htmlFor="cs-amt"><Input id="cs-amt" name="amount" inputMode="numeric" required /></Field>
      <Field label="Ghi chú" htmlFor="cs-note"><Input id="cs-note" name="note" /></Field>
      <div className="sm:col-span-4"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Thêm chi phí</SubmitButton></div></form>
  );
}
export function MemberForm({ opp, people }: { opp: string; people: Opt[] }) {
  const [state, action] = useActionState(saveMemberAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-3" data-testid="member-form"><input type="hidden" name="opp" value={opp} />
      <Field label="Thành viên *" htmlFor="mb-u"><Select id="mb-u" name="user" required defaultValue=""><option value="" disabled>Chọn nhân viên</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Vai trò *" htmlFor="mb-r"><Select id="mb-r" name="role" defaultValue="sales">{Object.entries(MEMBER_ROLES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Trách nhiệm" htmlFor="mb-t"><Input id="mb-t" name="responsibility" /></Field>
      <div className="sm:col-span-3"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Thêm vào Deal Room</SubmitButton></div></form>
  );
}
export function CompetitorForm({ opp, accounts, c }: { opp: string; accounts: Opt[]; c?: { id: string; name: string; account_id: string | null; product: string | null; verified_price: number | null; strengths: string | null; weaknesses: string | null; our_advantage: string | null; risk_level: string; customer_feedback: string | null; source: string; strategy: string | null } }) {
  const [state, action] = useActionState(saveCompetitorAction, null); const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok && !c) ref.current?.reset(); }, [state, c]);
  const k = c?.id ?? "new";
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" data-testid={c ? "competitor-edit-form" : "competitor-form"}><input type="hidden" name="opp" value={opp} /><input type="hidden" name="id" value={c?.id ?? ""} />
      <Field label="Tên đối thủ *" htmlFor={`cp-n-${k}`}><Input id={`cp-n-${k}`} name="name" required defaultValue={c?.name ?? ""} /></Field>
      <Field label="Tài khoản đối thủ trong CRM" htmlFor={`cp-a-${k}`}><Select id={`cp-a-${k}`} name="account_id" defaultValue={c?.account_id ?? ""}><option value="">—</option>{accounts.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</Select></Field>
      <Field label="Sản phẩm cạnh tranh" htmlFor={`cp-p-${k}`}><Input id={`cp-p-${k}`} name="product" defaultValue={c?.product ?? ""} /></Field>
      <Field label="Mức giá đã xác minh (₫)" htmlFor={`cp-v-${k}`}><Input id={`cp-v-${k}`} name="verified_price" inputMode="numeric" defaultValue={c?.verified_price ?? ""} /></Field>
      <Field label="Điểm mạnh" htmlFor={`cp-s-${k}`}><Textarea id={`cp-s-${k}`} name="strengths" rows={2} defaultValue={c?.strengths ?? ""} /></Field>
      <Field label="Điểm yếu" htmlFor={`cp-w-${k}`}><Textarea id={`cp-w-${k}`} name="weaknesses" rows={2} defaultValue={c?.weaknesses ?? ""} /></Field>
      <Field label="Lợi thế của doanh nghiệp" htmlFor={`cp-o-${k}`}><Textarea id={`cp-o-${k}`} name="our_advantage" rows={2} defaultValue={c?.our_advantage ?? ""} /></Field>
      <Field label="Phản hồi của khách hàng" htmlFor={`cp-f-${k}`}><Textarea id={`cp-f-${k}`} name="customer_feedback" rows={2} defaultValue={c?.customer_feedback ?? ""} /></Field>
      <Field label="Rủi ro cạnh tranh" htmlFor={`cp-r-${k}`}><Select id={`cp-r-${k}`} name="risk_level" defaultValue={c?.risk_level ?? "medium"}>{Object.entries(RISK_LEVEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
      <Field label="Nguồn thông tin *" htmlFor={`cp-src-${k}`} hint="Bắt buộc — không lưu thông tin không có căn cứ"><Input id={`cp-src-${k}`} name="source" required defaultValue={c?.source ?? ""} /></Field>
      <Field label="Chiến lược xử lý" htmlFor={`cp-st-${k}`} className="sm:col-span-2"><Textarea id={`cp-st-${k}`} name="strategy" rows={2} defaultValue={c?.strategy ?? ""} /></Field>
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">{c ? "Lưu đối thủ" : "Thêm đối thủ"}</SubmitButton></div></form>
  );
}
export function ChecklistForm({ opp, canRequire }: { opp: string; canRequire: boolean }) {
  const [state, action] = useActionState(addChecklistAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="flex flex-wrap items-end gap-3" data-testid="checklist-form"><input type="hidden" name="opp" value={opp} />
      <Field label="Mục checklist mới" htmlFor="ck-l" className="min-w-64 flex-1"><Input id="ck-l" name="label" required /></Field>
      {canRequire ? <label className="flex items-center gap-1.5 pb-2 text-sm"><input type="checkbox" name="required" className={cb} />Bắt buộc</label> : null}
      <SubmitButton pendingText="Đang lưu…">Thêm</SubmitButton><div className="w-full"><FormMessage state={state} /></div></form>
  );
}
export function ApprovalForm({ opp, needs }: { opp: string; needs: string[] }) {
  const [state, action] = useActionState(requestApprovalAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-3" data-testid="approval-form"><input type="hidden" name="opp" value={opp} />
      <Field label="Loại phê duyệt *" htmlFor="ap-k"><Select id="ap-k" name="kind" defaultValue={needs[0] ?? "discount"}>{Object.entries(APPROVAL_KIND).map(([k, l]) => <option key={k} value={k}>{l}{needs.includes(k) ? " (đang cần)" : ""}</option>)}</Select></Field>
      <Field label="Lý do / giải trình" htmlFor="ap-r" className="sm:col-span-2"><Input id="ap-r" name="reason" /></Field>
      <div className="sm:col-span-3"><FormMessage state={state} /><SubmitButton pendingText="Đang gửi…">Gửi yêu cầu phê duyệt</SubmitButton></div></form>
  );
}
export function OppActivityForm({ opp }: { opp: string }) {
  const [state, action] = useActionState(logOppActivityAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" data-testid="activity-form"><input type="hidden" name="opp" value={opp} />
      <Field label="Loại" htmlFor="oa-k"><Select id="oa-k" name="kind" defaultValue="call">{Object.entries(ACTIVITY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Thời điểm (để trống = bây giờ)" htmlFor="oa-at"><Input id="oa-at" type="datetime-local" name="occurred_at" /></Field>
      <Field label="Chiều" htmlFor="oa-d"><Select id="oa-d" name="direction" defaultValue=""><option value="">—</option><option value="outbound">Chúng ta liên hệ (đi)</option><option value="inbound">Khách liên hệ (đến)</option></Select></Field>
      <Field label="Kết quả" htmlFor="oa-r"><Select id="oa-r" name="result" defaultValue=""><option value="">—</option><option value="responded">Đã phản hồi</option><option value="no_answer">Không phản hồi</option><option value="positive">Tích cực</option><option value="neutral">Trung lập</option><option value="negative">Tiêu cực</option><option value="follow_up">Cần theo dõi</option></Select></Field>
      <Field label="Nội dung *" htmlFor="oa-s" className="sm:col-span-2"><Textarea id="oa-s" name="summary" rows={2} required /></Field>
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Ghi nhận tương tác</SubmitButton></div></form>
  );
}
export function OppTaskForm({ opp, people }: { opp: string; people: Opt[] }) {
  const [state, action] = useActionState(createOppTaskAction, null); const ref = useReset(state);
  const TT: Opt[] = [["call", "Lịch gọi điện"], ["meeting", "Lịch gặp khách hàng"], ["appointment", "Lịch hẹn"], ["visit", "Khảo sát / thăm khách"], ["email", "Gửi báo giá / email"], ["to_do", "Công việc chuẩn bị"], ["other", "Khác"]];
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" data-testid="task-form"><input type="hidden" name="opp" value={opp} />
      <Field label="Tiêu đề *" htmlFor="ot-t" className="sm:col-span-2"><Input id="ot-t" name="title" required /></Field>
      <Field label="Loại" htmlFor="ot-ty"><Select id="ot-ty" name="task_type" defaultValue="to_do">{TT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Mức ưu tiên" htmlFor="ot-p"><Select id="ot-p" name="priority" defaultValue="normal"><option value="low">Thấp</option><option value="normal">Bình thường</option><option value="high">Cao</option><option value="urgent">Khẩn</option></Select></Field>
      <Field label="Thời hạn / giờ hẹn" htmlFor="ot-at"><Input id="ot-at" type="datetime-local" name="scheduled_at" /></Field>
      <Field label="Người thực hiện" htmlFor="ot-as"><Select id="ot-as" name="assignee" defaultValue=""><option value="">Tôi</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Nội dung" htmlFor="ot-c" className="sm:col-span-2"><Textarea id="ot-c" name="content" rows={2} /></Field>
      <div className="sm:col-span-2"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Tạo công việc / lịch hẹn</SubmitButton></div></form>
  );
}
export function OppAssignForm({ opp, owner, people }: { opp: string; owner: string | null; people: Opt[] }) {
  const [state, action] = useActionState(assignOneOppAction, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3" data-testid="assign-form"><input type="hidden" name="opp" value={opp} />
      <Field label="Nhân viên phụ trách mới" htmlFor="oas-o" className="min-w-56 flex-1"><Select id="oas-o" name="owner" required defaultValue={owner ?? ""}><option value="" disabled>Chọn nhân viên</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <SubmitButton pendingText="Đang lưu…">Chuyển người phụ trách</SubmitButton><div className="w-full"><FormMessage state={state} /></div></form>
  );
}
export function ConvertForm({ opp, suggested, managers }: { opp: string; suggested: { name: string; start: string | null; end: string | null; budget: number; manager_id: string | null; tasks: string[]; scope: string | null; template: string }; managers: Opt[] }) {
  const [state, action] = useActionState(convertProjectAction, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2" data-testid="convert-form"><input type="hidden" name="opp" value={opp} />
      <Field label="Tên dự án" htmlFor="cv-n" className="sm:col-span-2"><Input id="cv-n" name="name" defaultValue={suggested.name} /></Field>
      <Field label="Project Manager" htmlFor="cv-m"><Select id="cv-m" name="manager" defaultValue={suggested.manager_id ?? ""}>{managers.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Ngân sách / giá trị hợp đồng" htmlFor="cv-b"><p id="cv-b" className="flex h-10 items-center text-sm font-medium">{vnd(suggested.budget)}</p></Field>
      <Field label="Bắt đầu" htmlFor="cv-s"><Input id="cv-s" type="date" name="start" defaultValue={suggested.start ?? ""} /></Field><Field label="Kết thúc" htmlFor="cv-e"><Input id="cv-e" type="date" name="end" defaultValue={suggested.end ?? ""} /></Field>
      <Field label="Phạm vi công việc" htmlFor="cv-d" className="sm:col-span-2"><Textarea id="cv-d" name="description" rows={2} defaultValue={suggested.scope ?? ""} /></Field>
      <fieldset className="sm:col-span-2"><legend className="mb-1 text-sm font-medium">Mốc thanh toán (tổng phải bằng giá trị hợp đồng; để trống = một mốc nghiệm thu 100%)</legend>
        <div className="grid gap-2 sm:grid-cols-3">{[0, 1, 2].map((i) => (<div key={i} className="contents"><Input name={`ms_name_${i}`} placeholder={`Mốc ${i + 1}`} aria-label={`Tên mốc ${i + 1}`} /><Input name={`ms_amount_${i}`} inputMode="numeric" placeholder="Số tiền" aria-label={`Số tiền mốc ${i + 1}`} /><Input name={`ms_due_${i}`} type="date" aria-label={`Hạn mốc ${i + 1}`} /></div>))}</div></fieldset>
      <Field label={`Việc khởi tạo từ mẫu (${suggested.template === "video" ? "mẫu sản xuất video" : "mỗi dòng một việc"})`} htmlFor="cv-t" className="sm:col-span-2"><Textarea id="cv-t" name="tasks" rows={5} defaultValue={suggested.tasks.join("\n")} /></Field>
      <div className="sm:col-span-2"><p className="mb-2 text-xs text-muted-foreground">Xem lại thông tin trước khi tạo. Một hợp đồng chỉ tạo được một dự án; xử lý lại sẽ không tạo trùng.</p><FormMessage state={state} /><SubmitButton pendingText="Đang tạo…">Xác nhận tạo dự án</SubmitButton></div></form>
  );
}

/** Thêm / cập nhật vai trò trong Buying Committee ngay từ cơ hội (cùng dữ liệu với Contact 360; không suy diễn vai trò từ chức danh). */
export function CommitteeAddForm({ opp, contacts }: { opp: string; contacts: Opt[] }) {
  const [state, action] = useActionState(setCommitteeAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-3" data-testid="committee-form"><input type="hidden" name="opportunity" value={opp} />
      <Field label="Liên hệ *" htmlFor="cm-c"><Select id="cm-c" name="contact" required defaultValue=""><option value="" disabled>Chọn liên hệ</option>{contacts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Vai trò *" htmlFor="cm-r"><Select id="cm-r" name="role" defaultValue="decision_maker">{Object.entries(ROLES).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}</Select></Field>
      <Field label="Mức ảnh hưởng" htmlFor="cm-i"><Select id="cm-i" name="influence" defaultValue="unknown">{Object.entries(INFLUENCE).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}</Select></Field>
      <Field label="Nguồn xác minh" htmlFor="cm-s" className="sm:col-span-2"><Input id="cm-s" name="source" placeholder="VD: khách xác nhận qua email ngày…" /></Field>
      <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="verified" className={cb} />Đã xác minh vai trò</label>
      <div className="sm:col-span-3"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Lưu vai trò</SubmitButton></div></form>
  );
}
