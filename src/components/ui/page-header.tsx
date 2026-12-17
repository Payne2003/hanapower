import * as React from "react";
import { cn } from "@/lib/utils";
import { RollNumber } from "@/components/roll-number";

/** Tiêu đề trang thống nhất: tiêu đề + mô tả bên trái, nút thao tác bên phải (xuống dòng trên điện thoại). */
export function PageHeader({ title, description, actions, eyebrow, className }: {
  title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; eyebrow?: React.ReactNode; className?: string;
}) {
  // Tên trang đã hiện ở thanh trên trên máy tính (≥lg), nhưng vẫn cần hiện ở màn hình nhỏ và luôn giữ mô tả (số lượng, ngữ cảnh).
  const banner = className?.includes("studio-banner");
  if (!banner) {
    return (
      <header className={cn("flex flex-wrap items-center justify-between gap-2", !actions && !description && "lg:contents", className)}>
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight lg:sr-only">{title}</h1>
          {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {actions ? <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div> : null}
      </header>
    );
  }
  return (
    <header className={cn("flex flex-wrap items-end justify-between gap-x-5 gap-y-4 pb-5", className)}>
      <div className="min-w-0 flex-auto basis-64">
        {eyebrow ? <div className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">{eyebrow}</div> : null}
        <h1 className="text-[clamp(1.55rem,2.6vw,2.1rem)] leading-tight font-semibold tracking-tight [overflow-wrap:anywhere]">{title}</h1>
        {description ? <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/** Ô chỉ số: biểu tượng + nhãn + số. */
export function StatCard({ label, value, icon, tone = "green", hint, testId, href }: {
  label: string; value: React.ReactNode; icon?: React.ReactNode; tone?: "green" | "amber" | "sky" | "violet" | "orange" | "slate";
  hint?: string; testId?: string; href?: string;
}) {
  const tones = {
    green: "text-success-ink",
    amber: "text-warning-ink",
    sky: "text-info-ink",
    violet: "text-violet-ink",
    orange: "text-warning-ink",
    slate: "text-muted-foreground",
  };
  // Nhãn ở trên (đủ rộng, không bị chia vụn), số gọn ở góc dưới bên phải
  const body = (
    <div className="flex h-full min-w-0 flex-col gap-2 rounded-2xl border border-transparent bg-card [background:var(--raised-background)] p-3 shadow-[var(--shadow-card)] sm:gap-3 sm:p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-[11px] font-semibold leading-snug text-muted-foreground [overflow-wrap:anywhere] sm:text-xs">{label}</p>
        {icon ? <span className={cn("hidden size-7 shrink-0 place-items-center rounded-full [background:var(--recessed-background)] shadow-[var(--inset-shadow)] sm:grid [&_svg]:size-3.5", tones[tone])}>{icon}</span> : null}
      </div>
      <div className="mt-auto flex items-end justify-between gap-2">
        {hint ? <p className="min-w-0 text-[11px] leading-snug text-muted-foreground sm:text-xs">{hint}</p> : <span />}
        <p className="shrink-0 text-right text-lg leading-none font-semibold tracking-tight tabular-nums sm:text-xl" data-testid={testId}><RollNumber value={value} /></p>
      </div>
    </div>
  );
  return href ? <a href={href} className="block h-full min-w-0 rounded-2xl transition-transform hover:-translate-y-0.5">{body}</a> : body;
}

/** Ảnh đại diện: ảnh nếu có (src), nếu chưa có hoặc ảnh lỗi thì hiện chữ cái đầu. */
export function Avatar({ name, src, className }: { name: string | null | undefined; src?: string | null; className?: string }) {
  const n = (name ?? "?").trim();
  const parts = n.split(/\s+/);
  const initials = (parts.length > 1 ? parts[0]![0]! + parts[parts.length - 1]![0]! : n.slice(0, 2)).toUpperCase();
  const hues = [155, 200, 260, 30, 340, 90];
  const h = hues[[...n].reduce((s, c) => s + c.charCodeAt(0), 0) % hues.length];
  return (
    <span
      aria-hidden
      data-avatar={src ? "image" : "initials"}
      className={cn("hana-avatar relative inline-grid size-7 shrink-0 place-items-center overflow-hidden rounded-full text-[11px] font-semibold", className)}
      style={{ background: `oklch(var(--av-bg) 0.05 ${h})`, color: `oklch(var(--av-ink) 0.1 ${h})` }}
    >
      {initials}
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
      ) : null}
    </span>
  );
}
