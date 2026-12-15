import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/** Nút Soft UI (mẫu: .btn / .btn-primary / .icon-btn): mặt nổi, bấm xuống thành lõm. */
const buttonVariants = cva(
  "relative inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[0.8rem] border border-transparent text-sm font-medium transition-[box-shadow,color,background,transform] duration-150 disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 cursor-pointer active:scale-[0.98]",
  {
    variants: {
      variant: {
        default: "text-primary-foreground [background:var(--action-face)] shadow-[var(--button-shadow)] hover:shadow-[var(--button-hover-shadow)] hover:brightness-110 active:[background:var(--action-well)] active:shadow-[var(--inset-shadow)]",
        outline: "text-foreground [background:var(--raised-background)] shadow-[var(--button-shadow)] hover:shadow-[var(--button-hover-shadow)] active:[background:var(--recessed-background)] active:shadow-[var(--inset-shadow)]",
        secondary: "text-foreground [background:var(--raised-background)] shadow-[var(--button-shadow)] hover:text-primary active:[background:var(--recessed-background)] active:shadow-[var(--inset-shadow)]",
        ghost: "text-foreground hover:bg-hover active:shadow-[var(--inset-shadow)]",
        destructive: "bg-destructive text-primary-foreground shadow-[var(--button-shadow)] hover:opacity-90 active:shadow-[var(--inset-shadow)]",
        soft: "bg-primary-soft text-primary shadow-[var(--button-shadow)] hover:shadow-[var(--button-hover-shadow)] active:shadow-[var(--inset-shadow)]",
        link: "text-primary underline-offset-4 hover:underline active:scale-100",
      },
      size: {
        default: "h-10 px-4",
        sm: "h-8 px-3 text-xs rounded-[0.65rem]",
        lg: "h-11 px-6 text-base",
        icon: "size-10 rounded-full",
        "icon-sm": "size-8 rounded-full",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants>;

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return <button data-ripple="" className={cn(buttonVariants({ variant, size }), "overflow-hidden", className)} {...props} />;
}

export { buttonVariants };
