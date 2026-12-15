"use client";
import { useActionState, useState } from "react";
import { signIn } from "./actions";
import { Field, Input } from "@/components/ui/form";
import { SubmitButton } from "@/components/submit-button";
import { FormMessage } from "@/components/form-message";

export function LoginForm({ next }: { next?: string }) {
  const [state, action] = useActionState(signIn, null);
  const [show, setShow] = useState(false);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="next" value={next ?? ""} />
      <Field label="Email công việc" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="username" required autoFocus placeholder="ten@hanamedia.vn" />
      </Field>
      <Field label="Mật khẩu" htmlFor="password">
        <div className="relative">
          <Input id="password" name="password" type={show ? "text" : "password"} autoComplete="current-password" required className="pr-16" />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-pressed={show}
            aria-controls="password"
            className="absolute right-1.5 top-1/2 h-7 -translate-y-1/2 rounded-full px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            {show ? "Ẩn" : "Hiện"}
          </button>
        </div>
      </Field>
      <FormMessage state={state} />
      <SubmitButton pendingText="Đang đăng nhập…" className="w-full">Đăng nhập</SubmitButton>
    </form>
  );
}
