"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Expand, Maximize2, Minimize2, X } from "lucide-react";
import { cn } from "@/lib/utils";

const KEY = "hana.account.panelWidth";
const KEY_CONTACT = "hana.contact.panelWidth";
const KEY_OPP = "hana.opportunity.panelWidth";
const MIN = 420;

/**
 * Thanh Customer 360 bên phải: không tải lại trang; kéo mép trái để đổi kích thước, nút thu gọn / mở rộng, mở thành trang đầy đủ.
 * Esc đóng (ưu tiên đóng cửa sổ con đang mở) và trả tiêu điểm về dòng khách hàng vừa xem. Trên màn hình hẹp là ngăn trượt phủ toàn chiều ngang.
 */
export function PanelShell({ id, closeHref, fullHref, title, children, kind = "account" }: { id: string; closeHref: string; fullHref: string; title: string; children: React.ReactNode; kind?: "account" | "contact" | "opportunity" | "quote" | "contract" | "order" }) {
  const storeKey = kind === "contact" ? KEY_CONTACT : kind === "opportunity" ? KEY_OPP : kind === "account" ? KEY : `hana.${kind}.panelWidth`;
  const router = useRouter();
  const [w, setW] = useState<number | null>(null);
  const ref = useRef<HTMLElement>(null);
  const drag = useRef(false);

  useEffect(() => {
    try { const s = Number(localStorage.getItem(storeKey)); if (s >= MIN) setW(s); } catch { /* không có localStorage: dùng mặc định */ }
  }, [storeKey]);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); }, [id]);

  const close = useCallback(() => {
    router.replace(closeHref, { scroll: false });
    requestAnimationFrame(() => requestAnimationFrame(() => (document.querySelector(`[data-row-id="${id}"] [data-open], [data-card-id="${id}"] [data-open]`) as HTMLElement | null)?.focus()));
  }, [router, closeHref, id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); close(); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [close]);

  const setWidth = (n: number) => { const v = Math.min(Math.max(n, MIN), Math.round(window.innerWidth * 0.95)); setW(v); try { localStorage.setItem(storeKey, String(v)); } catch { /* bỏ qua */ } };
  const onDown = (e: React.PointerEvent) => { drag.current = true; (e.target as HTMLElement).setPointerCapture(e.pointerId); };
  const onMove = (e: React.PointerEvent) => { if (drag.current) setWidth(window.innerWidth - e.clientX); };
  const onUp = () => { drag.current = false; };
  const wide = (w ?? 0) >= 760;

  return (
    <>
      <div className="fixed inset-0 z-30 bg-black/25 xl:hidden" onClick={close} aria-hidden />
      <aside ref={ref} tabIndex={-1} role="dialog" aria-label={`Chi tiết ${({ contact: "liên hệ", opportunity: "cơ hội", account: "khách hàng", quote: "báo giá", contract: "hợp đồng", order: "đơn hàng" } as const)[kind]} ${title}`} data-testid={`${kind}-panel-shell`}
        style={w ? { width: `min(${w}px, 100vw)` } : undefined}
        className={cn("fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l bg-background shadow-[var(--shadow-pop)] outline-none sm:w-[min(640px,100vw)]")}>
        <div role="separator" aria-orientation="vertical" aria-label="Kéo để đổi độ rộng" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
          className="absolute inset-y-0 left-0 hidden w-1.5 cursor-col-resize hover:bg-primary/30 sm:block" data-testid="panel-resize" />
        <div className="flex items-center justify-end gap-1 border-b bg-card px-3 py-2">
          <button type="button" onClick={() => setWidth(wide ? 560 : 900)} aria-label={wide ? "Thu gọn thanh chi tiết" : "Mở rộng thanh chi tiết"} className="hidden size-8 place-items-center rounded-lg hover:bg-muted sm:grid" data-testid="panel-toggle-size">
            {wide ? <Minimize2 className="size-4" aria-hidden /> : <Maximize2 className="size-4" aria-hidden />}
          </button>
          <Link href={fullHref} aria-label="Mở thành trang chi tiết toàn màn hình" className="grid size-8 place-items-center rounded-lg hover:bg-muted" data-testid="panel-full"><Expand className="size-4" aria-hidden /></Link>
          <button type="button" onClick={close} aria-label="Đóng (Esc)" className="grid size-8 place-items-center rounded-lg hover:bg-muted" data-testid="panel-close"><X className="size-4" aria-hidden /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto" data-testid={`${kind}-panel`}>{children}</div>
      </aside>
    </>
  );
}
