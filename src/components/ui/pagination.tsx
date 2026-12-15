import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** Dãy số trang gọn: 1 … 4 5 [6] 7 8 … 20 */
export function pageList(page: number, pages: number): (number | "gap")[] {
  const keep = new Set([1, pages, page - 1, page, page + 1]);
  if (page <= 3) { keep.add(2); keep.add(3); keep.add(4); }
  if (page >= pages - 2) { keep.add(pages - 1); keep.add(pages - 2); keep.add(pages - 3); }
  const nums = [...keep].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  const out: (number | "gap")[] = [];
  nums.forEach((n, i) => { if (i && n - (nums[i - 1] ?? 0) > 1) out.push("gap"); out.push(n); });
  return out;
}

const cell = "grid h-9 min-w-9 place-items-center rounded-xl border border-transparent px-2 text-sm tabular-nums transition-shadow";

/**
 * Phân trang bằng liên kết (chạy được ở trang máy chủ, tải lại giữ nguyên trang).
 * `href(n)` trả về địa chỉ của trang n; kiểu hiển thị theo bản mẫu: nút nổi, trang hiện tại lõm.
 */
export function Pagination({ page, pages, total, size, href, label = "mục" }: { page: number; pages: number; total: number; size: number; href: (page: number) => string; label?: string }) {
  if (pages <= 1) return null;
  const from = (page - 1) * size + 1;
  const to = Math.min(total, page * size);
  const nav = (to: number, disabled: boolean, name: string, icon: React.ReactNode) =>
    disabled
      ? <span className={cn(cell, "pointer-events-none text-muted-foreground opacity-50")} aria-disabled="true" aria-label={name}>{icon}</span>
      : <Link href={href(to)} scroll={false} aria-label={name} className={cn(cell, "[background:var(--raised-background)] shadow-[var(--button-shadow)] hover:shadow-[var(--button-hover-shadow)]")}>{icon}</Link>;
  return (
    <nav aria-label="Phân trang" data-testid="pagination" className="flex flex-wrap items-center justify-between gap-3 py-1">
      <p className="text-sm text-muted-foreground tabular-nums" data-testid="pagination-range">Hiển thị {from}–{to} / {total} {label}</p>
      <ul className="flex flex-wrap items-center gap-1.5">
        <li>{nav(page - 1, page <= 1, "Trang trước", <ChevronLeft className="size-4" aria-hidden />)}</li>
        {pageList(page, pages).map((n, i) => (
          <li key={n === "gap" ? `g${i}` : n}>
            {n === "gap" ? <span className={cn(cell, "text-muted-foreground")} aria-hidden>…</span>
              : n === page ? <span className={cn(cell, "font-semibold text-primary [background:var(--recessed-background)] shadow-[var(--inset-shadow)]")} aria-current="page" aria-label={`Trang ${n}`}>{n}</span>
              : <Link href={href(n)} scroll={false} aria-label={`Trang ${n}`} className={cn(cell, "[background:var(--raised-background)] shadow-[var(--button-shadow)] hover:shadow-[var(--button-hover-shadow)]")}>{n}</Link>}
          </li>
        ))}
        <li>{nav(page + 1, page >= pages, "Trang sau", <ChevronRight className="size-4" aria-hidden />)}</li>
      </ul>
    </nav>
  );
}
