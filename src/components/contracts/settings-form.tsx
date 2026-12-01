"use client";
import { useActionState } from "react";
import { Field, Input } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import { RunButton } from "@/components/opportunities/run-button";
import { FormMessage } from "@/components/form-message";
import { saveContractSettingsAction, setStrictAction } from "@/app/(app)/hop-dong/actions";

type Step = { level: number; step: string; perm: string; label: string; always?: boolean; total_above?: number; changed_terms?: boolean };
const DEF: [string, string, string][] = [["business", "contracts.approve", "Kinh doanh"], ["production", "orders.manage", "Quản lý sản xuất"], ["legal", "contracts.legal", "Pháp chế"], ["finance", "contracts.approve_finance", "Tài chính"], ["executive", "contracts.approve_exec", "Giám đốc / Ban giám đốc"]];

export function ContractSettingsForm({ steps, strict, canEdit }: { steps: Step[]; strict: boolean; canEdit: boolean }) {
  const [state, action] = useActionState(saveContractSettingsAction, null);
  return (
    <div className="flex flex-col gap-5">
      <form action={action} className="flex flex-col gap-4" data-testid="contract-settings-form">
        {DEF.map(([step, perm, name], idx) => {
          const i = idx + 1; const lv = steps.find((x) => x.step === step);
          return (
            <fieldset key={step} disabled={!canEdit} className="rounded-xl border p-3" data-testid={`cstep-${i}`}>
              <legend className="px-1 text-sm font-semibold">Bước {i} — {name}</legend>
              <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" name={`on_${i}`} defaultChecked={Boolean(lv)} className="size-4 accent-[var(--primary)]" />Bật bước này — quyền duyệt <code className="text-xs">{perm}</code></label>
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2"><Field label="Tên bước" htmlFor={`cl_${i}`}><Input id={`cl_${i}`} name={`label_${i}`} defaultValue={lv?.label ?? name} /></Field></div>
                <label className="flex items-center gap-2 pt-7 text-sm"><input type="checkbox" name={`always_${i}`} defaultChecked={lv?.always} className="size-4 accent-[var(--primary)]" />Luôn cần duyệt</label>
                <Field label="Giá trị vượt (₫)" htmlFor={`ct_${i}`}><Input id={`ct_${i}`} name={`total_above_${i}`} inputMode="numeric" defaultValue={lv?.total_above ?? ""} /></Field>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={`changed_terms_${i}`} defaultChecked={lv?.changed_terms} className="size-4 accent-[var(--primary)]" />Khi điều khoản khác báo giá</label>
              </div>
            </fieldset>
          );
        })}
        <p className="text-xs text-muted-foreground">Mỗi bước được kích hoạt khi thỏa điều kiện của bước đó; các bước cần thiết duyệt tuần tự. Người gửi duyệt không tự duyệt hợp đồng của mình.</p>
        <FormMessage state={state} />{canEdit ? <div><SubmitButton pendingText="Đang lưu…">Lưu cấu hình phê duyệt</SubmitButton></div> : null}
      </form>
      <section className="rounded-xl border p-3" data-testid="strict-box">
        <h3 className="text-sm font-semibold">Kích hoạt nghiêm ngặt</h3>
        <p className="mt-1 text-sm text-muted-foreground">Khi bật, đường tắt cũ “đổi trạng thái hợp đồng” cũng phải đủ điều kiện (đã duyệt, đủ chữ ký đã xác minh, pháp chế xác nhận…). Hiện tại: <strong>{strict ? "Đang bật" : "Đang tắt (tương thích dữ liệu cũ)"}</strong>.</p>
        {canEdit ? <div className="mt-2"><RunButton run={setStrictAction.bind(null, !strict)} label={strict ? "Tắt kích hoạt nghiêm ngặt" : "Bật kích hoạt nghiêm ngặt"} testId="toggle-strict" /></div> : null}
      </section>
    </div>
  );
}
