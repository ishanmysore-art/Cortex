"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ConceptGraph } from "@/lib/concepts/graph";
import { cn } from "@/lib/utils";
import { fitGraph, layoutGraph } from "@/lib/viz/graph-layout";

const PULSE_MS = 1100;
const ENTER_MS = 900;
const STAGGER_MS = 22;
/** Signals stop this long after the user last did anything. */
const IDLE_MS = 5000;
/** From the top of an idea's box to the middle of its dot. */
const DOT_OFFSET = 16;

type Pulse = { from: string; to: string; start: number };

/**
 * The user's ideas, joined where they share a passage.
 *
 * Ideas are ordinary buttons, so they can be read, tabbed to and selected; only
 * the lines and signals between them are drawn on the canvas.
 */
export function ConceptMap({
  graph,
  selected,
  onSelect,
  label = "Your ideas",
  className,
}: {
  graph: ConceptGraph;
  selected?: string | null;
  onSelect?: (id: string | null) => void;
  label?: string;
  className?: string;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const elements = useRef(new Map<string, HTMLElement>());
  const focus = useRef<string | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hovered, setHovered] = useState<string | null>(null);
  const active = hovered ?? selected ?? null;

  const { nodes, edges } = useMemo(() => {
    const kept = fitGraph(graph.nodes, graph.edges, size);
    const ids = new Set(kept.map((node) => node.id));
    return { nodes: kept, edges: graph.edges.filter((edge) => ids.has(edge.a) && ids.has(edge.b)) };
  }, [graph, size]);
  // A folder's map is about its documents; the other is about ideas.
  const counted = (all: ConceptGraph["nodes"]) => all.filter((node) => node.kind).length || all.length;
  const isTrimmed = counted(nodes) < counted(graph.nodes);
  const placed = useMemo(
    // Leaves a line at the bottom to say so when some are not shown.
    () => (size.width ? layoutGraph(nodes, edges, { ...size, height: size.height - (isTrimmed ? 26 : 0) }) : []),
    [nodes, edges, size, isTrimmed],
  );

  const near = useMemo(() => {
    if (!active) return null;
    const ids = new Set([active]);
    for (const edge of edges) {
      if (edge.a === active) ids.add(edge.b);
      if (edge.b === active) ids.add(edge.a);
    }
    return ids;
  }, [active, edges]);

  useEffect(() => {
    focus.current = active;
  }, [active]);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.round(entry.contentRect.width);
      const height = Math.round(entry.contentRect.height);
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const surface = canvas.current;
    const context = surface?.getContext("2d");
    if (!surface || !context || placed.length === 0) return;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    surface.width = size.width * scale;
    surface.height = size.height * scale;

    // Hundreds of lines at full strength run together into a solid block.
    const thin = Math.min(1, Math.sqrt(120 / Math.max(edges.length, 1)));
    let colours = { line: "", signal: "", inferred: "" };
    const readColours = () => {
      const style = getComputedStyle(surface);
      colours = { line: style.getPropertyValue("--control"), signal: style.getPropertyValue("--source"), inferred: style.getPropertyValue("--cortex") };
    };
    readColours();

    const position = new Map<string, { x: number; y: number }>();
    let pulses: Pulse[] = [];
    let nextPulse = ENTER_MS;
    let request = 0;
    let isVisible = false;
    const begin = performance.now();
    let lastActive = begin;
    const settled = ENTER_MS + placed.length * STAGGER_MS;

    function draw(now: number) {
      request = 0;
      const elapsed = now - begin;
      placed.forEach((item, n) => {
        const t = still ? 1 : Math.min(Math.max((elapsed - n * STAGGER_MS) / ENTER_MS, 0), 1);
        const eased = 1 - (1 - t) ** 4;
        const x = size.width / 2 + (item.x - size.width / 2) * eased;
        const y = size.height / 2 + (item.y - size.height / 2) * eased;
        position.set(item.id, { x, y: y - item.h / 2 + DOT_OFFSET });
        const element = elements.current.get(item.id);
        if (element) {
          element.style.transform = `translate(${x - item.w / 2}px, ${y - item.h / 2}px)`;
          element.style.visibility = t > 0 ? "visible" : "hidden";
        }
      });

      context!.setTransform(scale, 0, 0, scale, 0, 0);
      context!.clearRect(0, 0, size.width, size.height);
      const appear = still ? 1 : Math.min(elapsed / settled, 1);
      for (const edge of edges) {
        const a = position.get(edge.a)!;
        const b = position.get(edge.b)!;
        const lit = focus.current === edge.a || focus.current === edge.b;
        context!.globalAlpha = appear * (focus.current ? (lit ? 0.95 : 0.12 * thin) : 0.42 * thin);
        const isInferred = edge.kind === "connection";
        if (isInferred && !focus.current) context!.globalAlpha = appear * 0.75;
        context!.strokeStyle = isInferred ? colours.inferred : lit ? colours.signal : colours.line;
        context!.setLineDash(isInferred ? [5, 5] : []);
        context!.lineWidth = Math.min(0.8 + edge.weight * 0.35, 3);
        context!.beginPath();
        context!.moveTo(a.x, a.y);
        context!.lineTo(b.x, b.y);
        context!.stroke();
      }

      if (!still) {
        const isIdle = now - lastActive > IDLE_MS + settled;
        if (!isIdle && elapsed > nextPulse && edges.length > 0) {
          const around = focus.current ? edges.filter((e) => e.a === focus.current || e.b === focus.current) : [];
          // From the idea in hand to all it touches; otherwise one at a time.
          const firing = around.length ? around : [edges[Math.floor(Math.random() * edges.length)]];
          for (const edge of firing) {
            const outward = around.length ? edge.a === focus.current : Math.random() < 0.5;
            pulses.push({ from: outward ? edge.a : edge.b, to: outward ? edge.b : edge.a, start: elapsed });
          }
          nextPulse = elapsed + (around.length ? PULSE_MS * 1.3 : 750);
        }
        pulses = pulses.filter((pulse) => elapsed - pulse.start < PULSE_MS);
        context!.fillStyle = colours.signal;
        for (const pulse of pulses) {
          const t = (elapsed - pulse.start) / PULSE_MS;
          const from = position.get(pulse.from)!;
          const to = position.get(pulse.to)!;
          // A short tail, so direction reads at a glance.
          for (let tail = 0; tail < 7; tail += 1) {
            const at = t - tail * 0.02;
            if (at < 0) continue;
            const eased = at * at * (3 - 2 * at);
            context!.globalAlpha = (1 - tail / 7) * Math.min(1, (1 - t) * 5);
            context!.beginPath();
            context!.arc(from.x + (to.x - from.x) * eased, from.y + (to.y - from.y) * eased, 2.8 - tail * 0.3, 0, 7);
            context!.fill();
          }
        }
        if (!isIdle || pulses.length > 0) request = requestAnimationFrame(draw);
      }
    }

    const wake = () => {
      lastActive = performance.now();
      if (isVisible && !request) request = requestAnimationFrame(draw);
    };
    window.addEventListener("pointermove", wake, { passive: true });
    window.addEventListener("keydown", wake);

    const redraw = () => {
      readColours();
      wake();
    };
    scheme.addEventListener("change", redraw);
    // Nothing runs while the map is scrolled out of sight.
    const visible = new IntersectionObserver(([entry]) => {
      isVisible = entry.isIntersecting;
      cancelAnimationFrame(request);
      request = 0;
      if (isVisible) wake();
    });
    visible.observe(surface);
    return () => {
      cancelAnimationFrame(request);
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("keydown", wake);
      scheme.removeEventListener("change", redraw);
      visible.disconnect();
    };
  }, [placed, edges, size]);

  const isOfDocuments = graph.nodes.some((node) => node.kind);
  const boxes = new Map(placed.map((item) => [item.id, item]));

  return (
    <div ref={frame} className={cn("relative overflow-hidden", className)}>
      <canvas ref={canvas} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />
      <ul aria-label={label}>
        {nodes.map((node) => {
          const box = boxes.get(node.id);
          if (!box) return null;
          const isDocument = node.kind === "document";
          const isOnlyTyped = Boolean(node.typed) && node.documents === 0;
          const dot = isDocument ? 15 : isOnlyTyped ? 12 : Math.min(9 + node.documents * 3, node.typed ? 18 : 22);
          return (
            <li key={node.id}>
              <button
                type="button"
                ref={(element) => {
                  if (element) elements.current.set(node.id, element);
                  else elements.current.delete(node.id);
                }}
                aria-pressed={onSelect ? selected === node.id : undefined}
                onClick={() => onSelect?.(selected === node.id ? null : node.id)}
                onPointerEnter={(event) => event.pointerType === "mouse" && setHovered(node.id)}
                onPointerLeave={() => setHovered(null)}
                onFocus={() => setHovered(node.id)}
                onBlur={() => setHovered(null)}
                style={{ width: box.w, height: box.h, visibility: "hidden" }}
                className={cn(
                  "group absolute left-0 top-0 flex flex-col items-center rounded-xl text-[13px] leading-[17px] transition-[opacity,color] duration-200",
                  near && !near.has(node.id) ? "opacity-30" : "opacity-100",
                  active === node.id ? "z-10 font-medium text-foreground" : "text-foreground/85",
                )}
              >
                <span className="grid h-8 w-8 shrink-0 place-items-center">
                  <span
                    style={{ width: dot, height: dot }}
                    className={cn(
                      isDocument ? "rounded-[4px]" : isOnlyTyped ? "rotate-45 rounded-[2px]" : "rounded-full",
                      node.typed && !isOnlyTyped && "outline-2 outline-offset-2 outline-you",
                      isOnlyTyped ? "border-you bg-you" : "border-source",
                      "border-2 transition-[background,scale] duration-200 ease-(--ease-spring) group-hover:scale-125",
                      !isOnlyTyped && (active === node.id || isDocument || node.answers > 0 ? "bg-source" : "bg-background"),
                      active === node.id && "scale-125",
                    )}
                  />
                </span>
                <span className={cn("-mt-1 rounded bg-background px-1 text-center text-balance", isDocument && "font-medium text-foreground", node.isCompact && "pointer-events-none w-max max-w-48", node.isCompact && active !== node.id && "sr-only")}>
                  {isDocument && <span className="sr-only">Document: </span>}
                  {node.label}
                  {node.typed && <span className="sr-only">, from you</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {size.width > 0 && isTrimmed && (
        <p className="absolute bottom-1 left-4 bg-background px-1 text-xs text-muted-foreground sm:left-8">
          {isOfDocuments
            ? `The ${counted(nodes)} best connected of ${counted(graph.nodes)} documents`
            : `Showing ${counted(nodes)} of ${counted(graph.nodes)} ideas`}
        </p>
      )}
    </div>
  );
}
