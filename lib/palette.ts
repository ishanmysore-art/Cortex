export type PaletteItem = {
  id: string;
  label: string;
  kind: "page" | "question" | "idea" | "document" | "folder";
  href: string;
};

const MAX_MATCHES = 12;

/** Pure: what the command bar lists for what has been typed so far. */
export function filterPalette(items: PaletteItem[], query: string): PaletteItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    const recent = items.filter((item) => item.kind === "question").slice(0, 4);
    return [...items.filter((item) => item.kind === "page"), ...recent];
  }
  return items
    .filter((item) => words.every((word) => item.label.toLowerCase().includes(word)))
    .map((item, order) => ({ item, order, late: item.label.toLowerCase().startsWith(words[0]) ? 0 : 1 }))
    .sort((a, b) => a.late - b.late || a.order - b.order)
    .slice(0, MAX_MATCHES)
    .map(({ item }) => item);
}
