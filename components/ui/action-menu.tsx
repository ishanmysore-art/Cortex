"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";

export type ActionMenuItem = {
  label: string;
  /** What choosing it does, for actions whose name alone is ambiguous. */
  description?: string;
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
  trigger: face,
  heading,
}: {
  label: string;
  /** What the button shows. Three dots unless given. */
  trigger?: ReactNode;
  heading?: string;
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
        className="inline-flex h-9 min-w-9 items-center justify-center rounded-[10px] text-muted-foreground transition duration-150 hover:bg-foreground/5 hover:text-foreground active:scale-95 disabled:pointer-events-none disabled:opacity-50 pointer-coarse:h-11 pointer-coarse:min-w-11"
      >
        {face ?? <MoreHorizontal className="h-5 w-5" aria-hidden />}
      </button>
      {isOpen && (
        <div
          id={panelId}
          className="absolute right-0 top-full z-20 mt-1 w-72 origin-top-right animate-pop rounded-xl border border-border bg-surface-elevated p-1 shadow-xl shadow-black/15"
        >
          {heading && <p className="truncate px-3 pb-1 pt-2 text-sm text-muted-foreground">{heading}</p>}
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                setIsOpen(false);
                trigger.current?.focus();
                item.onSelect();
              }}
              className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-foreground/5"
            >
              <span className="mt-0.5 text-muted-foreground" aria-hidden>
                {item.icon}
              </span>
              <span>
                <span className="block text-sm font-medium">{item.label}</span>
                {item.description && (
                  <span className="block text-sm text-muted-foreground">{item.description}</span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
