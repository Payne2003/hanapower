"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  filterBuiltinGifs,
  GIF_CATEGORIES,
  type BuiltinGif,
  type GifCategory,
} from "./gif-library";

export interface GifPickerProps {
  onPick: (gif: BuiltinGif) => void;
  onUploadFile?: (file: File) => void;
  disabled?: boolean;
  label?: string;
}

export function GifPicker({
  onPick,
  onUploadFile,
  disabled = false,
  label = "Chọn GIF",
}: GifPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<GifCategory>("tat-ca");
  const rootRef = useRef<HTMLDivElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const gifs = useMemo(() => filterBuiltinGifs(query, category), [query, category]);

  return (
    <div ref={rootRef} className="relative">
      <Button
        type="button"
        size="icon"
        variant="ghost"
        disabled={disabled}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Gửi GIF động"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="rounded border border-current/40 px-1 py-0.5 text-[10px] font-bold leading-none tracking-tight">
          GIF
        </span>
      </Button>

      {open ? (
        <div
          role="dialog"
          aria-label="Thư viện GIF"
          className="fx-pop absolute bottom-[calc(100%+0.5rem)] right-0 z-40 w-72 rounded-2xl border bg-card p-2.5 shadow-[var(--overlay-shadow)] sm:w-80"
        >
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm GIF (vỗ tay, thả tim, duyệt…)"
              aria-label="Tìm GIF"
              className="h-8 w-full rounded-lg border bg-background pl-8 pr-2.5 text-xs outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div className="mb-2 flex items-center gap-1 overflow-x-auto pb-1" role="tablist" aria-label="Nhóm GIF">
            {GIF_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={category === c.id}
                onClick={() => setCategory(c.id)}
                className={cn(
                  "shrink-0 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors",
                  category === c.id
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted/60 text-muted-foreground hover:bg-hover hover:text-foreground",
                )}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="grid max-h-60 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
            {gifs.length === 0 ? (
              <p className="col-span-2 py-6 text-center text-xs text-muted-foreground">Không tìm thấy GIF phù hợp</p>
            ) : (
              gifs.map((gif) => (
                <button
                  key={gif.id}
                  type="button"
                  aria-label={`Gửi GIF ${gif.title}`}
                  title={gif.title}
                  onClick={() => {
                    onPick(gif);
                    setOpen(false);
                  }}
                  className="group relative overflow-hidden rounded-xl border bg-background p-1 text-left transition hover:border-primary/60 hover:shadow-sm"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/gifs/${gif.file}`}
                    alt={gif.title}
                    loading="lazy"
                    className="h-20 w-full rounded-lg object-cover transition-transform duration-150 group-hover:scale-[1.03]"
                  />
                  <span className="mt-1 block truncate px-1 text-[11px] font-medium text-foreground">
                    {gif.title}
                  </span>
                </button>
              ))
            )}
          </div>

          {onUploadFile ? (
            <div className="mt-2 border-t pt-2">
              <input
                ref={uploadRef}
                type="file"
                hidden
                accept="image/gif"
                aria-label="Chọn tệp GIF từ máy"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) {
                    onUploadFile(file);
                    setOpen(false);
                  }
                }}
              />
              <button
                type="button"
                onClick={() => uploadRef.current?.click()}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary hover:bg-hover hover:text-primary"
              >
                <Upload className="size-3.5" />
                Tải GIF từ máy (.gif)
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
