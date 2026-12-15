import * as React from "react";
import { cn } from "@/lib/utils";

export function Badge({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn("hana-badge inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-[11.5px] leading-[1.35] font-semibold whitespace-nowrap", className)}
      {...props}
    />
  );
}
