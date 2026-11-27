import * as React from "react";
import { cn } from "@/lib/utils";

const BASE_CLASSES =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-none font-medium tracking-[-0.01em] transition-all duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none";

const VARIANT_CLASSES = {
  primary:
    "bg-[var(--brand-accent)] text-[#F4F5F6] border border-[#2363DC] hover:bg-[var(--brand-hover)] shadow-[0px_2px_3px_-1px_rgba(0,0,0,0.35),0px_1px_0px_0px_rgba(255,255,255,0.08)_inset]",
  secondary:
    "bg-surface text-ink border border-border hover:bg-subtle hover:border-border-strong shadow-[0px_2px_3px_-1px_rgba(0,0,0,0.28),0px_1px_0px_0px_rgba(25,28,33,0.02),0px_0px_0px_1px_rgba(25,28,33,0.08)]",
  ghost: "text-secondary hover:text-ink hover:bg-subtle",
  soft: "bg-brand-soft text-brand-text border border-brand-border hover:bg-[color-mix(in_srgb,var(--brand-accent)_26%,transparent)]",
  danger: "bg-rose-700 text-[#F4F5F6] border border-rose-500/50 hover:bg-rose-600",
} as const;

const SIZE_CLASSES = {
  sm: "h-9 px-3.5 text-[13.5px]",
  md: "h-10 px-4.5 text-[14px]",
  lg: "h-11 px-5 text-[15px]",
  icon: "h-9 w-9 p-0",
} as const;

export type ButtonVariant = keyof typeof VARIANT_CLASSES;
export type ButtonSize = keyof typeof SIZE_CLASSES;

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", ...props }, ref) => (
    <button
      ref={ref}
      className={cn(BASE_CLASSES, VARIANT_CLASSES[variant], SIZE_CLASSES[size], className)}
      {...props}
    />
  ),
);
Button.displayName = "Button";
