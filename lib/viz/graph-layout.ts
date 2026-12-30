export type LayoutNode = {
  id: string;
  label: string;
  /** Drawn without its label, so it needs room only for its mark. */
  isCompact?: boolean;
};

/** A mark on its own, big enough to point at. */
const COMPACT_BOX = { w: 32, h: 32 };
/** Rough space each kind needs to stay readable, in square pixels. */
const LABELLED_AREA = 13_000;
const COMPACT_AREA = 3_600;
export type LayoutEdge = { a: string; b: string; weight: number };
/** Centre and size of the box each idea occupies, label included. */
export type Placed = { id: string; x: number; y: number; w: number; h: number };

const CHAR_WIDTH = 7.4;
const LINE_HEIGHT = 17;
const MAX_LABEL_WIDTH = 132;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/**
 * What there is room to show: the best-connected, rather than a crush of all.
 *
 * Where documents would fill the map by themselves they lose their labels, so
 * the ideas that join them still fit. What the user brought up lately keeps its
 * place even when nothing connects to it yet.
 */
export function fitGraph<T extends { id: string; label: string; kind?: "document"; typed?: { recency: number } }>(
  nodes: T[],
  edges: LayoutEdge[],
  { width, height }: { width: number; height: number },
): Array<T & LayoutNode> {
  const area = width * height;
  const degree = new Map<string, number>();
  for (const edge of edges) {
    degree.set(edge.a, (degree.get(edge.a) ?? 0) + 1);
    degree.set(edge.b, (degree.get(edge.b) ?? 0) + 1);
  }
  const ranked = [...nodes].sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0));
  const documents = ranked.filter((node) => node.kind === "document");
  const room = Math.max(6, Math.floor(area / LABELLED_AREA));
  const lately = ranked
    .filter((node) => node.typed)
    .sort((a, b) => a.typed!.recency - b.typed!.recency)
    .slice(0, Math.ceil(room / 2));
  const ideas = [...lately, ...ranked.filter((node) => node.kind !== "document" && !lately.includes(node))];
  if (documents.length <= room / 2) return [...documents, ...ideas].slice(0, room);
  return [
    ...ideas.slice(0, Math.max(6, Math.floor(room / 2))),
    ...documents.slice(0, Math.max(6, Math.floor(area / 2 / COMPACT_AREA))).map((node) => ({ ...node, isCompact: true })),
  ];
}

function labelBox(label: string) {
  const longestWord = Math.max(...label.split(" ").map((word) => word.length)) * CHAR_WIDTH;
  const width = Math.min(label.length * CHAR_WIDTH, Math.max(MAX_LABEL_WIDTH, longestWord));
  const lines = Math.ceil((label.length * CHAR_WIDTH * 1.15) / width);
  return { w: width + 18, h: 26 + lines * LINE_HEIGHT };
}

/**
 * Places ideas so that connected ones sit together and no labels collide.
 *
 * Pure and free of randomness: the same material always gives the same map, so
 * an idea is where the user left it.
 */
export function layoutGraph(
  nodes: LayoutNode[],
  edges: LayoutEdge[],
  { width, height }: { width: number; height: number },
): Placed[] {
  const placed: Placed[] = nodes.map((node, n) => {
    const radius = Math.sqrt((n + 0.5) / nodes.length) * 0.42;
    return {
      id: node.id,
      x: width * (0.5 + radius * Math.cos(n * GOLDEN_ANGLE)),
      y: height * (0.5 + radius * Math.sin(n * GOLDEN_ANGLE)),
      ...(node.isCompact ? COMPACT_BOX : labelBox(node.label)),
    };
  });
  const index = new Map(placed.map((item, n) => [item.id, n]));
  const links = edges.flatMap((edge) => {
    const a = index.get(edge.a);
    const b = index.get(edge.b);
    return a === undefined || b === undefined ? [] : [[a, b] as const];
  });
  const ideal = Math.sqrt((width * height) / Math.max(nodes.length, 1)) * 0.8;

  const keepInside = (item: Placed) => {
    item.x = Math.min(Math.max(item.x, item.w / 2), width - item.w / 2);
    item.y = Math.min(Math.max(item.y, item.h / 2), height - item.h / 2);
  };
  const separate = () => {
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        const p = placed[i];
        const q = placed[j];
        const overlapX = (p.w + q.w) / 2 - Math.abs(p.x - q.x);
        const overlapY = (p.h + q.h) / 2 - Math.abs(p.y - q.y);
        if (overlapX <= 0 || overlapY <= 0) continue;
        // Along whichever way is the shorter trip out.
        if (overlapX < overlapY) {
          const push = (p.x <= q.x ? -1 : 1) * (overlapX / 2 + 0.5);
          p.x += push;
          q.x -= push;
        } else {
          const push = (p.y <= q.y ? -1 : 1) * (overlapY / 2 + 0.5);
          p.y += push;
          q.y -= push;
        }
      }
    }
    placed.forEach(keepInside);
  };

  for (let step = 0; step < 260; step += 1) {
    const heat = ideal * 0.12 * (1 - step / 260);
    const force = placed.map((item) => ({
      x: (width / 2 - item.x) * 0.045,
      y: (height / 2 - item.y) * 0.045 * (width / height),
    }));
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        const dx = placed[i].x - placed[j].x;
        const dy = placed[i].y - placed[j].y;
        const distance = Math.max(Math.hypot(dx, dy), 1);
        // Only neighbours push, or the whole map ends up against its edges.
        if (distance > ideal * 2) continue;
        const push = (ideal * ideal) / (distance * distance);
        force[i].x += dx * push * 0.1;
        force[i].y += dy * push * 0.1;
        force[j].x -= dx * push * 0.1;
        force[j].y -= dy * push * 0.1;
      }
    }
    for (const [a, b] of links) {
      const dx = placed[b].x - placed[a].x;
      const dy = placed[b].y - placed[a].y;
      const pull = Math.hypot(dx, dy) / ideal * 0.05;
      force[a].x += dx * pull;
      force[a].y += dy * pull;
      force[b].x -= dx * pull;
      force[b].y -= dy * pull;
    }
    placed.forEach((item, n) => {
      const size = Math.max(Math.hypot(force[n].x, force[n].y), 0.001);
      const move = Math.min(size, heat) / size;
      item.x += force[n].x * move;
      item.y += force[n].y * move;
      keepInside(item);
    });
    if (step > 120) separate();
  }
  // Settling gathers everything into a circle. With this much to show, the rest
  // of the map is needed too, so it is stretched to fill it.
  if (nodes.some((node) => node.isCompact)) {
    for (const [at, length] of [["x", width], ["y", height]] as const) {
      const order = [...placed].sort((p, q) => p[at] - q[at]);
      // Half by position and half by rank, which evens out the crowded middle.
      const low = order[0][at];
      const span = Math.max(order[order.length - 1][at] - low, 1);
      order.forEach((item, n) => {
        item[at] = length * (0.03 + 0.94 * (((item[at] - low) / span) * 0.5 + (n / Math.max(order.length - 1, 1)) * 0.5));
      });
    }
  }
  for (let pass = 0; pass < 400; pass += 1) separate();
  return placed;
}
