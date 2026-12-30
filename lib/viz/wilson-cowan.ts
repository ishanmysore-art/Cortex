/**
 * The Wilson–Cowan model: two coupled populations of neurons, one exciting and
 * one inhibiting. With these parameters it settles into a steady rhythm.
 *
 * It is what Cortex draws while it is working.
 */
const C1 = 16;
const C2 = 12;
const C3 = 15;
const C4 = 3;
const DRIVE = 1.25;
const STEP = 0.02;

const sigmoid = (x: number, gain: number, threshold: number) =>
  1 / (1 + Math.exp(-gain * (x - threshold))) - 1 / (1 + Math.exp(gain * threshold));

/** Excitatory and inhibitory activity over time from a starting point. */
export function trajectory(e: number, i: number, steps: number): Array<[number, number]> {
  const points: Array<[number, number]> = [];
  for (let n = 0; n < steps; n += 1) {
    points.push([e, i]);
    const de = -e + (1 - e) * sigmoid(C1 * e - C2 * i + DRIVE, 1.3, 4);
    const di = -i + (1 - i) * sigmoid(C3 * e - C4 * i, 2, 3.7);
    e += STEP * de;
    i += STEP * di;
  }
  return points;
}

/** Exactly one period of excitatory activity, so copies join without a seam. */
export function oscillation(): { samples: number[] } {
  const settled = trajectory(0.1, 0.05, 6000).slice(3000).map((point) => point[0]);
  const middle = (Math.max(...settled) + Math.min(...settled)) / 2;
  const rises = settled.flatMap((value, n) => (n > 0 && settled[n - 1] < middle && value >= middle ? [n] : []));
  return { samples: settled.slice(rises[0], rises[1]) };
}
