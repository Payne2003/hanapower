"use client";
import { Plus } from "lucide-react";
import { CreateDialog } from "@/components/create-dialog";

/**
 * Trước đây là khối mở/đóng tại chỗ; nay là nút mở popup (giữ nguyên tên và tham số
 * để mọi nơi đang dùng đổi theo). `defaultOpen` không còn tác dụng.
 */
export function Disclosure({ summary, children, icon }: { summary: string; defaultOpen?: boolean; children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <CreateDialog label={summary} icon={icon ?? <Plus className="size-4" aria-hidden />} variant="outline" align="start" wide>
      {children}
    </CreateDialog>
  );
}
