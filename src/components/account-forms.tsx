"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { createAccountAction, deleteAccountAction, resetPasswordAction } from "@/app/(app)/nhan-su/actions";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/form-message";
import { ROLE_LABEL } from "@/lib/labels";
import type { AppRole } from "@/lib/types";

export function AccountCreateForm({ departments }: { departments: { id: string; name: string }[] }) {
  const [state, action] = useActionState(createAccountAction, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={action} className="grid gap-3 sm:grid-cols-2" aria-label="Tạo tài khoản nhân viên">
      <Field label="Họ tên" htmlFor="ac-name"><Input id="ac-name" name="full_name" required maxLength={120} /></Field>
      <Field label="Email đăng nhập" htmlFor="ac-email"><Input id="ac-email" name="email" type="email" required autoComplete="off" /></Field>
      <Field label="Mật khẩu ban đầu" htmlFor="ac-pw" hint="Tối thiểu 8 ký tự; nhân viên tự đổi sau">
        <Input id="ac-pw" name="password" type="text" required minLength={8} autoComplete="new-password" />
      </Field>
      <Field label="Chức danh" htmlFor="ac-title"><Input id="ac-title" name="job_title" placeholder="vd. Content, Editor" /></Field>
      <Field label="Bộ phận" htmlFor="ac-dept">
        <Select id="ac-dept" name="department_id" defaultValue="">
          <option value="">— Không chọn —</option>
          {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Select>
      </Field>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-sm font-medium">Vai trò</legend>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {(Object.keys(ROLE_LABEL) as AppRole[]).map((r) => (
            <label key={r} className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" name="roles" value={r} defaultChecked={r === "content"} className="accent-[var(--primary)]" /> {ROLE_LABEL[r]}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-col gap-2 sm:col-span-2">
        <FormMessage state={state} />
        <div><SubmitButton pendingText="Đang tạo…">Tạo tài khoản</SubmitButton></div>
      </div>
    </form>
  );
}

export function PasswordResetForm({ userId }: { userId: string }) {
  const [state, action] = useActionState(resetPasswordAction, null);
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="user_id" value={userId} />
      <div className="flex gap-2">
        <Input name="password" type="text" minLength={8} required placeholder="Mật khẩu mới" aria-label="Mật khẩu mới" className="h-8 w-40 text-xs" autoComplete="new-password" />
        <SubmitButton size="sm" variant="outline" pendingText="…">Đặt lại mật khẩu</SubmitButton>
      </div>
      <FormMessage state={state} />
    </form>
  );
}

export function DeleteStaffForm({ userId, fullName, email }: { userId: string; fullName: string; email: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [state, action] = useActionState(deleteAccountAction, null);

  useEffect(() => {
    if (!state?.ok) return;
    router.replace("/nhan-su");
    router.refresh();
  }, [router, state]);

  return (
    <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3.5" data-testid="delete-staff-zone">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-semibold text-destructive">Xóa vĩnh viễn nhân viên</p>
          <p className="text-xs text-muted-foreground">
            Xóa hoàn toàn tài khoản đăng nhập, hồ sơ nhân sự, phân quyền và dòng lương/tạm ứng của nhân viên này. Hành động không thể hoàn tác.
          </p>
        </div>
        {!confirming ? (
          <Button type="button" size="sm" variant="destructive" data-testid="delete-staff-open" onClick={() => setConfirming(true)}>
            <Trash2 className="size-3.5" aria-hidden />
            Xóa vĩnh viễn
          </Button>
        ) : null}
      </div>

      {confirming ? (
        <form action={action} className="mt-3 flex flex-col gap-2 border-t border-destructive/20 pt-3">
          <input type="hidden" name="user_id" value={userId} />
          <p className="text-xs font-medium text-foreground">
            Xác nhận xóa vĩnh viễn <span className="font-semibold text-destructive">{fullName}</span> ({email})?
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <SubmitButton size="sm" variant="destructive" pendingText="Đang xóa…" data-testid="delete-staff-confirm">
              <Trash2 className="size-3.5" aria-hidden />
              Xác nhận xóa vĩnh viễn
            </SubmitButton>
            <Button type="button" size="sm" variant="outline" onClick={() => setConfirming(false)}>
              Hủy
            </Button>
          </div>
          <FormMessage state={state} />
        </form>
      ) : (
        <div className="mt-2">
          <FormMessage state={state} />
        </div>
      )}
    </div>
  );
}
