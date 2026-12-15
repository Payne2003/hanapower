import * as React from "react";
import { cn } from "@/lib/utils";

const field =
  /* Ô nhập lõm (mẫu: .form-field input) */
  "min-w-0 w-full rounded-[0.8rem] border border-transparent bg-well [background:var(--recessed-background)] px-3 text-sm text-foreground shadow-[var(--inset-shadow)] transition-[box-shadow] placeholder:text-muted-foreground/80 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1 focus-visible:shadow-[var(--inset-shadow),0_0_0_4px_var(--focus-glow)] aria-[invalid=true]:border-[var(--danger-rim)] disabled:cursor-not-allowed disabled:opacity-60";

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(field, "h-10", className)} {...props} />;
}
export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(field, "min-h-[80px] py-2.5 leading-relaxed", className)} {...props} />;
}
export function Select({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(field, "select-chevron h-10 cursor-pointer", className)} {...props} />;
}
export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("text-[13px] font-medium leading-none text-foreground/90", className)} {...props} />;
}
export function Field({ label, htmlFor, hint, children, className }: {
  label: string; htmlFor: string; hint?: string; children: React.ReactNode; className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
