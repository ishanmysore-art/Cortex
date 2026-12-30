import { PhasePortrait } from "@/components/brand/phase-portrait";
import { Wordmark } from "@/components/brand/wordmark";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(26rem,5fr)_7fr]">
      <div className="flex flex-col px-4 sm:px-10">
        <header className="flex h-20 items-center">
          <Wordmark href="/" />
        </header>
        <main className="flex flex-1 items-center pb-24">
          <div className="w-full max-w-sm animate-rise">{children}</div>
        </main>
      </div>
      <div className="hidden place-items-center overflow-hidden border-l border-border bg-surface lg:grid">
        <PhasePortrait className="w-[min(78%,44rem)]" />
      </div>
    </div>
  );
}
