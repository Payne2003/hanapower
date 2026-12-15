import * as React from "react";
import { cn } from "@/lib/utils";

const tones = {
  info: "bg-info-bg text-info-ink",
  success: "bg-success-bg text-success-ink",
  warning: "bg-warning-bg text-warning-ink",
  error: "bg-danger-bg text-danger-ink border-[var(--danger-rim)]/40",
};

export function Alert({ tone = "info", className, ...props }: React.HTMLAttributes<HTMLDivElement> & { tone?: keyof typeof tones }) {
  return <div role={tone === "error" ? "alert" : "status"} className={cn("rounded-[0.8rem] border border-transparent px-3.5 py-2.5 text-sm leading-relaxed shadow-[var(--inset-shadow)]", tones[tone], className)} {...props} />;
}

export function EmptyState({ title, description, icon, children }: { title: string; description?: string; icon?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl bg-well px-6 py-12 text-center shadow-[var(--well-shadow)]">
      {icon ? <div className="mb-1 grid size-11 place-items-center rounded-full text-primary [background:var(--raised-background)] shadow-[var(--button-shadow)] [&_svg]:size-5">{icon}</div> : null}
      <p className="font-medium">{title}</p>
      {description ? <p className="max-w-md text-sm text-muted-foreground">{description}</p> : null}
      {children}
    </div>
  );
}
