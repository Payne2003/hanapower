"use client";
import { useState, useTransition } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";
import type { ActionResult } from "@/lib/types";

/** Nút gọi một server action (đã gắn sẵn tham số). Lỗi nghiệp vụ hiện ngay dưới nút; chuyển trang do chính action đảm nhiệm. */
export function RunButton({ run, label, confirm, variant = "outline", size = "sm", testId }: { run: () => Promise<ActionResult>; label: string; confirm?: string; variant?: ButtonProps["variant"]; size?: ButtonProps["size"]; testId?: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<ActionResult | null>(null);
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button type="button" variant={variant} size={size} disabled={pending} data-testid={testId} onClick={() => { if (confirm && !window.confirm(confirm)) return; start(async () => { const r = await run(); setMsg(r); }); }}>{pending ? "Đang xử lý…" : label}</Button>
      {msg && !msg.ok ? <span className="max-w-xs text-xs text-red-700" role="alert">{msg.error}</span> : msg?.ok && msg.message ? <span className="text-xs text-emerald-700" role="status">{msg.message}</span> : null}
    </span>
  );
}
