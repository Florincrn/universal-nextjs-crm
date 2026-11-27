import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = "text", ...props }, ref) => (
  <input
    ref={ref}
    type={type}
    className={cn(
      "flex h-11 w-full rounded-none border border-border bg-canvas px-3.5 text-[14.5px] text-ink placeholder:text-muted shadow-[0px_2px_3px_-1px_rgba(0,0,0,0.22),0px_0px_0px_1px_rgba(25,28,33,0.08)] transition-colors focus:border-[var(--brand-text)] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50",
      className,
    )}
    {...props}
  />
));
Input.displayName = "Input";

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("block text-[13.5px] font-medium text-ink", className)} {...props} />;
}

export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("animate-pulse rounded-none bg-subtle", className)} {...props} />;
}
