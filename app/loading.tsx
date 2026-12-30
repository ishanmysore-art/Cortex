import { Trace } from "@/components/brand/trace";

export default function Loading() {
  return (
    <main className="grid min-h-[60vh] flex-1 place-items-center" aria-label="Loading">
      <Trace className="w-28 animate-rise [animation-delay:200ms]" />
    </main>
  );
}
