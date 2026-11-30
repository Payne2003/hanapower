"use client";
import { useActionState, useEffect, useRef } from "react";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/form-message";
import { TEMPLATE_KIND } from "@/lib/contract-ui";
import { saveClauseAction, saveTemplateAction } from "@/app/(app)/hop-dong/actions";

function useReset(state: { ok?: boolean } | null) { const ref = useRef<HTMLFormElement>(null); useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]); return ref; }

export function TemplateForm() {
  const [state, action] = useActionState(saveTemplateAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-3" data-testid="template-save-form">
      <Field label="Loại mẫu *" htmlFor="tk"><Select id="tk" name="kind" defaultValue="video_production">{Object.entries(TEMPLATE_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <div className="sm:col-span-2"><Field label="Tên mẫu *" htmlFor="tn"><Input id="tn" name="name" required /></Field></div>
      <div className="sm:col-span-3"><Field label="Nội dung điều khoản mẫu *" htmlFor="tb"><Textarea id="tb" name="body" rows={4} required /></Field></div>
      <div className="sm:col-span-3"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Lưu mẫu (nháp, chờ pháp chế phê duyệt)</SubmitButton></div>
    </form>
  );
}
export function ClauseForm() {
  const [state, action] = useActionState(saveClauseAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-3" data-testid="clause-save-form">
      <Field label="Mã điều khoản *" htmlFor="cc"><Input id="cc" name="code" required placeholder="VD: BQ-01" /></Field>
      <div className="sm:col-span-2"><Field label="Tiêu đề *" htmlFor="ct"><Input id="ct" name="title" required /></Field></div>
      <div className="sm:col-span-3"><Field label="Nội dung *" htmlFor="cb"><Textarea id="cb" name="body" rows={3} required /></Field></div>
      <div className="sm:col-span-3"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Lưu điều khoản (phiên bản mới)</SubmitButton></div>
    </form>
  );
}
