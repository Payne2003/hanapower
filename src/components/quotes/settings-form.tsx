"use client";
import { useActionState } from "react";
import { Field, Input } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/form-message";
import { saveSalesSettingsAction } from "@/app/(app)/bao-gia/cau-hinh/actions";

type Lv = { level: number; perm: string; label: string; always?: boolean; discount_above?: number; margin_below?: number; total_above?: number; revisions_above?: number; special_payment?: boolean };
const PERM_LABEL: Record<string, string> = { "quotes.approve_l1": "Quyền duyệt cấp 1 (quotes.approve_l1)", "quotes.approve_l2": "Quyền duyệt cấp 2 (quotes.approve_l2)", "quotes.approve_finance": "Quyền duyệt tài chính (quotes.approve_finance)", "quotes.approve_exec": "Quyền duyệt giám đốc / BGĐ (quotes.approve_exec)" };
const PERMS = Object.keys(PERM_LABEL);

export function SalesSettingsForm({ levels, freeRevisions, warnDays, deposit, expiryDays, canEdit }: { levels: Lv[]; freeRevisions: number; warnDays: number; deposit: number; expiryDays: number[]; canEdit: boolean }) {
  const [state, action] = useActionState(saveSalesSettingsAction, null);
  return (
    <form action={action} className="flex flex-col gap-5" data-testid="sales-settings-form">
      {PERMS.map((perm, idx) => {
        const i = idx + 1; const lv = levels.find((l) => l.perm === perm);
        return (
          <fieldset key={perm} disabled={!canEdit} className="rounded-xl border p-3" data-testid={`level-${i}`}>
            <legend className="px-1 text-sm font-semibold">Cấp {i}</legend>
            <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" name={`on_${i}`} defaultChecked={Boolean(lv)} className="size-4 accent-[var(--primary)]" />Bật cấp này — {PERM_LABEL[perm]}</label>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2"><Field label="Tên cấp" htmlFor={`label_${i}`}><Input id={`label_${i}`} name={`label_${i}`} defaultValue={lv?.label ?? ""} /></Field></div>
              <label className="flex items-center gap-2 pt-7 text-sm"><input type="checkbox" name={`always_${i}`} defaultChecked={lv?.always} className="size-4 accent-[var(--primary)]" />Luôn cần duyệt</label>
              <label className="flex items-center gap-2 pt-7 text-sm"><input type="checkbox" name={`special_payment_${i}`} defaultChecked={lv?.special_payment} className="size-4 accent-[var(--primary)]" />Khi thanh toán đặc biệt</label>
              <Field label="Chiết khấu vượt (%)" htmlFor={`discount_above_${i}`}><Input id={`discount_above_${i}`} name={`discount_above_${i}`} inputMode="decimal" defaultValue={lv?.discount_above ?? ""} /></Field>
              <Field label="Biên lợi nhuận dưới (%)" htmlFor={`margin_below_${i}`}><Input id={`margin_below_${i}`} name={`margin_below_${i}`} inputMode="decimal" defaultValue={lv?.margin_below ?? ""} /></Field>
              <Field label="Giá trị vượt (₫)" htmlFor={`total_above_${i}`}><Input id={`total_above_${i}`} name={`total_above_${i}`} inputMode="numeric" defaultValue={lv?.total_above ?? ""} /></Field>
              <Field label="Cam kết chỉnh sửa vượt (lần)" htmlFor={`revisions_above_${i}`}><Input id={`revisions_above_${i}`} name={`revisions_above_${i}`} inputMode="numeric" defaultValue={lv?.revisions_above ?? ""} /></Field>
            </div>
          </fieldset>
        );
      })}
      <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-4"><legend className="mb-2 text-sm font-semibold">Ngưỡng chung</legend>
        <Field label="Số lần chỉnh sửa miễn phí tiêu chuẩn" htmlFor="free_revisions"><Input id="free_revisions" name="free_revisions" inputMode="numeric" defaultValue={freeRevisions} /></Field>
        <Field label="Cảnh báo báo giá sắp hết hạn trước (ngày)" htmlFor="quote_expiry_warn_days"><Input id="quote_expiry_warn_days" name="quote_expiry_warn_days" inputMode="numeric" defaultValue={warnDays} /></Field>
        <Field label="Đặt cọc mặc định (%)" htmlFor="deposit_percent_default"><Input id="deposit_percent_default" name="deposit_percent_default" inputMode="decimal" defaultValue={deposit} /></Field>
        <Field label="Mốc nhắc hợp đồng sắp hết hạn (ngày, cách nhau dấu phẩy)" htmlFor="contract_expiry_days"><Input id="contract_expiry_days" name="contract_expiry_days" defaultValue={expiryDays.join(", ")} /></Field>
      </fieldset>
      <p className="text-xs text-muted-foreground">Mỗi cấp được kích hoạt khi thỏa bất kỳ điều kiện nào của cấp đó; các cấp cần thiết duyệt tuần tự từ thấp đến cao. Cấp không có điều kiện và không “luôn cần duyệt” sẽ không bao giờ được kích hoạt. Quyền duyệt của từng vai trò quản lý ở phần phân quyền.</p>
      <FormMessage state={state} />{canEdit ? <div><SubmitButton pendingText="Đang lưu…">Lưu cấu hình</SubmitButton></div> : null}
    </form>
  );
}
