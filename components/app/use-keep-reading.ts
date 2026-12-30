import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { keepReading } from "@/app/actions/documents";

const REFRESH_MS = 3_000;
const NUDGE_EVERY = 5;

/** Keeps a page current while documents are read, and restarts reading that has stalled. */
export function useKeepReading(isUnfinished: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!isUnfinished) return;
    let ticks = 0;
    const timer = setInterval(() => {
      if (document.hidden) return;
      ticks += 1;
      if (ticks % NUDGE_EVERY === 0) void keepReading().catch(() => undefined);
      router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [isUnfinished, router]);
}
