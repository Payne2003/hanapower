"use client";
import { useRef } from "react";
import { UserPlus, X } from "lucide-react";
import { AccountCreateForm } from "@/components/account-forms";
import { buttonVariants } from "@/components/ui/button";

/** Nút "Tạo nhân viên" mở popup chứa biểu mẫu tạo tài khoản. */
export function CreateStaffDialog({ departments }: { departments: { id: string; name: string }[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" data-testid="create-staff" className={buttonVariants({})} onClick={() => ref.current?.showModal()}>
        <UserPlus aria-hidden />Tạo nhân viên
      </button>
      <dialog
        ref={ref}
        aria-labelledby="tao-nhan-vien-title"
        onClick={(e) => { if (e.target === ref.current) ref.current.close(); }}
        className="fx-pop m-auto w-[min(32rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[1.6rem] border border-transparent p-0 text-foreground [background:var(--raised-background)] shadow-[var(--overlay-shadow)] backdrop:bg-[var(--scrim)] backdrop:backdrop-blur-sm"
      >
        <div className="flex items-center justify-between gap-3 px-5 pb-2 pt-5">
          <h2 id="tao-nhan-vien-title" className="flex items-center gap-2.5 text-lg font-semibold">
            <span className="grid size-9 place-items-center rounded-full [background:var(--recessed-background)] shadow-[var(--inset-shadow)]"><UserPlus className="size-4" aria-hidden /></span>
            Tạo tài khoản nhân viên
          </h2>
          <button type="button" aria-label="Đóng" onClick={() => ref.current?.close()} className="grid size-9 place-items-center rounded-full hover:bg-hover">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        <div className="px-5 pb-5">
          <AccountCreateForm departments={departments} />
        </div>
      </dialog>
    </>
  );
}
