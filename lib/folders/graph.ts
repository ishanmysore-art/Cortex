import { CONCEPTS_PER_DOCUMENT, type DocumentConcept } from "@/lib/concepts/by-document";
import type { ConceptGraph, GraphNode } from "@/lib/concepts/graph";
import type { Synthesis } from "@/lib/folders/types";

export type FolderIdea = { documentId: string; conceptId: string; label: string; mentions: number };

/** Each document's main ideas. They arrive most mentioned first. */
export function ideasByDocument(ideas: FolderIdea[]): Record<string, DocumentConcept[]> {
  const byDocument: Record<string, DocumentConcept[]> = {};
  for (const { documentId, conceptId, label, mentions } of ideas) {
    const concepts = (byDocument[documentId] ??= []);
    if (concepts.length < CONCEPTS_PER_DOCUMENT) concepts.push({ id: conceptId, label, mentionCount: mentions });
  }
  return byDocument;
}

/** "week 2/Sleep and memory.pdf" is "Sleep and memory" on the map. */
export function documentLabel(title: string, max = 30) {
  const name = (title.split("/").pop() ?? title).replace(/\.[a-z]{2,4}$/i, "").replace(/[_-]+/g, " ").trim() || title;
  return name.length > max ? `${name.slice(0, max - 1).trimEnd()}…` : name;
}

/** Short names, with the folder added where two files share one, as README often does. */
export function documentLabels(documents: Array<{ id: string; title: string }>): Map<string, string> {
  const uses = new Map<string, number>();
  for (const { title } of documents) uses.set(documentLabel(title), (uses.get(documentLabel(title)) ?? 0) + 1);
  return new Map(
    documents.map(({ id, title }) => {
      const label = documentLabel(title);
      const parent = title.split("/").at(-2);
      return [id, parent && uses.get(label)! > 1 ? `${label}, ${parent}` : label];
    }),
  );
}

/**
 * A folder as a map: its documents, joined by the ideas they share and by the
 * connections Cortex found between them.
 *
 * Ideas found in several documents come first, because they are what joins the
 * folder up. A document with none still gets its own main ideas, so nothing is
 * left floating without a hint of what it is about.
 */
export function folderGraph(
  documents: Array<{ id: string; title: string }>,
  ideas: FolderIdea[],
  connections: Synthesis["connections"],
  maxIdeas = 26,
): ConceptGraph {
  const known = new Set(documents.map((document) => document.id));
  const byConcept = new Map<string, FolderIdea[]>();
  for (const idea of ideas) {
    if (!known.has(idea.documentId)) continue;
    byConcept.set(idea.conceptId, [...(byConcept.get(idea.conceptId) ?? []), idea]);
  }
  const mentions = (group: FolderIdea[]) => group.reduce((sum, idea) => sum + idea.mentions, 0);
  const ranked = [...byConcept.values()].sort((a, b) => b.length - a.length || mentions(b) - mentions(a) || a[0].label.localeCompare(b[0].label));

  const shared = ranked.filter((group) => group.length > 1).slice(0, maxIdeas);
  const reach = new Map<string, number>();
  for (const idea of shared.flat()) reach.set(idea.documentId, (reach.get(idea.documentId) ?? 0) + 1);
  const chosen = [...shared];
  for (const group of ranked.filter((entry) => entry.length === 1)) {
    if (chosen.length >= maxIdeas) break;
    const count = reach.get(group[0].documentId) ?? 0;
    if (count >= 2) continue;
    reach.set(group[0].documentId, count + 1);
    chosen.push(group);
  }

  const labels = documentLabels(documents);
  const nodes: GraphNode[] = [
    ...documents.map(({ id }) => ({ id, label: labels.get(id)!, documents: 1, answers: 0, kind: "document" as const })),
    ...chosen.map((group) => ({ id: group[0].conceptId, label: group[0].label, documents: group.length, answers: 0 })),
  ];
  return {
    nodes,
    edges: [
      ...chosen.flat().map((idea) => ({ a: idea.documentId, b: idea.conceptId, weight: Math.min(idea.mentions, 6) })),
      ...connections
        .filter((connection) => known.has(connection.from) && known.has(connection.to))
        .map((connection) => ({ a: connection.from, b: connection.to, weight: 2, kind: "connection" as const })),
    ],
  };
}
