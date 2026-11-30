"use client";
import { useActionState, useRef, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Field, Input, Select } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/form-message";
import { RULES } from "@/lib/contact-ui";
import { deleteLabelAction, runAutomationsAction, saveAutomationRuleAction, saveContactScoreSettingsAction, saveLabelAction } from "@/app/(app)/lien-he/actions";

export function ScoreSettingsForm({ weights, influenceWeights, thresholds, staleDays, lostDays, canEdit }: {
  weights: Record<string, number>; influenceWeights: Record<string, number>; thresholds: Record<string, number>; staleDays: number; lostDays: number; canEdit: boolean;
}) {
  const [state, action] = useActionState(saveContactScoreSettingsAction, null);
  const W: [string, string][] = [["frequency", "Tần suất tương tác (90 ngày)"], ["recency", "Mức độ gần đây"], ["response", "Tỷ lệ phản hồi"], ["satisfaction", "Mức hài lòng"], ["project", "Tham gia dự án"], ["opportunity", "Tham gia cơ hội"], ["completeness", "Hồ sơ đầy đủ"]];
  return (
    <form action={action} className="flex flex-col gap-5" data-testid="score-settings-form">
      <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-3"><legend className="mb-2 text-sm font-semibold">Trọng số điểm tương tác (0–100)</legend>
        {W.map(([k, l]) => <Field key={k} label={l} htmlFor={`w_${k}`}><Input id={`w_${k}`} name={`w_${k}`} inputMode="numeric" defaultValue={weights[k] ?? 0} /></Field>)}</fieldset>
      <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-3"><legend className="mb-2 text-sm font-semibold">Trọng số điểm ảnh hưởng (0–100)</legend>
        <Field label="Vai trò Buying Committee đã xác minh" htmlFor="iw_role"><Input id="iw_role" name="iw_role" inputMode="numeric" defaultValue={influenceWeights.role ?? 0} /></Field>
        <Field label="Mức ảnh hưởng đã xác minh" htmlFor="iw_influence"><Input id="iw_influence" name="iw_influence" inputMode="numeric" defaultValue={influenceWeights.influence ?? 0} /></Field></fieldset>
      <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-3"><legend className="mb-2 text-sm font-semibold">Ngưỡng phân loại</legend>
        <Field label="Ảnh hưởng cao từ" htmlFor="t_inf_high"><Input id="t_inf_high" name="t_inf_high" inputMode="numeric" defaultValue={thresholds.inf_high ?? 70} /></Field>
        <Field label="Tương tác cao từ" htmlFor="t_eng_high"><Input id="t_eng_high" name="t_eng_high" inputMode="numeric" defaultValue={thresholds.eng_high ?? 60} /></Field>
        <Field label="Tương tác thấp dưới (cần chăm sóc)" htmlFor="t_eng_low"><Input id="t_eng_low" name="t_eng_low" inputMode="numeric" defaultValue={thresholds.eng_low ?? 30} /></Field>
        <Field label="Số ngày không tương tác = lâu chưa chăm sóc" htmlFor="stale_days"><Input id="stale_days" name="stale_days" inputMode="numeric" defaultValue={staleDays} /></Field>
        <Field label="Số ngày không tương tác = mất tương tác" htmlFor="lost_days"><Input id="lost_days" name="lost_days" inputMode="numeric" defaultValue={lostDays} /></Field></fieldset>
      <p className="text-xs text-muted-foreground">Điểm chỉ dựa trên hoạt động và dữ liệu thật, không dùng thuộc tính nhạy cảm (giới tính, tuổi, nguồn gốc…). Thiếu dữ liệu thì liên hệ hiển thị “Chưa đủ dữ liệu”.</p>
      <FormMessage state={state} />
      {canEdit ? <div><SubmitButton pendingText="Đang lưu…">Lưu cấu hình chấm điểm</SubmitButton></div> : <Alert tone="info">Chỉ người có quyền cấu hình CRM mới sửa được phần này.</Alert>}
    </form>
  );
}

export function RuleForm({ kind, enabled, params, recipients }: { kind: string; enabled: boolean; params: Record<string, number>; recipients: string }) {
  const [state, action] = useActionState(saveAutomationRuleAction, null);
  const def = RULES.find((r) => r.kind === kind)!;
  return (
    <form action={action} className="flex flex-wrap items-end gap-3 text-sm" data-testid={`rule-${kind}`}>
      <input type="hidden" name="kind" value={kind} />
      <label className="flex items-center gap-2 pb-2"><input type="checkbox" name="enabled" defaultChecked={enabled} className="size-4 accent-[var(--primary)]" data-testid={`rule-enabled-${kind}`} /><span className="font-medium">Bật</span></label>
      {def.params?.map((p) => <Field key={p.key} label={p.label} htmlFor={`${kind}-${p.key}`}><Input id={`${kind}-${p.key}`} name={p.key} inputMode="numeric" defaultValue={params[p.key] ?? p.def} className="w-28" /></Field>)}
      <Field label="Người nhận" htmlFor={`${kind}-rcp`}><Select id={`${kind}-rcp`} name="recipients" defaultValue={recipients} className="w-44"><option value="owner">Người phụ trách</option><option value="managers">Quản lý</option><option value="both">Cả hai</option></Select></Field>
      <SubmitButton pendingText="Đang lưu…">Lưu</SubmitButton>
      <div className="w-full"><FormMessage state={state} /></div>
    </form>
  );
}

export function RunNowButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <span className="inline-flex items-center gap-2"><Button variant="outline" disabled={pending} data-testid="run-automations" onClick={() => start(async () => { const r = await runAutomationsAction(); setMsg({ ok: r.ok, text: r.ok ? (r.message ?? "Đã chạy.") : r.error }); if (r.ok) router.refresh(); })}>Chạy các quy tắc đang bật ngay</Button>
      {msg ? <span className={msg.ok ? "text-xs text-emerald-700" : "text-xs text-red-700"} role="status">{msg.text}</span> : null}</span>
  );
}

export function LabelManager({ labels }: { labels: { id: string; name: string; color: string }[] }) {
  const router = useRouter();
  const [state, action] = useActionState(saveLabelAction, null);
  const ref = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition();
  useEffect(() => { if (state?.ok) { ref.current?.reset(); router.refresh(); } }, [state, router]);
  return (
    <div className="flex flex-col gap-3" data-testid="label-manager">
      <ul className="flex flex-wrap gap-2">{labels.map((l) => (
        <li key={l.id} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-white" style={{ background: l.color }}>{l.name}
          <button type="button" aria-label={`Xóa nhãn ${l.name}`} disabled={pending} className="rounded-full px-1 hover:bg-black/20" onClick={() => { if (window.confirm(`Xóa nhãn “${l.name}”? Nhãn sẽ bị gỡ khỏi các liên hệ.`)) start(async () => { await deleteLabelAction(l.id); router.refresh(); }); }}>×</button></li>))}
        {labels.length === 0 ? <li className="text-sm text-muted-foreground">Chưa có nhãn.</li> : null}</ul>
      <form ref={ref} action={action} className="flex flex-wrap items-end gap-3"><Field label="Tên nhãn" htmlFor="lb-name"><Input id="lb-name" name="name" required maxLength={40} className="w-56" /></Field>
        <Field label="Màu" htmlFor="lb-color"><input id="lb-color" type="color" name="color" defaultValue="#0f6b3f" className="h-10 w-14 rounded-lg border border-input bg-card" /></Field><SubmitButton pendingText="Đang lưu…">Thêm nhãn</SubmitButton>
        <div className="w-full"><FormMessage state={state} /></div></form>
    </div>
  );
}
