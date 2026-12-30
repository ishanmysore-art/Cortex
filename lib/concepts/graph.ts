import type { SupabaseClient } from "@supabase/supabase-js";
import type { TypedIdea } from "@/lib/concepts/typed";
import { listKnowledgeStates } from "@/lib/knowledge";

export type GraphNode = {
  id: string;
  label: string;
  documents: number;
  answers: number;
  /** An idea unless it says otherwise. */
  kind?: "document";
  /** Set when the user has brought it up themselves. */
  typed?: {
    times: number;
    /** 0 for the idea they brought up last. */
    recency: number;
    /** Where they last did. Null when it was only a thing to remember. */
    conversationId: string | null;
  };
};
/** Two ideas found together. `weight` counts the passages and messages they share. */
export type GraphEdge = {
  a: string;
  b: string;
  weight: number;
  /** Drawn by Cortex between two documents, rather than counted. */
  kind?: "connection";
};
export type ConceptGraph = { nodes: GraphNode[]; edges: GraphEdge[] };

/** Something the user typed, and the ideas in it. */
export type TypedEntry = { at: string; conversationId: string | null; ideas: TypedIdea[] };

const MAX_TYPED_IDEAS = 60;

/** The ideas brought up most recently, newest first. */
export function recentTypedKeys(entries: TypedEntry[], limit = MAX_TYPED_IDEAS): string[] {
  const latest = [...entries].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return [...new Set(latest.flatMap((entry) => entry.ideas.map((idea) => idea.key)))].slice(0, limit);
}

const otherNumber = (key: string) => (key.endsWith("s") ? key.slice(0, -1) : `${key}s`);

/**
 * Puts "whale" and "whales" under one key, but only when both are really there,
 * so that "bias" is never taken for the plural of something.
 */
function foldPlurals(entries: TypedEntry[], documentKeys: Map<string, string>): TypedEntry[] {
  const typed = new Set(entries.flatMap((entry) => entry.ideas.map((idea) => idea.key)));
  const fold = (key: string) => {
    const other = otherNumber(key);
    if (documentKeys.has(key)) return key;
    return documentKeys.has(other) || (key.endsWith("s") && typed.has(other)) ? other : key;
  };
  return entries.map((entry) => ({ ...entry, ideas: entry.ideas.map((idea) => ({ ...idea, key: fold(idea.key) })) }));
}

/**
 * Adds what the user typed to the ideas from their documents.
 *
 * An idea found in both is one idea. Two typed together are joined, as two in
 * the same passage are.
 */
export function addTyped(graph: ConceptGraph, nodeIdByKey: Map<string, string>, typed: TypedEntry[]): ConceptGraph {
  const entries = foldPlurals(typed, nodeIdByKey);
  const latest = [...entries].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const keys = recentTypedKeys(entries);
  const idOf = new Map(keys.map((key) => [key, nodeIdByKey.get(key) ?? `typed:${key}`]));
  const nodes = new Map(graph.nodes.map((node) => [node.id, { ...node }]));

  keys.forEach((key, recency) => {
    const id = idOf.get(key)!;
    const saying = latest.filter((entry) => entry.ideas.some((idea) => idea.key === key));
    const label = saying[0].ideas.find((idea) => idea.key === key)!.label;
    const node = nodes.get(id) ?? { id, label, documents: 0, answers: 0 };
    nodes.set(id, {
      ...node,
      typed: { times: saying.length, recency, conversationId: saying.find((entry) => entry.conversationId)?.conversationId ?? null },
    });
  });

  const pair = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const edges = new Map(graph.edges.map((edge) => [pair(edge.a, edge.b), { ...edge }]));
  for (const entry of latest) {
    const ids = [...new Set(entry.ideas.flatMap((idea) => idOf.get(idea.key) ?? []))];
    ids.forEach((a, n) => {
      for (const b of ids.slice(n + 1)) {
        const edge = edges.get(pair(a, b));
        if (edge) edge.weight += 1;
        else edges.set(pair(a, b), { a, b, weight: 1 });
      }
    });
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

type TypedRow = {
  ideas: TypedIdea[];
  created_at: string;
  messages: { conversation_id: string; created_at: string } | null;
  memories: { status: string; created_at: string } | null;
};

async function loadTyped(supabase: SupabaseClient): Promise<TypedEntry[]> {
  const { data, error } = await supabase
    .from("typed_ideas")
    .select("ideas, created_at, messages(conversation_id, created_at), memories(status, created_at)")
    .neq("ideas", "[]")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) console.error("[concepts] loading typed ideas failed:", error.message);
  return ((data ?? []) as unknown as TypedRow[])
    .filter((row) => !row.memories || row.memories.status === "active")
    .map((row) => ({
      at: row.messages?.created_at ?? row.memories?.created_at ?? row.created_at,
      conversationId: row.messages?.conversation_id ?? null,
      ideas: row.ideas,
    }));
}

/** The user's ideas and which of them appear together. RLS scopes every read. */
export async function loadConceptGraph(supabase: SupabaseClient, limit = 40): Promise<ConceptGraph> {
  const [typed, { states: common }, { data, error }] = await Promise.all([
    loadTyped(supabase),
    listKnowledgeStates(supabase, { limit }),
    supabase
      .from("concept_edges")
      .select("from_concept_id, to_concept_id, evidence_count")
      .order("evidence_count", { ascending: false })
      .limit(400),
  ]);
  if (error) console.error("[concepts] edge lookup failed:", error.message);

  // Something they typed may be in a document without being among its commonest.
  const have = new Set(common.map((state) => state.canonicalKey));
  const missing = recentTypedKeys(typed).flatMap((key) => [key, otherNumber(key)]).filter((key) => !have.has(key));
  const { states: also } = missing.length > 0 ? await listKnowledgeStates(supabase, { limit: missing.length, canonicalKeys: missing }) : { states: [] };
  const states = [...common, ...also];

  const nodes = states.map((state) => ({
    id: state.conceptId,
    label: state.label,
    documents: state.encounterDocumentCount,
    answers: state.retrievalAnswerCount,
  }));
  const shown = new Set(nodes.map((node) => node.id));
  const edges = (data ?? [])
    .map((row) => ({
      a: row.from_concept_id as string,
      b: row.to_concept_id as string,
      weight: Number(row.evidence_count),
    }))
    .filter((edge) => shown.has(edge.a) && shown.has(edge.b));
  return addTyped({ nodes, edges }, new Map(states.map((state) => [state.canonicalKey, state.conceptId])), typed);
}

/** How many things the user typed have not been read for ideas yet. */
export async function countUnmapped(supabase: SupabaseClient): Promise<number> {
  const [messages, memories] = await Promise.all([
    supabase.from("messages").select("id, typed_ideas(id)", { count: "exact", head: true }).eq("role", "user").is("typed_ideas", null),
    supabase.from("memories").select("id, typed_ideas(id)", { count: "exact", head: true }).eq("status", "active").is("typed_ideas", null),
  ]);
  return (messages.count ?? 0) + (memories.count ?? 0);
}
