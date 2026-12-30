"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";

export type ActionMenuItem = {
  label: string;
  /** What choosing it does, for actions whose name alone is ambiguous. */
  description: string;
  icon: ReactNode;
  onSelect: () => void;
};

/**
 * Secondary actions behind one button.
 *
 * A disclosure of ordinary buttons rather than an ARIA menu, so Tab works as it
 * does everywhere else. Escape closes it and returns focus to the button.
 */
export function ActionMenu({
  label,
  items,
  disabled,
}: {
  label: string;
  items: ActionMenuItem[];
  disabled?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setIsOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setIsOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen]);

  return (
    <div
      ref={root}
      className="relative"
      onBlur={(event) => {
        // Only when focus moves elsewhere on the page, not when it is lost.
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          setIsOpen(false);
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        disabled={disabled}
        onClick={() => setIsOpen(!isOpen)}
        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-elevated hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden />
      </button>
      {isOpen && (
        <div
          id={panelId}
          className="absolute right-0 top-full z-20 mt-1 w-64 rounded-xl border border-border bg-surface-elevated p-1 shadow-lg"
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                setIsOpen(false);
                trigger.current?.focus();
                item.onSelect();
              }}
              className="flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left transition-colors hover:bg-foreground/10"
            >
              <span className="mt-0.5 text-muted-foreground" aria-hidden>
                {item.icon}
              </span>
              <span>
                <span className="block text-sm font-medium">{item.label}</span>
                <span className="block text-xs text-muted-foreground">{item.description}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
