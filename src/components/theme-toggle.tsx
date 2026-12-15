"use client";
import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

type Theme = "light" | "dark";

/** Nút chuyển sáng/tối (theo .theme-toggle và js/theme.js của mẫu). Lưu lựa chọn vào localStorage "hana-theme". */
export function ThemeToggle({ className }: { className?: string }) {
  const [theme, setTheme] = useState<Theme | null>(null);
  const [motion, setMotion] = useState(false);

  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
  }, []);

  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    const apply = () => {
      document.documentElement.dataset.theme = next;
      setTheme(next);
    };
    try { localStorage.setItem("hana-theme", next); } catch { /* chế độ riêng tư: bỏ qua */ }
    const reduced = document.documentElement.dataset.motion === "reduced";
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (!reduced && typeof doc.startViewTransition === "function") doc.startViewTransition(apply);
    else apply();
    setMotion(true);
  };

  const dark = theme === "dark";
  const label = dark ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Giao diện tối"
      aria-pressed={dark}
      title={label}
      data-icon-motion={motion ? "in" : undefined}
      onAnimationEnd={() => setMotion(false)}
      className={cn(
        "theme-toggle grid size-10 shrink-0 cursor-pointer place-items-center rounded-full border border-transparent text-muted-foreground transition-[box-shadow,color] hover:text-foreground [background:var(--raised-background)] shadow-[var(--button-shadow)] hover:shadow-[var(--button-hover-shadow)] active:shadow-[var(--inset-shadow)]",
        className,
      )}
    >
      <span className="theme-icon-frame block size-[18px]" aria-hidden>
        <Sun className="theme-icon-sun size-full" />
        <Moon className="theme-icon-moon size-full" />
      </span>
    </button>
  );
}
