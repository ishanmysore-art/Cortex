import { cn } from "@/lib/utils";
import { oscillation } from "@/lib/viz/wilson-cowan";

const PERIOD = 44;
const HEIGHT = 20;
const COPIES = 5;

const path = (() => {
  const { samples } = oscillation();
  const low = Math.min(...samples);
  const range = Math.max(...samples) - low;
  const every = Math.max(1, Math.floor(samples.length / 40));
  const points = samples.filter((_, n) => n % every === 0);
  const steps = Array.from({ length: COPIES }, (_, copy) =>
    points.map((value, n) => {
      const x = (copy + n / points.length) * PERIOD;
      const y = HEIGHT - 2 - ((value - low) / range) * (HEIGHT - 4);
      return `${x.toFixed(1)} ${y.toFixed(1)}`;
    }),
  );
  return `M${steps.flat().join("L")}`;
})();

/** A running oscillation. Shown wherever Cortex is working on something. */
export function Trace({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("inline-block h-5 w-24 overflow-hidden text-cortex", className)}>
      <svg width={PERIOD * COPIES} height={HEIGHT} className="max-w-none">
        <path
          d={path}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinejoin="round"
          className="animate-[trace_1.1s_linear_infinite]"
          style={{ "--period": `-${PERIOD}px` } as React.CSSProperties}
        />
      </svg>
    </span>
  );
}
