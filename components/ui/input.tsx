import { cn } from "@/lib/utils";
import { InputHTMLAttributes, forwardRef } from "react";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, type = "text", ...props }, ref) {
    return (
      <input
        ref={ref}
        type={type}
        className={cn(
          "h-12 w-full rounded-[10px] border border-control bg-surface px-3.5 text-base transition-colors placeholder:text-muted-foreground hover:border-foreground/60 focus:border-you",
          className,
        )}
        {...props}
      />
    );
  },
);
