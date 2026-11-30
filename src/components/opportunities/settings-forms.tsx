"use client";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/form-message";
import { FORECAST_CAT, OPP_RULES, PIPELINE_KIND, REQUIRED_FIELDS } from "@/lib/opp-ui";
import { addStageAction, runOppAutomationsAction, saveCommissionRuleAction, savePipelineAction, saveOppRuleAction, saveSettingsAction, saveStageAction } from "@/app/(app)/co-hoi/actions";

const W: [string, string][] = [["activity", "Tương tác gần đây"], ["stage_age", "Thời gian ở giai đoạn"], ["close_date", "Ngày dự kiến chốt"], ["next_step", "Bước tiếp theo"], ["decision_maker", "Người ra quyết định"], ["budget", "Ngân sách"], ["need", "Nhu cầu"],
  ["checklist", "Checklist giai đoạn"], ["quote", "Báo giá"], ["response", "Phản hồi khách"], ["slip", "Dời ngày chốt"], ["competitor", "Đối thủ"], ["approval", "Phê duyệt"], ["finance", "Biên lợi nhuận"]];

export function OppSettingsForm({ weights, thresholds, levels, staleDays, nearDays, minMargin, bigDeal, canEdit }: {
  weights: Record<string, number>; thresholds: Record<string, number>; levels: { above: number; level: number }[]; staleDays: number; nearDays: number; minMargin: number; bigDeal: number; canEdit: boolean;
}) {
  const [state, action] = useActionState(saveSettingsAction, null);
  return (
    <form action={action} className="flex flex-col gap-5" data-testid="opp-settings-form">
      <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-4"><legend className="mb-2 text-sm font-semibold">Trọng số Deal Health Score (0–100, tổng &gt; 0)</legend>
        {W.map(([k, l]) => <Field key={k} label={l} htmlFor={`w_${k}`}><Input id={`w_${k}`} name={`w_${k}`} inputMode="numeric" defaultValue={weights[k] ?? 0} /></Field>)}</fieldset>
      <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-4"><legend className="mb-2 text-sm font-semibold">Ngưỡng phân loại (giảm dần)</legend>
        <Field label="Khỏe mạnh từ" htmlFor="t_healthy"><Input id="t_healthy" name="t_healthy" inputMode="numeric" defaultValue={thresholds.healthy ?? 80} /></Field>
        <Field label="Đang tiến triển từ" htmlFor="t_progressing"><Input id="t_progressing" name="t_progressing" inputMode="numeric" defaultValue={thresholds.progressing ?? 60} /></Field>
        <Field label="Cần theo dõi từ" htmlFor="t_watch"><Input id="t_watch" name="t_watch" inputMode="numeric" defaultValue={thresholds.watch ?? 40} /></Field>
        <Field label="Có rủi ro từ (dưới là Rủi ro cao)" htmlFor="t_risk"><Input id="t_risk" name="t_risk" inputMode="numeric" defaultValue={thresholds.risk ?? 20} /></Field></fieldset>
      <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-4"><legend className="mb-2 text-sm font-semibold">Chiết khấu cần phê duyệt (% vượt ngưỡng; để trống cấp không dùng)</legend>
        {[0, 1, 2].map((i) => <Field key={i} label={`Cấp ${i + 1}: chiết khấu trên (%)`} htmlFor={`d_above_${i}`}><Input id={`d_above_${i}`} name={`d_above_${i}`} inputMode="decimal" defaultValue={levels.find((l) => l.level === i + 1)?.above ?? ""} /></Field>)}
        <Field label="Biên lợi nhuận tối thiểu (%)" htmlFor="min_margin_pct"><Input id="min_margin_pct" name="min_margin_pct" inputMode="decimal" defaultValue={minMargin} /></Field></fieldset>
      <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-3"><legend className="mb-2 text-sm font-semibold">Ngưỡng khác</legend>
        <Field label="Lâu không hoạt động sau (ngày)" htmlFor="stale_days"><Input id="stale_days" name="stale_days" inputMode="numeric" defaultValue={staleDays} /></Field>
        <Field label="Sắp đến hạn chốt trước (ngày)" htmlFor="near_close_days"><Input id="near_close_days" name="near_close_days" inputMode="numeric" defaultValue={nearDays} /></Field>
        <Field label="Cơ hội giá trị lớn từ (₫)" htmlFor="big_deal_value"><Input id="big_deal_value" name="big_deal_value" inputMode="numeric" defaultValue={bigDeal} /></Field></fieldset>
      <p className="text-xs text-muted-foreground">Điểm sức khỏe chỉ dựa trên dữ liệu có thật; yếu tố thiếu dữ liệu không được tính điểm và được ghi rõ là “chưa có dữ liệu”. Điểm này không phải xác suất thắng.</p>
      <FormMessage state={state} />
      {canEdit ? <div><SubmitButton pendingText="Đang lưu…">Lưu cấu hình chung</SubmitButton></div> : <Alert tone="info">Chỉ người có quyền cấu hình quy trình mới sửa được phần này.</Alert>}
    </form>
  );
}

type StageRow = { id: string; name: string; kind: string; color: string; position: number; default_probability: number; expected_days: number | null; forecast_category: string; required_fields: string[]; checklist: { key: string; label: string; required: boolean }[];
  entry_perm: string | null; requires_approval: boolean; expects_quote: boolean; playbook: Record<string, unknown>; is_active: boolean; automation: string | null; base_stage: string };
export function StageEditor({ s, canEdit }: { s: StageRow; canEdit: boolean }) {
  const [state, action] = useActionState(saveStageAction, null);
  const pb = s.playbook as { goal?: string; questions?: string[]; documents?: string[]; owner_role?: string; completion?: string; exit_criteria?: string; note_template?: string; email_template?: string; objections?: string[]; next_action?: string };
  const closed = s.kind === "won" || s.kind === "lost";
  return (
    <form action={action} className="flex flex-col gap-3" data-testid={`stage-form-${s.position}`}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="position" value={s.position} />
      <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-4">
        <Field label="Tên giai đoạn" htmlFor={`n-${s.id}`}><Input id={`n-${s.id}`} name="name" defaultValue={s.name} required /></Field>
        <Field label="Màu" htmlFor={`c-${s.id}`}><Input id={`c-${s.id}`} name="color" type="color" defaultValue={s.color} className="h-10 p-1" /></Field>
        <Field label="Xác suất mặc định (%)" htmlFor={`p-${s.id}`}><Input id={`p-${s.id}`} name="default_probability" inputMode="numeric" defaultValue={Number(s.default_probability)} disabled={closed} /></Field>
        <Field label="Thời gian dự kiến (ngày)" htmlFor={`d-${s.id}`}><Input id={`d-${s.id}`} name="expected_days" inputMode="numeric" defaultValue={s.expected_days ?? ""} /></Field>
        <Field label="Nhóm dự báo" htmlFor={`f-${s.id}`}><Select id={`f-${s.id}`} name="forecast_category" defaultValue={s.forecast_category}>{Object.entries(FORECAST_CAT).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select></Field>
        <Field label="Quyền vào giai đoạn (mã quyền, để trống = không giới hạn)" htmlFor={`e-${s.id}`}><Input id={`e-${s.id}`} name="entry_perm" defaultValue={s.entry_perm ?? ""} placeholder="opportunities.close" /></Field>
        <label className="flex items-center gap-2 pt-7 text-sm"><input type="checkbox" name="requires_approval" defaultChecked={s.requires_approval} className="size-4 accent-[var(--primary)]" />Yêu cầu phê duyệt trước khi vào</label>
        <label className="flex items-center gap-2 pt-7 text-sm"><input type="checkbox" name="expects_quote" defaultChecked={s.expects_quote} className="size-4 accent-[var(--primary)]" />Cần có báo giá</label>
      </fieldset>
      <fieldset disabled={!canEdit} className="rounded-lg border p-3"><legend className="px-1 text-xs font-medium">Trường bắt buộc để vào giai đoạn</legend>
        <div className="grid gap-1 sm:grid-cols-3">{Object.entries(REQUIRED_FIELDS).map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" name="required_fields" value={k} defaultChecked={s.required_fields.includes(k)} className="size-4 accent-[var(--primary)]" />{l}</label>)}</div></fieldset>
      <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-2">
        <Field label="Checklist (mỗi dòng một mục; bắt đầu bằng * nếu bắt buộc)" htmlFor={`ck-${s.id}`}><Textarea id={`ck-${s.id}`} name="checklist" rows={4} defaultValue={s.checklist.map((c) => `${c.required ? "*" : ""}${c.label}`).join("\n")} /></Field>
        <Field label="Playbook — mục tiêu giai đoạn" htmlFor={`pg-${s.id}`}><Textarea id={`pg-${s.id}`} name="pb_goal" rows={2} defaultValue={pb.goal ?? ""} /></Field>
        <Field label="Câu hỏi cần xác minh (mỗi dòng một câu)" htmlFor={`pq-${s.id}`}><Textarea id={`pq-${s.id}`} name="pb_questions" rows={3} defaultValue={(pb.questions ?? []).join("\n")} /></Field>
        <Field label="Tài liệu cần chuẩn bị (mỗi dòng một mục)" htmlFor={`pd-${s.id}`}><Textarea id={`pd-${s.id}`} name="pb_documents" rows={3} defaultValue={(pb.documents ?? []).join("\n")} /></Field>
        <Field label="Hướng dẫn xử lý phản đối (mỗi dòng một ý)" htmlFor={`po-${s.id}`}><Textarea id={`po-${s.id}`} name="pb_objections" rows={3} defaultValue={(pb.objections ?? []).join("\n")} /></Field>
        <Field label="Người chịu trách nhiệm" htmlFor={`pr-${s.id}`}><Input id={`pr-${s.id}`} name="pb_owner" defaultValue={pb.owner_role ?? ""} /></Field>
        <Field label="Điều kiện hoàn thành" htmlFor={`pc-${s.id}`}><Input id={`pc-${s.id}`} name="pb_completion" defaultValue={pb.completion ?? ""} /></Field>
        <Field label="Tiêu chí chuyển giai đoạn" htmlFor={`px-${s.id}`}><Input id={`px-${s.id}`} name="pb_exit" defaultValue={pb.exit_criteria ?? ""} /></Field>
        <Field label="Bước hành động tiếp theo" htmlFor={`pn-${s.id}`}><Input id={`pn-${s.id}`} name="pb_next" defaultValue={pb.next_action ?? ""} /></Field>
        <Field label="Mẫu ghi chú" htmlFor={`pt-${s.id}`}><Textarea id={`pt-${s.id}`} name="pb_note" rows={2} defaultValue={pb.note_template ?? ""} /></Field>
        <Field label="Mẫu email (chỉ để sao chép — hệ thống không tự gửi)" htmlFor={`pe-${s.id}`}><Textarea id={`pe-${s.id}`} name="pb_email" rows={2} defaultValue={pb.email_template ?? ""} /></Field>
        <Field label="Ghi chú tự động hóa liên quan" htmlFor={`au-${s.id}`}><Input id={`au-${s.id}`} name="automation" defaultValue={s.automation ?? ""} /></Field>
        <label className="flex items-center gap-2 pt-7 text-sm"><input type="checkbox" name="is_active" defaultChecked={s.is_active} className="size-4 accent-[var(--primary)]" />Đang sử dụng</label>
      </fieldset>
      <FormMessage state={state} />{canEdit ? <div><SubmitButton pendingText="Đang lưu…">Lưu giai đoạn</SubmitButton></div> : null}
    </form>
  );
}

export function AddStageForm({ pipeline }: { pipeline: string }) {
  const [state, action] = useActionState(addStageAction, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-5" data-testid="add-stage-form"><input type="hidden" name="pipeline" value={pipeline} />
      <Field label="Tên giai đoạn mới" htmlFor={`as-${pipeline}`}><Input id={`as-${pipeline}`} name="name" required /></Field>
      <Field label="Tương ứng giai đoạn gốc" htmlFor={`ab-${pipeline}`}><Select id={`ab-${pipeline}`} name="base_stage" defaultValue="needs_analysis"><option value="prospecting">Tiếp cận</option><option value="needs_analysis">Phân tích nhu cầu</option><option value="proposal">Đề xuất</option><option value="negotiation">Thương lượng</option></Select></Field>
      <Field label="Xác suất (%)" htmlFor={`ap-${pipeline}`}><Input id={`ap-${pipeline}`} name="default_probability" inputMode="numeric" defaultValue="20" /></Field>
      <Field label="Màu" htmlFor={`ac-${pipeline}`}><Input id={`ac-${pipeline}`} name="color" type="color" defaultValue="#8a8f98" className="h-10 p-1" /></Field>
      <div className="flex items-end"><SubmitButton pendingText="Đang thêm…">Thêm giai đoạn</SubmitButton></div><div className="sm:col-span-5"><FormMessage state={state} /></div>
    </form>
  );
}

export function PipelineForm({ pipelines }: { pipelines: { id: string; name: string }[] }) {
  const [state, action] = useActionState(savePipelineAction, null);
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-4" data-testid="pipeline-form">
      <Field label="Tên quy trình bán hàng mới" htmlFor="pl-name"><Input id="pl-name" name="name" required /></Field>
      <Field label="Loại" htmlFor="pl-kind"><Select id="pl-kind" name="kind" defaultValue="general">{Object.entries(PIPELINE_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      <Field label="Sao chép giai đoạn từ" htmlFor="pl-clone"><Select id="pl-clone" name="clone_from" defaultValue={pipelines[0]?.id ?? ""}><option value="">Không sao chép (dùng mặc định)</option>{pipelines.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
      <Field label="Mô tả" htmlFor="pl-desc"><Input id="pl-desc" name="description" /></Field>
      <div className="sm:col-span-4"><FormMessage state={state} /><SubmitButton pendingText="Đang tạo…">Tạo quy trình</SubmitButton></div>
    </form>
  );
}

export function OppRuleForm({ kind, enabled, params, recipients }: { kind: string; enabled: boolean; params: Record<string, number>; recipients: string }) {
  const [state, action] = useActionState(saveOppRuleAction, null);
  const def = OPP_RULES.find((r) => r.kind === kind)!;
  return (
    <form action={action} className="flex flex-wrap items-end gap-3 text-sm" data-testid={`rule-${kind}`}><input type="hidden" name="kind" value={kind} />
      <label className="flex items-center gap-2 pb-2"><input type="checkbox" name="enabled" defaultChecked={enabled} className="size-4 accent-[var(--primary)]" data-testid={`rule-enabled-${kind}`} /><span className="font-medium">Bật</span></label>
      {def.params?.map((p) => <Field key={p.key} label={p.label} htmlFor={`${kind}-${p.key}`}><Input id={`${kind}-${p.key}`} name={p.key} inputMode="numeric" defaultValue={params[p.key] ?? p.def} className="w-28" /></Field>)}
      <Field label="Người nhận" htmlFor={`${kind}-rcp`}><Select id={`${kind}-rcp`} name="recipients" defaultValue={recipients} className="w-44"><option value="owner">Người phụ trách</option><option value="managers">Quản lý</option><option value="both">Cả hai</option></Select></Field>
      <SubmitButton pendingText="Đang lưu…">Lưu</SubmitButton><div className="w-full"><FormMessage state={state} /></div>
    </form>
  );
}

export function RunOppNowButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <span className="inline-flex items-center gap-2"><Button variant="outline" disabled={pending} data-testid="run-automations" onClick={() => start(async () => { const r = await runOppAutomationsAction(); setMsg({ ok: r.ok, text: r.ok ? (r.message ?? "Đã chạy.") : r.error }); if (r.ok) router.refresh(); })}>{pending ? "Đang chạy…" : "Chạy các quy tắc ngay"}</Button>
      {msg ? <span className={msg.ok ? "text-xs text-emerald-700" : "text-xs text-red-700"} role="status">{msg.text}</span> : null}</span>
  );
}

export function CommissionRuleForm({ categories }: { categories: [string, string][] }) {
  const [state, action] = useActionState(saveCommissionRuleAction, null);
  const [kind, setKind] = useState("rate");
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-4" data-testid="commission-rule-form">
      <Field label="Tên quy tắc *" htmlFor="cr-name"><Input id="cr-name" name="name" required /></Field>
      <Field label="Loại" htmlFor="cr-kind"><Select id="cr-kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value)}><option value="rate">Theo tỷ lệ doanh số</option><option value="tiered">Theo bậc thang</option><option value="product">Theo nhóm sản phẩm</option><option value="profit">Theo lợi nhuận gộp</option></Select></Field>
      {kind === "tiered" ? <div className="sm:col-span-2"><Field label="Các bậc (mỗi dòng: từ-giá-trị  %)" htmlFor="cr-tiers"><Textarea id="cr-tiers" name="tiers" rows={3} placeholder={"0 2\n500000000 3"} /></Field></div> : <Field label="Tỷ lệ (%)" htmlFor="cr-pct"><Input id="cr-pct" name="pct" inputMode="decimal" required /></Field>}
      {kind === "product" ? <Field label="Nhóm sản phẩm" htmlFor="cr-cat"><Select id="cr-cat" name="category_id" defaultValue="">{categories.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field> : null}
      <Field label="Điều kiện đủ điều kiện chi" htmlFor="cr-pay"><Select id="cr-pay" name="pay_condition" defaultValue="contract_active"><option value="won">Khi thắng cơ hội</option><option value="contract_active">Khi hợp đồng có hiệu lực</option><option value="payment_received">Khi đã thu tiền</option></Select></Field>
      <div className="sm:col-span-4"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Thêm quy tắc hoa hồng</SubmitButton></div>
    </form>
  );
}
