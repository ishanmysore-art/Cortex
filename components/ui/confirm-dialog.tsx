"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

/** Asks before something large, or that cannot be undone. Escape and the first button decline. */
export function ConfirmDialog({
  title,
  description,
  confirmLabel,
  cancelLabel = "Keep it",
  variant = "danger",
  onConfirm,
  onClose,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  variant?: "danger" | "primary";
  onConfirm: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-labelledby="confirm-title"
      aria-describedby="confirm-description"
      className="m-auto w-[min(26rem,calc(100vw-2rem))] animate-pop rounded-2xl border border-border bg-surface-elevated p-6 text-foreground"
    >
      <h2 id="confirm-title" className="font-display text-xl font-semibold tracking-tight">{title}</h2>
      <p id="confirm-description" className="mt-2 text-pretty leading-relaxed text-muted-foreground">{description}</p>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" autoFocus onClick={() => ref.current?.close()}>{cancelLabel}</Button>
        <Button
          variant={variant}
          onClick={() => {
            onConfirm();
            ref.current?.close();
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
