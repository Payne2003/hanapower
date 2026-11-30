"use client";
import { useActionState, useEffect, useRef } from "react";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/form-message";
import { FORECAST_CAT } from "@/lib/opp-ui";
import { adjustForecastAction, saveTargetAction, snapshotAction } from "@/app/(app)/co-hoi/actions";

function useReset(state: { ok?: boolean } | null) { const ref = useRef<HTMLFormElement>(null); useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]); return ref; }
type Opt = [string, string];

export function SnapshotForm() {
  const [state, action] = useActionState(snapshotAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="flex flex-wrap items-end gap-2" data-testid="snapshot-form">
      <Field label="Nhãn snapshot (tuỳ chọn)" htmlFor="sn-label"><Input id="sn-label" name="label" maxLength={80} placeholder="VD: Chốt tuần 48" /></Field>
      <SubmitButton pendingText="Đang chụp…">Chụp snapshot dự báo</SubmitButton><FormMessage state={state} />
    </form>
  );
}

export function AdjustForm({ period, start }: { period: string; start: string }) {
  const [state, action] = useActionState(adjustForecastAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-4" data-testid="adjust-form"><input type="hidden" name="period" value={period} /><input type="hidden" name="start" value={start} />
      <Field label="Số tiền điều chỉnh (₫, có thể âm) *" htmlFor="ad-amt"><Input id="ad-amt" name="amount" inputMode="numeric" required /></Field>
      <Field label="Nhóm dự báo" htmlFor="ad-cat"><Select id="ad-cat" name="category" defaultValue="commit">{Object.entries(FORECAST_CAT).filter(([k]) => k !== "closed" && k !== "omitted").map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select></Field>
      <div className="sm:col-span-2"><Field label="Lý do điều chỉnh *" htmlFor="ad-reason"><Textarea id="ad-reason" name="reason" rows={2} required minLength={5} /></Field></div>
      <div className="sm:col-span-4"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Ghi điều chỉnh (lưu lịch sử)</SubmitButton></div>
    </form>
  );
}

export function TargetForm({ period, start, people }: { period: string; start: string; people: Opt[] }) {
  const [state, action] = useActionState(saveTargetAction, null); const ref = useReset(state);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-4" data-testid="target-form"><input type="hidden" name="period" value={period} /><input type="hidden" name="start" value={start} />
      <Field label="Phạm vi" htmlFor="tg-scope"><Select id="tg-scope" name="scope" defaultValue="org"><option value="org">Toàn doanh nghiệp</option><option value="user">Nhân viên</option></Select></Field>
      <Field label="Nhân viên (nếu theo nhân viên)" htmlFor="tg-user"><Select id="tg-user" name="scope_id" defaultValue=""><option value="">—</option>{people.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
      <Field label="Chỉ tiêu (₫) *" htmlFor="tg-amt"><Input id="tg-amt" name="amount" inputMode="numeric" required /></Field>
      <Field label="Ghi chú" htmlFor="tg-note"><Input id="tg-note" name="note" /></Field>
      <div className="sm:col-span-4"><FormMessage state={state} /><SubmitButton pendingText="Đang lưu…">Lưu chỉ tiêu</SubmitButton></div>
    </form>
  );
}
