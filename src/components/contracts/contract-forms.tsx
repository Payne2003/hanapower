"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/form-message";
import { ACCEPT_SCOPE, AMEND_KIND, LIFE_ACTION, OBLIGATION_KIND, PAY_STATUS, SIGN_METHOD } from "@/lib/contract-ui";
import { applyTemplateAction, decideAmendmentAction, decideContractAction, legalReviewAction, lifecycleAction, recordAcceptanceAction, recordSignatureAction, saveAmendmentAction, saveObligationAction, updatePaymentAction } from "@/app/(app)/hop-dong/actions";

function useReset(state: { ok?: boolean } | null) { const ref = useRef<HTMLFormElement>(null); useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]); return ref; }
type Opt = [string, string];

export function DecideForm({ id, step }: { id: string; step: string | null }) {
  const [state, action] = useActionState(decideContractAction, null); const ref = useReset(state); const dec = useRef<HTMLInputElement>(null);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-2" data-testid="decide-form"><input type="hidden" name="id" value={id} /><input ref={dec} type="hidden" name="decision" defaultValue="" />
      <p className="text-sm">Đang chờ bạn duyệt bước <strong>{step ?? ""}</strong>.</p>
      <Field label="Ý kiến (bắt buộc khi từ chối)" htmlFor={`dc-${id}`}><Textarea id={`dc-${id}`} name="comment" rows={2} /></Field>
      <div className="flex flex-wrap gap-2"><SubmitButton onClick={() => { if (dec.current) dec.current.value = "approve"; }} pendingText="Đang duyệt…">Phê duyệt</SubmitButton><SubmitButton onClick={() => { if (dec.current) dec.current.value = "reject"; }} variant="destructive" pendingText="Đang xử lý…">Từ chối (trả về soạn thảo)</SubmitButton></div>
      <FormMessage state={state} />
    </form>
  );
}

export function LegalReviewForm({ id }: { id: string }) {
  const [state, action] = useActionState(legalReviewAction, null); const ref = useReset(state); const ok = useRef<HTMLInputElement>(null);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-2" data-testid="legal-form"><input type="hidden" name="id" value={id} /><input ref={ok} type="hidden" name="ok" defaultValue="" />
      <Field label="Ý kiến pháp chế (bắt buộc khi yêu cầu chỉnh sửa)" htmlFor={`lg-${id}`}><Textarea id={`lg-${id}`} name="note" rows={2} /></Field>
      <div className="flex flex-wrap gap-2"><SubmitButton onClick={() => { if (ok.current) ok.current.value = "yes"; }} pendingText="Đang lưu…">Xác nhận đã kiểm tra</SubmitButton><SubmitButton onClick={() => { if (ok.current) ok.current.value = "no"; }} variant="outline" pendingText="Đang lưu…">Yêu cầu chỉnh sửa</SubmitButton></div>
      <FormMessage state={state} />
    </form>
  );
}

export function SignatureForm({ id, files }: { id: string; files: Opt[] }) {
  const [state, action] = useActionState(recordSignatureAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-3" data-testid="signature-form"><input type="hidden" name="id" value={id} />
      <Field label="Bên ký *" htmlFor={`sp-${id}`}><Select id={`sp-${id}`} name="party" defaultValue="customer"><option value="customer">Khách hàng</option><option value="company">Công ty</option></Select></Field>
      <Field label="Người ký *" htmlFor={`sn-${id}`}><Input id={`sn-${id}`} name="name" required /></Field>
      <Field label="Chức vụ" htmlFor={`st-${id}`}><Input id={`st-${id}`} name="title" /></Field>
      <Field label="Ngày ký *" htmlFor={`so-${id}`}><Input id={`so-${id}`} name="on" type="date" required /></Field>
      <Field label="Hình thức *" htmlFor={`sm-${id}`}><Select id={`sm-${id}`} name="method" defaultValue="scan">{Object.entries(SIGN_METHOD).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Bằng chứng (bản đã ký đã tải ở tab Tài liệu) *" htmlFor={`sf-${id}`}><Select id={`sf-${id}`} name="file" defaultValue=""><option value="">— Chọn tệp —</option>{files.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Mã tham chiếu nhà cung cấp ký số (nếu ký số)" htmlFor={`sr-${id}`}><Input id={`sr-${id}`} name="provider_ref" /></Field>
      <div className="sm:col-span-2"><Field label="Ghi chú" htmlFor={`sx-${id}`}><Input id={`sx-${id}`} name="note" /></Field></div>
      <div className="sm:col-span-3"><FormMessage state={state} /><SubmitButton pendingText="Đang ghi nhận…">Ghi nhận chữ ký (kèm bằng chứng)</SubmitButton>
        <p className="mt-1 text-xs text-muted-foreground">Hệ thống chỉ lưu bằng chứng do người dùng tải lên và mã băm tệp để kiểm tra toàn vẹn; không ký thay và không giả lập chữ ký số.</p></div>
    </form>
  );
}

export function AmendmentForm({ id, items }: { id: string; items: Opt[] }) {
  const [state, action] = useActionState(saveAmendmentAction, null); const ref = useReset(state); const [kind, setKind] = useState("price");
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-3" data-testid="amendment-form"><input type="hidden" name="id" value={id} />
      <Field label="Loại phụ lục *" htmlFor={`ak-${id}`}><Select id={`ak-${id}`} name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(AMEND_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <div className="sm:col-span-2"><Field label="Tiêu đề *" htmlFor={`at-${id}`}><Input id={`at-${id}`} name="title" required /></Field></div>
      {kind === "price" ? <Field label="Giá trị điều chỉnh (₫, âm = giảm) *" htmlFor={`av-${id}`}><Input id={`av-${id}`} name="delta_value" inputMode="decimal" required /></Field> : null}
      {kind === "quantity" ? <><Field label="Dòng sản phẩm *" htmlFor={`ai-${id}`}><Select id={`ai-${id}`} name="item_id" defaultValue=""><option value="">— Chọn dòng —</option>{items.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field><Field label="Số lượng thay đổi (±) *" htmlFor={`aq-${id}`}><Input id={`aq-${id}`} name="delta_quantity" inputMode="decimal" required /></Field></> : null}
      {kind === "duration" || kind === "renewal" ? <><Field label="Ngày hết hạn mới *" htmlFor={`ae-${id}`}><Input id={`ae-${id}`} name="new_expiry" type="date" required /></Field>{kind === "renewal" ? <Field label="Giá trị gia hạn thêm (₫)" htmlFor={`av2-${id}`}><Input id={`av2-${id}`} name="delta_value" inputMode="decimal" /></Field> : null}</> : null}
      {kind === "scope" || kind === "other" ? <Field label="Giá trị điều chỉnh (₫)" htmlFor={`av3-${id}`}><Input id={`av3-${id}`} name="delta_value" inputMode="decimal" /></Field> : null}
      <div className="sm:col-span-3"><Field label="Nội dung / lý do" htmlFor={`ad-${id}`}><Textarea id={`ad-${id}`} name="description" rows={2} /></Field></div>
      <div className="sm:col-span-3"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Lập phụ lục (nháp)</SubmitButton></div>
    </form>
  );
}

/** Thao tác trên một phụ lục: ký (kèm bằng chứng) / từ chối. Các bước gửi duyệt, duyệt, hiệu lực dùng nút riêng. */
export function AmendmentSignForm({ id, files }: { id: string; files: Opt[] }) {
  const [state, action] = useActionState(decideAmendmentAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="grid gap-2 sm:grid-cols-4" data-testid="amend-sign-form"><input type="hidden" name="id" value={id} /><input type="hidden" name="action" value="sign" />
      <Field label="Người ký *" htmlFor={`gn-${id}`}><Input id={`gn-${id}`} name="signed_by" required /></Field>
      <Field label="Ngày ký *" htmlFor={`gd-${id}`}><Input id={`gd-${id}`} name="signed_on" type="date" required /></Field>
      <div className="sm:col-span-2"><Field label="Bản phụ lục đã ký (tải ở tab Tài liệu) *" htmlFor={`gf-${id}`}><Select id={`gf-${id}`} name="file" defaultValue=""><option value="">— Chọn tệp —</option>{files.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field></div>
      <div className="sm:col-span-4"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Ghi nhận ký phụ lục</SubmitButton></div>
    </form>
  );
}

export function ObligationForm({ id, people }: { id: string; people: Opt[] }) {
  const [state, action] = useActionState(saveObligationAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-3" data-testid="obligation-form"><input type="hidden" name="id" value={id} />
      <div className="sm:col-span-2"><Field label="Nghĩa vụ *" htmlFor={`ot-${id}`}><Input id={`ot-${id}`} name="title" required /></Field></div>
      <Field label="Loại *" htmlFor={`ok-${id}`}><Select id={`ok-${id}`} name="kind" defaultValue="production">{Object.entries(OBLIGATION_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Bên chịu trách nhiệm" htmlFor={`op-${id}`}><Select id={`op-${id}`} name="party" defaultValue="company"><option value="company">Công ty</option><option value="customer">Khách hàng</option></Select></Field>
      <Field label="Người phụ trách (có người phụ trách thì tạo công việc liên kết)" htmlFor={`oo-${id}`}><Select id={`oo-${id}`} name="owner_id" defaultValue=""><option value="">Chưa phân công</option>{people.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Hạn" htmlFor={`od-${id}`}><Input id={`od-${id}`} name="due_date" type="date" /></Field>
      <Field label="Ưu tiên" htmlFor={`oy-${id}`}><Select id={`oy-${id}`} name="priority" defaultValue="normal"><option value="low">Thấp</option><option value="normal">Bình thường</option><option value="high">Cao</option><option value="urgent">Khẩn</option></Select></Field>
      <Field label="Điều khoản nguồn" htmlFor={`oc-${id}`}><Input id={`oc-${id}`} name="source_clause" placeholder="VD: Điều 4.2" /></Field>
      <div className="sm:col-span-3"><FormMessage state={state} /><SubmitButton pendingText="Đang tạo…">Thêm nghĩa vụ (tạo công việc liên kết)</SubmitButton></div>
    </form>
  );
}

export function AcceptanceForm({ id, items, files }: { id: string; items: Opt[]; files: Opt[] }) {
  const [state, action] = useActionState(recordAcceptanceAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-3" data-testid="acceptance-form"><input type="hidden" name="id" value={id} />
      <Field label="Phạm vi *" htmlFor={`cs-${id}`}><Select id={`cs-${id}`} name="scope" defaultValue="video">{Object.entries(ACCEPT_SCOPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <div className="sm:col-span-2"><Field label="Đối tượng nghiệm thu *" htmlFor={`cj-${id}`}><Input id={`cj-${id}`} name="subject" required placeholder="VD: Video 1 — bản chính thức" /></Field></div>
      <Field label="Dòng hợp đồng (nghiệm thu theo dòng)" htmlFor={`ci-${id}`}><Select id={`ci-${id}`} name="item_id" defaultValue=""><option value="">Không theo dòng</option>{items.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Số lượng" htmlFor={`cq-${id}`}><Input id={`cq-${id}`} name="quantity" inputMode="decimal" /></Field>
      <Field label="Giá trị (₫) — để trống nếu tính theo dòng" htmlFor={`cv-${id}`}><Input id={`cv-${id}`} name="value" inputMode="decimal" /></Field>
      <Field label="Kết quả *" htmlFor={`cr-${id}`}><Select id={`cr-${id}`} name="status" defaultValue="accepted"><option value="accepted">Chấp nhận nghiệm thu</option><option value="revision">Yêu cầu chỉnh sửa</option><option value="rejected">Từ chối</option></Select></Field>
      <Field label="Người xác nhận phía khách *" htmlFor={`cb-${id}`}><Input id={`cb-${id}`} name="confirmed_by_name" required /></Field>
      <Field label="Ngày nghiệm thu" htmlFor={`cd-${id}`}><Input id={`cd-${id}`} name="accepted_on" type="date" /></Field>
      <Field label="Biên bản (tệp đã tải)" htmlFor={`cm-${id}`}><Select id={`cm-${id}`} name="minutes" defaultValue=""><option value="">Không đính kèm</option>{files.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <div className="sm:col-span-2"><Field label="Ghi chú / lý do (bắt buộc khi từ chối hoặc yêu cầu chỉnh sửa)" htmlFor={`cn-${id}`}><Input id={`cn-${id}`} name="note" /></Field></div>
      <div className="sm:col-span-3"><FormMessage state={state} /><SubmitButton pendingText="Đang ghi nhận…">Ghi nhận nghiệm thu</SubmitButton></div>
    </form>
  );
}

export function PaymentForm({ line, label, status }: { line: string; label: string; status: string }) {
  const [state, action] = useActionState(updatePaymentAction, null);
  return (
    <form action={action} className="grid gap-2 sm:grid-cols-5" data-testid="payment-form"><input type="hidden" name="line" value={line} />
      <Field label={`Đợt “${label}” — trạng thái`} htmlFor={`py-${line}`}><Select id={`py-${line}`} name="status" defaultValue={status}>{Object.entries(PAY_STATUS).map(([k, l]) => <option key={k} value={k}>{l[0]}</option>)}</Select></Field>
      <Field label="Số hóa đơn" htmlFor={`pi-${line}`}><Input id={`pi-${line}`} name="invoice_no" /></Field>
      <Field label="Ngày xuất hóa đơn" htmlFor={`pv-${line}`}><Input id={`pv-${line}`} name="invoiced_on" type="date" /></Field>
      <Field label="Ngày thu" htmlFor={`pd-${line}`}><Input id={`pd-${line}`} name="paid_on" type="date" /></Field>
      <Field label="Số tiền thu (₫)" htmlFor={`pa-${line}`}><Input id={`pa-${line}`} name="paid_amount" inputMode="decimal" /></Field>
      <div className="sm:col-span-5"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…" variant="outline">Cập nhật đợt thanh toán</SubmitButton></div>
    </form>
  );
}

export function LifecycleForm({ id, actions }: { id: string; actions: string[] }) {
  const [state, action] = useActionState(lifecycleAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-3" data-testid="lifecycle-form"><input type="hidden" name="id" value={id} />
      <Field label="Thao tác *" htmlFor={`lc-${id}`}><Select id={`lc-${id}`} name="action" defaultValue={actions[0]}>{actions.map((a) => <option key={a} value={a}>{LIFE_ACTION[a] ?? a}</option>)}</Select></Field>
      <div className="sm:col-span-2"><Field label="Lý do (bắt buộc khi tạm dừng / tranh chấp / chấm dứt)" htmlFor={`lr-${id}`}><Input id={`lr-${id}`} name="reason" /></Field></div>
      <div className="sm:col-span-3"><FormMessage state={state} /><SubmitButton variant="destructive" pendingText="Đang xử lý…">Thực hiện</SubmitButton></div>
    </form>
  );
}

export function ApplyTemplateForm({ id, templates }: { id: string; templates: Opt[] }) {
  const [state, action] = useActionState(applyTemplateAction, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3" data-testid="template-form"><input type="hidden" name="id" value={id} />
      <Field label="Mẫu đã được pháp chế phê duyệt" htmlFor={`tp-${id}`}><Select id={`tp-${id}`} name="template" defaultValue=""><option value="">— Chọn mẫu —</option>{templates.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <SubmitButton variant="outline" pendingText="Đang áp dụng…">Áp dụng mẫu</SubmitButton><div className="basis-full"><FormMessage state={state} /></div>
    </form>
  );
}
