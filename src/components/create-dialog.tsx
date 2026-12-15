"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { X } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Popup tạo mới dùng chung cho các trang danh sách.
 * - Mặc định: hiện nút (nhãn = `label`), bấm mở popup.
 * - `autoOpen`: mở ngay khi trang có `?tao=1` (nút ở thanh tiêu đề trỏ tới đó); đóng popup thì bỏ `tao` khỏi địa chỉ.
 * - `bare`: nội dung tự có tiêu đề và nút Đóng.
 */
export function CreateDialog({ label, title, icon, children, autoOpen, bare, wide, variant = "default", testId, align = "end" }: {
  label: string; title?: string; icon?: React.ReactNode; children: React.ReactNode;
  autoOpen?: boolean; bare?: boolean; wide?: boolean; variant?: "default" | "outline"; testId?: string; align?: "start" | "end";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  // Nội dung chỉ dựng khi popup mở (tránh trùng chữ / trùng id với phần còn lại của trang)
  const [open, setOpen] = useState(!!autoOpen);
  useEffect(() => { if (open && !ref.current?.open) ref.current?.showModal(); }, [open]);

  const onClose = () => {
    setOpen(false);
    if (!autoOpen || params.get("tao") === null) return;
    const next = new URLSearchParams(params.toString());
    next.delete("tao");
    const qs = next.toString();
    router.replace(`${pathname}${qs ? `?${qs}` : ""}`, { scroll: false });
  };

  return (
    <>
      {autoOpen ? null : (
        <div className={cn("flex", align === "end" ? "justify-end" : "justify-start", open && "invisible")}>
          <button type="button" data-testid={testId} className={buttonVariants({ variant })} onClick={() => setOpen(true)}>
            {icon}{label}
          </button>
        </div>
      )}
      <dialog
        ref={ref}
        aria-label={title ?? label}
        onClose={onClose}
        onClick={(e) => { if (e.target === ref.current) ref.current.close(); }}
        className={cn(
          "fx-pop m-auto max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[1.6rem] border border-transparent p-0 text-foreground [background:var(--raised-background)] shadow-[var(--overlay-shadow)] backdrop:bg-[var(--scrim)] backdrop:backdrop-blur-sm",
          wide ? "w-[min(56rem,calc(100vw-2rem))]" : "w-[min(34rem,calc(100vw-2rem))]",
        )}
      >
        {!open ? null : bare ? null : (
          <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-5">
            <h2 className="flex items-center gap-2.5 text-lg font-semibold">
              {icon ? <span className="grid size-9 place-items-center rounded-full [background:var(--recessed-background)] shadow-[var(--inset-shadow)] [&_svg]:size-4">{icon}</span> : null}
              {title ?? label}
            </h2>
            <button type="button" aria-label="Đóng" onClick={() => ref.current?.close()} className="grid size-9 place-items-center rounded-full hover:bg-hover">
              <X className="size-5" aria-hidden />
            </button>
          </div>
        )}
        {open ? <div className={bare ? "p-4" : "px-5 pb-5"}>{children}</div> : null}
      </dialog>
    </>
  );
}
