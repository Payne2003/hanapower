"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Smile } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type EmojiItem = { char: string; keywords: string };
type Category = { id: string; label: string; icon: string; items: EmojiItem[] };

const CATEGORIES: Category[] = [
  {
    id: "cam-xuc",
    label: "Cảm xúc",
    icon: "😀",
    items: [
      { char: "😀", keywords: "cuoi vui grin smile" },
      { char: "😄", keywords: "cuoi tuoi happy laugh" },
      { char: "😊", keywords: "mim cuoi than thien blush" },
      { char: "😁", keywords: "rang ro haha grin" },
      { char: "😂", keywords: "cuoi ra nuoc mat lol haha" },
      { char: "🤣", keywords: "cuoi lan lon rofl" },
      { char: "😉", keywords: "nhay mat wink" },
      { char: "😍", keywords: "yeu thich tim heart eyes" },
      { char: "🥰", keywords: "thuong men tim love" },
      { char: "🤩", keywords: "ngac nhien tuyet voi star" },
      { char: "😎", keywords: "ngau kinh ram cool" },
      { char: "🥳", keywords: "chuc mung tiec party" },
      { char: "🤔", keywords: "suy nghi thac mac think" },
      { char: "😅", keywords: "ngai mo hoi sweat" },
      { char: "😮", keywords: "o bat ngo wow" },
      { char: "😢", keywords: "buon khoc sad" },
      { char: "😭", keywords: "khoc to cry" },
      { char: "😤", keywords: "co gang quyet tam" },
      { char: "🙏", keywords: "cam on nho va pray thanks" },
      { char: "👏", keywords: "vo tay khen ngoi clap" },
      { char: "🙌", keywords: "hoan ho tuyet voi" },
      { char: "🫶", keywords: "tha tim cam on" },
      { char: "🤗", keywords: "om chao don hug" },
      { char: "🫡", keywords: "nghiem chao san sang salute" },
    ],
  },
  {
    id: "cong-viec",
    label: "Công việc",
    icon: "🎬",
    items: [
      { char: "👍", keywords: "thich ok dong y like" },
      { char: "👎", keywords: "khong thich dislike" },
      { char: "👌", keywords: "ok chuan nhat tri" },
      { char: "🤝", keywords: "bat tay hop tac deal" },
      { char: "💪", keywords: "co len manh me" },
      { char: "🔥", keywords: "nong hot chay lua" },
      { char: "⭐", keywords: "sao noi bat star" },
      { char: "🎉", keywords: "chuc mung hoan thanh" },
      { char: "💯", keywords: "100 diem tuyet doi" },
      { char: "✅", keywords: "xong hoan thanh duyet done check" },
      { char: "❌", keywords: "huy sai khong duoc" },
      { char: "⚠️", keywords: "canh bao chu y warning" },
      { char: "📌", keywords: "ghim luu y pin" },
      { char: "📎", keywords: "dinh kem tep clip" },
      { char: "🎬", keywords: "video quay dung phim" },
      { char: "🎥", keywords: "camera quay phim" },
      { char: "🎞️", keywords: "thuoc phim edit" },
      { char: "🎙️", keywords: "thu am voice micro" },
      { char: "🎧", keywords: "tai nghe am thanh" },
      { char: "💡", keywords: "y tuong sang tao idea" },
      { char: "📝", keywords: "kich ban ghi chu note" },
      { char: "📅", keywords: "lich ngay han calendar" },
      { char: "⏰", keywords: "gio deadline nhac nho" },
      { char: "🚀", keywords: "tang toc ra mat launch" },
    ],
  },
  {
    id: "ky-hieu",
    label: "Ký hiệu",
    icon: "❤️",
    items: [
      { char: "❤️", keywords: "tim do yeu thich heart" },
      { char: "🧡", keywords: "tim cam" },
      { char: "💛", keywords: "tim vang" },
      { char: "💚", keywords: "tim xanh la" },
      { char: "💙", keywords: "tim xanh duong" },
      { char: "💜", keywords: "tim tim" },
      { char: "👀", keywords: "dang xem kiem tra look" },
      { char: "☕", keywords: "ca phe nghi ngoi coffee" },
      { char: "🎯", keywords: "muc tieu chinh xac target" },
      { char: "🏆", keywords: "cup thanh tich award" },
      { char: "🔔", keywords: "thong bao chuong bell" },
      { char: "📞", keywords: "goi dien thoai call" },
      { char: "💬", keywords: "tin nhan trao doi" },
      { char: "✨", keywords: "lap lanh moi dep" },
      { char: "💻", keywords: "may tinh lam viec laptop" },
      { char: "📊", keywords: "bao cao bieu do chart" },
      { char: "📈", keywords: "tang truong views" },
      { char: "🎵", keywords: "nhac am thanh music" },
      { char: "📸", keywords: "chup anh hinh anh" },
      { char: "🔗", keywords: "lien ket link" },
      { char: "⏳", keywords: "dang cho thoi gian" },
      { char: "✍️", keywords: "viet sua noi dung" },
      { char: "🙋", keywords: "gio tay phat bieu" },
      { char: "👋", keywords: "chao tam biet wave" },
    ],
  },
];

export function EmojiPicker({
  onPick,
  label = "Chọn biểu tượng",
  align = "right",
  side = "top",
  icon,
  size = "icon",
  className,
}: {
  onPick: (emoji: string) => void;
  label?: string;
  align?: "left" | "right";
  side?: "top" | "bottom";
  icon?: React.ReactNode;
  size?: "icon" | "icon-sm";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<string>(CATEGORIES[0]!.id);
  const [query, setQuery] = useState("");
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!hostRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      return CATEGORIES.flatMap((c) => c.items).filter(
        (it) => it.char.includes(q) || it.keywords.includes(q),
      );
    }
    return CATEGORIES.find((c) => c.id === tab)?.items ?? CATEGORIES[0]!.items;
  }, [query, tab]);

  return (
    <div ref={hostRef} className={cn("relative", className)}>
      <Button
        type="button"
        size={size}
        variant="ghost"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {icon ?? <Smile />}
      </Button>
      {open ? (
        <div
          role="dialog"
          aria-label={label}
          className={cn(
            "fx-pop absolute z-40 w-72 rounded-2xl border border-transparent p-2.5 [background:var(--raised-background)] shadow-[var(--overlay-shadow)]",
            side === "top" ? "bottom-[calc(100%+0.5rem)]" : "top-[calc(100%+0.4rem)]",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm biểu tượng…"
              aria-label="Tìm biểu tượng"
              className="h-8 w-full rounded-lg border border-input bg-well pl-8 pr-2 text-xs"
            />
          </div>
          {!query.trim() ? (
            <div className="mb-2 flex gap-1" role="tablist" aria-label="Nhóm biểu tượng">
              {CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === c.id}
                  onClick={() => setTab(c.id)}
                  className={cn(
                    "flex-1 rounded-lg px-2 py-1 text-xs font-medium transition-colors",
                    tab === c.id
                      ? "text-primary [background:var(--recessed-background)] shadow-[var(--inset-shadow)]"
                      : "text-muted-foreground hover:bg-hover",
                  )}
                >
                  <span className="mr-1" aria-hidden>{c.icon}</span>
                  {c.label}
                </button>
              ))}
            </div>
          ) : null}
          {items.length === 0 ? (
            <p className="py-5 text-center text-xs text-muted-foreground">Không tìm thấy biểu tượng phù hợp.</p>
          ) : (
            <div className="grid max-h-48 grid-cols-8 gap-1 overflow-y-auto p-0.5">
              {items.map((it) => (
                <button
                  key={it.char}
                  type="button"
                  aria-label={`Chèn ${it.char}`}
                  onClick={() => {
                    onPick(it.char);
                    setOpen(false);
                    setQuery("");
                  }}
                  className="grid size-8 place-items-center rounded-lg text-lg transition-transform hover:scale-110 hover:bg-hover active:scale-95"
                >
                  {it.char}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
