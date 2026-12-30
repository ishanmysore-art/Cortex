import { cn } from "@/lib/utils";
import { trajectory } from "@/lib/viz/wilson-cowan";

const WIDTH = 640;
const HEIGHT = 640;

/** Starting points around the edge; each spirals onto the same loop. */
const STARTS: Array<[number, number]> = [
  [0.5, 0.0], [0.5, 0.12], [0.5, 0.24], [0.5, 0.36], [0.4, 0.46], [0.28, 0.46],
  [0.16, 0.46], [0.02, 0.4], [0.0, 0.28], [0.38, 0.0], [0.26, 0.0], [0.17, 0.12],
];

/** Close enough together to read as a curve, without thousands of points. */
const MIN_STEP = 0.006;

function thin(points: Array<[number, number]>) {
  let last = points[0];
  return points.filter((point, n) => {
    if (n > 0 && Math.hypot(point[0] - last[0], point[1] - last[1]) < MIN_STEP) return false;
    last = point;
    return true;
  });
}

const toPath = (points: Array<[number, number]>) =>
  `M${thin(points)
    .map(([e, i]) => `${((e / 0.52) * WIDTH).toFixed(1)} ${(HEIGHT - (i / 0.48) * HEIGHT).toFixed(1)}`)
    .join("L")}`;

/**
 * The oscillator seen as a map of its two populations: wherever activity starts,
 * it is drawn onto the same loop. Decorative.
 */
export function PhasePortrait({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox={`-8 -8 ${WIDTH + 16} ${HEIGHT + 16}`} fill="none" className={cn("overflow-visible", className)}>
      {STARTS.map(([e, i], n) => (
        <path
          key={n}
          d={toPath(trajectory(e, i, 900))}
          pathLength={1}
          strokeDasharray="1"
          stroke="var(--source)"
          strokeOpacity={0.55}
          strokeWidth="1.25"
          className="animate-draw"
          style={{ animationDelay: `${n * 70}ms` }}
        />
      ))}
      <path
        d={toPath(trajectory(0.1, 0.05, 6000).slice(4200))}
        pathLength={1}
        strokeDasharray="1"
        stroke="var(--you)"
        strokeWidth="3"
        strokeLinejoin="round"
        className="animate-draw"
        style={{ animationDelay: "900ms" }}
      />
    </svg>
  );
}
