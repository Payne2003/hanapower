"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { myContactAction, saveMyAddressAction } from "@/app/(app)/cai-dat/ho-so-actions";
import { Mail, Phone as PhoneIcon, Plus } from "lucide-react";
import { Field, Input } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/form-message";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

type Email = { id: string; email: string; is_primary: boolean };
type Phone = { id: string; country_code: string; phone: string; is_primary: boolean };

function RowButton({ op, id, label, confirm, prompt }: { op: string; id: string; label: string; confirm?: string; prompt?: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const click = () => {
    if (confirm && !window.confirm(confirm)) return;
    const fd = new FormData();
    fd.set("op", op); fd.set("id", id);
    if (prompt) { const v = window.prompt(prompt); if (v === null) return; fd.set("email", v); }
    setErr(null);
    start(async () => { const r = await myContactAction(null, fd); if (!r.ok) setErr(r.error); });
  };
  return (<><Button type="button" size="sm" variant="ghost" className={confirm ? "text-destructive hover:bg-red-50" : "text-primary"} disabled={pending} onClick={click}>{label}</Button>{err ? <span role="alert" className="basis-full text-xs text-red-700">{err}</span> : null}</>);
}

function AddForm({ op, children, submit, testId, initiallyOpen }: { op: string; children: React.ReactNode; submit: string; testId: string; initiallyOpen: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const [state, action] = useActionState(myContactAction, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { if (state?.ok) ref.current?.reset(); }, [state]);
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="mt-auto border-t pt-2">
      <summary className="flex min-h-10 w-fit cursor-pointer list-none items-center gap-2 rounded-md px-1 text-sm font-semibold text-primary hover:underline [&::-webkit-details-marker]:hidden">
        <Plus aria-hidden className={open ? "size-4 rotate-45" : "size-4"} />
        {open ? "Thu gọn biểu mẫu" : submit}
      </summary>
      <form ref={ref} action={action} className="mt-3 grid gap-3" data-testid={testId}>
        <input type="hidden" name="op" value={op} />
        {children}
        <FormMessage state={state} />
        <div><SubmitButton pendingText="Đang lưu…">{submit}</SubmitButton></div>
      </form>
    </details>
  );
}

export function MyContactForms({ emails, phones }: { emails: Email[]; phones: Phone[] }) {
  return (
    <div className="grid gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,21rem),1fr))]">
      <section aria-label="Email cá nhân" className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4">
        <h3 className="flex items-center gap-2 text-base font-semibold"><Mail aria-hidden className="size-8 rounded-lg bg-primary-soft p-1.5 text-primary" />Email cá nhân</h3>
        {emails.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có email cá nhân.</p> : (
          <ul className="flex flex-col gap-2" data-testid="my-emails">{emails.map((e) => (
            <li key={e.id} data-email={e.email} className="grid min-w-0 gap-1 py-1 text-sm">
              <span className="font-medium leading-relaxed [overflow-wrap:anywhere]">{e.email}</span>
              <div className="flex flex-wrap items-center gap-1">
                {e.is_primary ? <Badge className="bg-emerald-50 text-emerald-800 ring-emerald-300">Chính</Badge> : <RowButton op="set_primary_email" id={e.id} label="Đặt làm chính" />}
                <RowButton op="edit_email" id={e.id} label="Sửa" prompt="Email mới" />
                <RowButton op="delete_email" id={e.id} label="Xóa" confirm="Xóa email này?" />
              </div>
            </li>))}</ul>
        )}
        <AddForm op="add_email" submit="Thêm email" testId="add-email" initiallyOpen={emails.length === 0}>
          <Field label="Email cá nhân" htmlFor="me-email"><Input id="me-email" name="email" autoComplete="email" type="email" required maxLength={160} /></Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="primary" className="size-4 accent-[var(--primary)]" />Đặt làm email chính</label>
        </AddForm>
      </section>
      <section aria-label="Số điện thoại" className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4">
        <h3 className="flex items-center gap-2 text-base font-semibold"><PhoneIcon aria-hidden className="size-8 rounded-lg bg-amber-50 p-1.5 text-amber-800" />Số điện thoại</h3>
        {phones.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có số điện thoại.</p> : (
          <ul className="flex flex-col gap-2" data-testid="my-phones">{phones.map((x) => (
            <li key={x.id} data-phone={`${x.country_code}${x.phone}`} className="grid min-w-0 gap-1 py-1 text-sm">
              <span className="font-medium leading-relaxed tabular-nums [overflow-wrap:anywhere]">{x.country_code} {x.phone}</span>
              <div className="flex flex-wrap items-center gap-1">
                {x.is_primary ? <Badge className="bg-emerald-50 text-emerald-800 ring-emerald-300">Chính</Badge> : <RowButton op="set_primary_phone" id={x.id} label="Đặt làm chính" />}
                <RowButton op="delete_phone" id={x.id} label="Xóa" confirm="Xóa số điện thoại này?" />
              </div>
            </li>))}</ul>
        )}
        <AddForm op="add_phone" submit="Thêm số điện thoại" testId="add-phone" initiallyOpen={phones.length === 0}>
          <div className="grid grid-cols-[4.75rem_minmax(0,1fr)] gap-3">
            <Field label="Mã nước" htmlFor="me-cc"><Input id="me-cc" name="country" defaultValue="+84" required /></Field>
            <Field label="Số điện thoại" htmlFor="me-ph"><Input id="me-ph" name="phone" type="tel" autoComplete="tel-national" required /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="primary" className="size-4 accent-[var(--primary)]" />Đặt làm số chính</label>
        </AddForm>
      </section>
    </div>
  );
}

export function MyAddressForm({ address }: { address: string }) {
  const [state, action] = useActionState(saveMyAddressAction, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3 border-b pb-5" data-testid="address-form">
      <Field className="min-w-0 grow basis-56" label="Địa chỉ" htmlFor="me-addr"><Input id="me-addr" name="address" defaultValue={address} maxLength={300} /></Field>
      <SubmitButton variant="outline" pendingText="Đang lưu…">Lưu địa chỉ</SubmitButton>
      {state && <div className="basis-full"><FormMessage state={state} /></div>}
    </form>
  );
}
