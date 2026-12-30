import { describe, expect, it } from "vitest";
import { filterPalette, type PaletteItem } from "../lib/palette";
import { fitGraph, layoutGraph } from "../lib/viz/graph-layout";
import { oscillation, trajectory } from "../lib/viz/wilson-cowan";

describe("wilson-cowan", () => {
  it("settles into one repeating cycle", () => {
    const { samples } = oscillation();
    expect(Math.max(...samples) - Math.min(...samples)).toBeGreaterThan(0.15);
    // Drawn end to end, so the last sample must lead back into the first.
    expect(Math.abs(samples[0] - samples[samples.length - 1])).toBeLessThan(0.02);
  });

  it("reaches the same cycle from different starts", () => {
    const peak = (e: number, i: number) => Math.max(...trajectory(e, i, 4000).slice(2000).map((p) => p[0]));
    expect(peak(0.05, 0.4)).toBeCloseTo(peak(0.45, 0.02), 2);
  });
});

describe("layoutGraph", () => {
  const nodes = Array.from({ length: 26 }, (_, i) => ({ id: `n${i}`, label: i % 5 ? `concept ${i}` : "attention deficit hyperactivity disorder" }));
  const edges = nodes.slice(1).filter((_, i) => i % 3 !== 0).map((node, i) => ({ a: nodes[i % 7].id, b: node.id, weight: 1 }));
  const box = { width: 820, height: 640 };

  it("is the same every time", () => {
    expect(layoutGraph(nodes, edges, box)).toEqual(layoutGraph(nodes, edges, box));
  });

  it("keeps every label on the map and clear of the others", () => {
    const placed = layoutGraph(nodes, edges, box);
    for (const p of placed) {
      expect(p.x - p.w / 2).toBeGreaterThanOrEqual(0);
      expect(p.x + p.w / 2).toBeLessThanOrEqual(box.width);
      expect(p.y - p.h / 2).toBeGreaterThanOrEqual(0);
      expect(p.y + p.h / 2).toBeLessThanOrEqual(box.height);
    }
    const overlaps = placed.flatMap((p, i) =>
      placed.slice(i + 1).filter((q) => Math.abs(p.x - q.x) < (p.w + q.w) / 2 - 2 && Math.abs(p.y - q.y) < (p.h + q.h) / 2 - 2),
    );
    expect(overlaps).toEqual([]);
  });

  it("spreads a large folder across the map, and keeps it on it", () => {
    const size = { width: 1360, height: 550 };
    const documents = Array.from({ length: 188 }, (_, n) => ({ id: `d${n}`, label: `lecture ${n}`, kind: "document" as const }));
    const links = documents.flatMap((document, n) => [0, 1, 2, 3, 4].map((k) => ({ a: document.id, b: `n${(n * 7 + k * 5) % 26}`, weight: 1 })));
    const kept = fitGraph([...documents, ...nodes], links, size);
    const ids = new Set(kept.map((node) => node.id));
    const placed = layoutGraph(kept, links.filter((link) => ids.has(link.a) && ids.has(link.b)), size);
    const xs = placed.map((item) => item.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(size.width * 0.8);
    expect(placed.every((item) => item.y - item.h / 2 >= 0 && item.y + item.h / 2 <= size.height)).toBe(true);
  });

  it("handles an empty map and a single idea", () => {
    expect(layoutGraph([], [], box)).toEqual([]);
    expect(layoutGraph(nodes.slice(0, 1), [], box)).toHaveLength(1);
  });
});

describe("filterPalette", () => {
  const item = (label: string, kind: PaletteItem["kind"] = "idea"): PaletteItem => ({ id: label, label, kind, href: "/" });
  const items = [item("Notes", "page"), item("neural clock"), item("clinical research"), item("deep learning")];

  it("shows only pages and recent questions before anything is typed", () => {
    expect(filterPalette([...items, item("Is it?", "question")], "").map((i) => i.label)).toEqual(["Notes", "Is it?"]);
  });

  it("matches every word, in any order, and puts prefixes first", () => {
    expect(filterPalette(items, "clock neural").map((i) => i.label)).toEqual(["neural clock"]);
    expect(filterPalette([item("machine learning"), item("learning theory")], "learn").map((i) => i.label)).toEqual([
      "learning theory",
      "machine learning",
    ]);
  });
});
