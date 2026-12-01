"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/form-message";
import { RESPONSE_METHOD } from "@/lib/quote-ui";
import { createContractFromQuoteAction, decideQuoteAction, respondQuoteAction, revokeQuoteAction, reviseQuoteAction } from "@/app/(app)/bao-gia/actions";

function useReset(state: { ok?: boolean } | null) { const ref = useRef<HTMLFormElement>(null); useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]); return ref; }

export function DecideForm({ id, level, label }: { id: string; level: number | null; label: string | null }) {
  const [state, action] = useActionState(decideQuoteAction, null); const ref = useReset(state); const dec = useRef<HTMLInputElement>(null);
  return (
    <form ref={ref} action={action} className="flex flex-col gap-2" data-testid="decide-form"><input type="hidden" name="id" value={id} /><input ref={dec} type="hidden" name="decision" defaultValue="" />
      <p className="text-sm">Đang chờ bạn duyệt <strong>cấp {level}</strong>{label ? ` — ${label}` : ""}.</p>
      <Field label="Ý kiến (bắt buộc khi từ chối)" htmlFor={`dc-${id}`}><Textarea id={`dc-${id}`} name="comment" rows={2} /></Field>
      <div className="flex flex-wrap gap-2"><SubmitButton onClick={() => { if (dec.current) dec.current.value = "approve"; }} pendingText="Đang duyệt…">Phê duyệt</SubmitButton><SubmitButton onClick={() => { if (dec.current) dec.current.value = "reject"; }} variant="destructive" pendingText="Đang xử lý…">Từ chối (trả về nháp)</SubmitButton></div>
      <FormMessage state={state} />
    </form>
  );
}

export function RespondForm({ id, files }: { id: string; files: [string, string][] }) {
  const [state, action] = useActionState(respondQuoteAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-3" data-testid="respond-form"><input type="hidden" name="id" value={id} />
      <Field label="Phản hồi *" htmlFor={`rs-${id}`}><Select id={`rs-${id}`} name="response" defaultValue="accepted"><option value="accepted">Khách chấp nhận</option><option value="negotiating">Khách thương lượng</option><option value="rejected">Khách từ chối</option></Select></Field>
      <Field label="Người xác nhận (phía khách)" htmlFor={`rb-${id}`}><Input id={`rb-${id}`} name="by" placeholder="Họ tên + chức vụ" /></Field>
      <Field label="Ngày phản hồi" htmlFor={`ro-${id}`}><Input id={`ro-${id}`} name="on" type="date" /></Field>
      <Field label="Hình thức" htmlFor={`rm-${id}`}><Select id={`rm-${id}`} name="method" defaultValue="email">{Object.entries(RESPONSE_METHOD).filter(([k]) => k !== "migrated").map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Bằng chứng (tệp đã tải ở tab Tài liệu)" htmlFor={`rf-${id}`}><Select id={`rf-${id}`} name="file" defaultValue=""><option value="">Không đính kèm</option>{files.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <div className="sm:col-span-3"><Field label="Nội dung phản hồi / lý do (bắt buộc khi từ chối hoặc thương lượng)" htmlFor={`rn-${id}`}><Textarea id={`rn-${id}`} name="note" rows={2} /></Field></div>
      <div className="sm:col-span-3"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Ghi nhận phản hồi</SubmitButton></div>
    </form>
  );
}

export function RevokeForm({ id }: { id: string }) {
  const [state, action] = useActionState(revokeQuoteAction, null);
  return (
    <form action={action} className="flex flex-col gap-2" data-testid="revoke-form"><input type="hidden" name="id" value={id} />
      <Field label="Lý do thu hồi *" htmlFor={`rv-${id}`}><Textarea id={`rv-${id}`} name="reason" rows={2} required /></Field>
      <FormMessage state={state} /><SubmitButton variant="destructive" pendingText="Đang thu hồi…">Thu hồi báo giá</SubmitButton>
    </form>
  );
}

export function ReviseForm({ id }: { id: string }) {
  const [reason, setReason] = useState(""); const [err, setErr] = useState<string | null>(null); const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-2" data-testid="revise-form">
      <Field label="Lý do tạo phiên bản mới (tuỳ chọn)" htmlFor={`rr-${id}`}><Input id={`rr-${id}`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="VD: Khách xin điều chỉnh giá" /></Field>
      {err ? <p className="text-xs text-red-700" role="alert">{err}</p> : null}
      <div><Button type="button" disabled={pending} onClick={() => start(async () => { const r = await reviseQuoteAction(id, reason); if (r && !r.ok) setErr(r.error); })}>Tạo phiên bản mới</Button></div>
    </div>
  );
}

export function ContractForm({ id }: { id: string }) {
  const [state, action] = useActionState(createContractFromQuoteAction, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-3" data-testid="contract-form"><input type="hidden" name="id" value={id} />
      <Field label="Ngày hiệu lực" htmlFor={`ce-${id}`}><Input id={`ce-${id}`} name="effective" type="date" /></Field>
      <Field label="Ngày hết hạn" htmlFor={`cx-${id}`}><Input id={`cx-${id}`} name="expiry" type="date" /></Field>
      <Field label="Ghi chú" htmlFor={`cn-${id}`}><Input id={`cn-${id}`} name="note" /></Field>
      <div className="sm:col-span-3"><FormMessage state={state} /><SubmitButton pendingText="Đang tạo…">Tạo hợp đồng (không tự ký)</SubmitButton></div>
    </form>
  );
}
