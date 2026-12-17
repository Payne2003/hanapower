"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Clock, Search, Smile } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  EMOJI_CATEGORIES,
  filterEmojis,
  getEmojiEntry,
  type EmojiCategoryId,
} from "./emoji-library";

const RECENT_KEY = "hana-recent-emojis";
const DEFAULT_RECENT = ["👍", "❤️", "😂", "🔥", "🎉", "✅", "👏", "🚀"];

function readRecentEmojis(): string[] {
  if (typeof window === "undefined") return DEFAULT_RECENT;
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    if (!raw) return DEFAULT_RECENT;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_RECENT;
    const list = parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
    return list.length > 0 ? list.slice(0, 24) : DEFAULT_RECENT;
  } catch {
    return DEFAULT_RECENT;
  }
}

function saveRecentEmoji(char: string): string[] {
  const prev = readRecentEmojis();
  const next = [char, ...prev.filter((item) => item !== char)].slice(0, 24);
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Bỏ qua nếu bộ nhớ trình duyệt bị khóa
  }
  return next;
}

export interface EmojiPickerProps {
  onPick: (emoji: string) => void;
  label?: string;
  side?: "top" | "bottom";
  align?: "left" | "right";
  size?: "icon" | "icon-sm";
  icon?: ReactNode;
}

export function EmojiPicker({
  onPick,
  label = "Chọn biểu tượng",
  side = "top",
  align = "right",
  size = "icon",
  icon,
}: EmojiPickerProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<EmojiCategoryId>("cam-xuc");
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<string[]>(DEFAULT_RECENT);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setRecent(readRecentEmojis());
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

  const activeItems = useMemo(() => {
    if (query.trim()) return filterEmojis(query);
    if (tab === "gan-day") return recent.map(getEmojiEntry);
    return EMOJI_CATEGORIES.find((c) => c.id === tab)?.items ?? EMOJI_CATEGORIES[0]?.items ?? [];
  }, [query, recent, tab]);

  const activeTitle = useMemo(() => {
    if (query.trim()) return `Kết quả (${activeItems.length})`;
    if (tab === "gan-day") return "Dùng gần đây";
    return EMOJI_CATEGORIES.find((c) => c.id === tab)?.label ?? "";
  }, [activeItems.length, query, tab]);

  const handleSelect = (char: string) => {
    setRecent(saveRecentEmoji(char));
    onPick(char);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative">
      <Button
        type="button"
        size={size}
        variant="ghost"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={label}
        onClick={() => setOpen((v) => !v)}
      >
        {icon ?? <Smile />}
      </Button>

      {open ? (
        <div
          role="dialog"
          aria-label="Thư viện biểu tượng"
          className={cn(
            "fx-pop absolute z-40 w-72 rounded-2xl border bg-card p-2.5 shadow-[var(--overlay-shadow)] sm:w-80",
            side === "top" ? "bottom-[calc(100%+0.5rem)]" : "top-[calc(100%+0.35rem)]",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm trong 8 thư viện icon…"
              aria-label="Tìm biểu tượng"
              className="h-8 w-full rounded-lg border bg-background pl-8 pr-2.5 text-xs outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          {!query.trim() ? (
            <div className="mb-2 flex items-center gap-1 overflow-x-auto pb-1" role="tablist" aria-label="Thư viện biểu tượng">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "gan-day"}
                aria-label="Gần đây"
                title="Gần đây"
                onClick={() => setTab("gan-day")}
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-lg transition-colors",
                  tab === "gan-day" ? "bg-primary/15 text-primary ring-1 ring-primary/30" : "text-muted-foreground hover:bg-hover",
                )}
              >
                <Clock className="size-3.5" />
              </button>
              {EMOJI_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === c.id}
                  aria-label={c.label}
                  title={c.label}
                  onClick={() => setTab(c.id)}
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-lg text-base transition-colors",
                    tab === c.id ? "bg-primary/15 ring-1 ring-primary/30" : "hover:bg-hover",
                  )}
                >
                  {c.icon}
                </button>
              ))}
            </div>
          ) : null}

          <div className="mb-1.5 flex items-center justify-between px-0.5 text-[11px] font-medium text-muted-foreground">
            <span>{activeTitle}</span>
            <span>{activeItems.length} biểu tượng</span>
          </div>

          <div className="grid max-h-56 grid-cols-8 gap-1 overflow-y-auto pr-0.5">
            {activeItems.length === 0 ? (
              <p className="col-span-8 py-6 text-center text-xs text-muted-foreground">Không tìm thấy biểu tượng phù hợp</p>
            ) : (
              activeItems.map((it) => (
                <button
                  key={it.char}
                  type="button"
                  aria-label={`Chèn ${it.char}`}
                  title={it.label}
                  onClick={() => handleSelect(it.char)}
                  className="flex h-8 w-full items-center justify-center rounded-lg text-lg transition-transform hover:scale-110 hover:bg-hover active:scale-95"
                >
                  {it.char}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
