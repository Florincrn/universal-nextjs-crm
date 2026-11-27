"use client";

import * as React from "react";
import { CaretDown, Check } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

export interface SelectOptionItem {
  value: string;
  label: string;
}

export interface SelectProps {
  id?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (e: { target: { value: string } }) => void;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
  children?: React.ReactNode;
}

function extractOptions(children: React.ReactNode): SelectOptionItem[] {
  const result: SelectOptionItem[] = [];
  React.Children.forEach(children, (child) => {
    if (
      React.isValidElement<{ value?: string; children?: React.ReactNode }>(child) &&
      child.type === "option"
    ) {
      const val = child.props.value !== undefined ? String(child.props.value) : "";
      const label =
        typeof child.props.children === "string" || typeof child.props.children === "number"
          ? String(child.props.children)
          : val;
      result.push({ value: val, label });
    }
  });
  return result;
}

/**
 * Custom 0px sharp dark-mode Select dropdown.
 * Guarantees pixel-perfect vertical centering and dark styling across all OS/browsers,
 * while accepting standard <option> children and value/onChange props.
 */
export function Select({
  id,
  value,
  defaultValue,
  onChange,
  disabled = false,
  compact = false,
  className,
  children,
}: SelectProps) {
  const options = React.useMemo(() => extractOptions(children), [children]);
  const [internalVal, setInternalVal] = React.useState(defaultValue ?? options[0]?.value ?? "");
  const currentValue = value !== undefined ? value : internalVal;
  const selected = options.find((o) => o.value === currentValue) ??
    options[0] ?? { value: "", label: "" };

  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function selectValue(nextVal: string) {
    if (value === undefined) setInternalVal(nextVal);
    onChange?.({ target: { value: nextVal } });
    setOpen(false);
  }

  return (
    <div ref={rootRef} className="relative w-full">
      <button
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-none border border-border bg-canvas text-left font-sans text-ink transition-colors hover:border-border-strong focus:border-[#1350C6] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer shadow-[0px_2px_3px_-1px_rgba(0,0,0,0.22),0px_0px_0px_1px_rgba(25,28,33,0.08)]",
          compact ? "h-9 px-3 text-[13.5px]" : "h-11 px-3.5 text-[14.5px]",
          open && "border-[#1350C6]",
          className,
        )}
      >
        <span className="truncate leading-none">{selected.label}</span>
        <CaretDown
          size={14}
          weight="bold"
          aria-hidden="true"
          className={cn(
            "shrink-0 text-secondary transition-transform duration-150",
            open && "rotate-180 text-ink",
          )}
        />
      </button>

      {open ? (
        <ul
          role="listbox"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto border border-border-strong bg-surface py-1 shadow-[0_2.8px_2.2px_rgba(0,0,0,0.08),0_12.5px_10px_rgba(0,0,0,0.2),0_41.8px_33.4px_rgba(0,0,0,0.35)]"
        >
          {options.map((opt) => {
            const isSelected = opt.value === currentValue;
            return (
              <li key={opt.value} role="option" aria-selected={isSelected}>
                <button
                  type="button"
                  onClick={() => selectValue(opt.value)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[14px] transition-colors cursor-pointer",
                    isSelected
                      ? "bg-subtle font-medium text-ink"
                      : "text-secondary hover:bg-subtle/60 hover:text-ink",
                  )}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected ? (
                    <Check size={14} weight="bold" className="shrink-0 text-[#1350C6]" />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
