"use client";

import { useEffect, useRef, useState } from "react";
import { Calendar, FileSpreadsheet } from "lucide-react";

export function ExcelDailyPicker({
  baseUrl,
  defaultDay,
  label = "Chọn ngày xuất",
}: {
  baseUrl: string;
  defaultDay?: string;
  label?: string;
}) {
  const today = defaultDay || new Date().toISOString().slice(0, 10);
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(today);
  const [fromDay, setFromDay] = useState(`${today.slice(0, 7)}-01`);
  const [toDay, setToDay] = useState(today);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const sep = baseUrl.includes("?") ? "&" : "?";
  const singleHref = `${baseUrl}${sep}dinhdang=xlsx&ngay=${encodeURIComponent(day)}`;
  const rangeHref = `${baseUrl}${sep}dinhdang=xlsx&tu=${encodeURIComponent(fromDay)}&den=${encodeURIComponent(toDay)}`;
  const splitHref = `${baseUrl}${sep}dinhdang=xlsx&theongay=1`;

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="open-excel-daily-picker"
        className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-lg border bg-card px-3 text-sm font-medium hover:bg-muted"
      >
        <Calendar className="size-4" aria-hidden />
        {label}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Tùy chọn xuất Excel theo ngày"
          className="fx-pop absolute right-0 top-[calc(100%+0.4rem)] z-40 w-80 rounded-2xl border bg-card p-3.5 text-sm shadow-[var(--overlay-shadow)]"
        >
          <div className="mb-3 space-y-2 border-b pb-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Xuất 1 ngày cụ thể
            </p>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={day}
                onChange={(e) => setDay(e.target.value)}
                aria-label="Chọn 1 ngày"
                className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-2.5 text-xs"
              />
              <a
                href={singleHref}
                onClick={() => setOpen(false)}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary-hover"
              >
                <FileSpreadsheet className="size-3.5" aria-hidden />
                Tải Excel
              </a>
            </div>
          </div>

          <div className="mb-3 space-y-2 border-b pb-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Xuất theo khoảng ngày
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <label className="text-[11px] text-muted-foreground">
                Từ ngày
                <input
                  type="date"
                  value={fromDay}
                  onChange={(e) => setFromDay(e.target.value)}
                  className="mt-0.5 block h-8 w-full rounded-lg border border-input bg-background px-2 text-xs text-foreground"
                />
              </label>
              <label className="text-[11px] text-muted-foreground">
                Đến ngày
                <input
                  type="date"
                  value={toDay}
                  onChange={(e) => setToDay(e.target.value)}
                  className="mt-0.5 block h-8 w-full rounded-lg border border-input bg-background px-2 text-xs text-foreground"
                />
              </label>
            </div>
            <div className="flex gap-1.5">
              <a
                href={rangeHref}
                onClick={() => setOpen(false)}
                className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border bg-background px-2.5 text-xs font-medium hover:bg-muted"
              >
                <FileSpreadsheet className="size-3.5" aria-hidden />
                Gộp 1 bảng
              </a>
              <a
                href={`${rangeHref}&theongay=1`}
                onClick={() => setOpen(false)}
                className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border bg-background px-2.5 text-xs font-medium text-primary hover:bg-primary-soft/50"
              >
                <FileSpreadsheet className="size-3.5" aria-hidden />
                Chia từng ngày
              </a>
            </div>
          </div>

          <a
            href={splitHref}
            onClick={() => setOpen(false)}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary-soft px-3 py-2 text-xs font-semibold text-primary hover:opacity-90"
          >
            <FileSpreadsheet className="size-3.5" aria-hidden />
            Xuất toàn bộ chia tab theo từng ngày
          </a>
        </div>
      ) : null}
    </div>
  );
}
