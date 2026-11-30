"use client";
import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { FormMessage } from "@/components/form-message";
import { SubmitButton } from "@/components/submit-button";
import { dismissDupAction, mergeContactsAction, restoreMergeAction } from "@/app/(app)/lien-he/actions";

export type CmpField = { key: string; label: string; a: string; b: string };

/** So sánh hai hồ sơ cạnh nhau: chọn giá trị từng trường (giữ A / lấy B), xem trước ảnh hưởng rồi mới gộp. Không bao giờ tự gộp. */
export function MergeForm({ keep, remove, fields, impact }: { keep: string; remove: string; fields: CmpField[]; impact: [string, number][] }) {
  const [state, action] = useActionState(mergeContactsAction, null);
  const [ok, setOk] = useState(false);
  return (
    <form action={action} className="flex flex-col gap-4" data-testid="merge-form">
      <input type="hidden" name="keep" value={keep} /><input type="hidden" name="remove" value={remove} />
      <div className="overflow-x-auto rounded-xl border bg-card"><table className="w-full text-sm" data-testid="compare-table">
        <thead><tr className="text-left text-xs uppercase tracking-wide text-muted-foreground"><th className="px-3 py-2">Trường</th><th className="px-3 py-2">Hồ sơ giữ lại (A)</th><th className="px-3 py-2">Hồ sơ bị gộp (B)</th></tr></thead>
        <tbody className="divide-y">{fields.map((f) => {
          const same = f.a === f.b;
          return (
            <tr key={f.key} data-testid="compare-row" data-field={f.key}>
              <td className="px-3 py-2 font-medium">{f.label}</td>
              {same ? <td colSpan={2} className="px-3 py-2 text-muted-foreground">{f.a || "—"} <span className="text-xs">(giống nhau)</span></td> : <>
                <td className="px-3 py-2"><label className="flex items-start gap-2"><input type="radio" name={`pick_${f.key}`} value="keep" defaultChecked={!!f.a || !f.b} className="mt-1 size-4 accent-[var(--primary)]" /><span className="break-words">{f.a || "—"}</span></label></td>
                <td className="px-3 py-2"><label className="flex items-start gap-2"><input type="radio" name={`pick_${f.key}`} value="remove" defaultChecked={!f.a && !!f.b} className="mt-1 size-4 accent-[var(--primary)]" /><span className="break-words">{f.b || "—"}</span></label></td></>}
            </tr>);
        })}</tbody></table></div>
      <section className="rounded-xl border bg-card p-3 text-sm" data-testid="merge-impact">
        <p className="font-medium">Xem trước ảnh hưởng — dữ liệu của hồ sơ B được chuyển sang A (không mất dữ liệu):</p>
        <ul className="mt-1 grid gap-x-6 sm:grid-cols-2">{impact.map(([k, n]) => <li key={k} className="flex justify-between border-b border-dashed py-0.5"><span>{k}</span><span className="tabular-nums">{n}</span></li>)}</ul>
        <p className="mt-2 text-xs text-muted-foreground">Số điện thoại và email của cả hai hồ sơ được giữ lại. Việc gộp được ghi nhật ký và có thể khôi phục lại hai hồ sơ riêng ở mục “Lịch sử gộp”.</p>
      </section>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-0.5 size-4 accent-[var(--primary)]" data-testid="merge-confirm" />Tôi đã xem trước ảnh hưởng và xác nhận gộp hồ sơ B vào hồ sơ A.</label>
      <FormMessage state={state} />
      <div><SubmitButton pendingText="Đang gộp…" disabled={!ok}>Gộp hai liên hệ</SubmitButton></div>
    </form>
  );
}

export function DupActions({ a, b }: { a: string; b: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (d: "not_duplicate" | "keep_both") => start(async () => { const r = await dismissDupAction(a, b, d); setMsg({ ok: r.ok, text: r.ok ? (r.message ?? "Đã lưu.") : r.error }); if (r.ok) router.push("/lien-he/trung-lap"); });
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="dup-actions">
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run("not_duplicate")} data-testid="dup-not-duplicate">Không phải trùng</Button>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => run("keep_both")} data-testid="dup-keep-both">Giữ cả hai</Button>
      {msg ? <span className={msg.ok ? "text-xs text-emerald-700" : "text-xs text-red-700"} role="status">{msg.text}</span> : null}
    </div>
  );
}

export function RestoreMergeButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <Button size="sm" variant="outline" disabled={pending} data-testid="merge-restore" onClick={() => { if (!window.confirm("Khôi phục hai hồ sơ như trước khi gộp?")) return; start(async () => { const r = await restoreMergeAction(id); if (r.ok) router.refresh(); else setErr(r.error); }); }}>Khôi phục</Button>
      {err ? <Alert tone="error" className="px-2 py-1 text-xs">{err}</Alert> : null}
    </span>
  );
}
