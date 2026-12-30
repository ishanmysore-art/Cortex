import type { ReactNode } from "react";
import { PhasePortrait } from "@/components/brand/phase-portrait";

/** A full page with one thing to say and one thing to do. */
export function MessageScreen({ title, children, action }: { title: string; children: ReactNode; action: ReactNode }) {
  return (
    <main className="relative grid flex-1 items-center overflow-hidden px-4 py-24 sm:px-12 lg:px-24">
      <PhasePortrait className="absolute -right-24 top-1/2 hidden w-[38rem] -translate-y-1/2 opacity-60 md:block" />
      <div className="relative max-w-md">
        <h1 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">{title}</h1>
        <p className="mt-4 text-pretty text-lg leading-relaxed text-muted-foreground">{children}</p>
        <div className="mt-8">{action}</div>
      </div>
    </main>
  );
}
