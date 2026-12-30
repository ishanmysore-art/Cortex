import type { SupabaseClient } from "@supabase/supabase-js";
import { listKnowledgeStates } from "@/lib/knowledge";

export type GraphNode = {
  id: string;
  label: string;
  documents: number;
  answers: number;
  /** An idea unless it says otherwise. */
  kind?: "document";
};
/** Two ideas found in the same passage. `weight` counts those passages. */
export type GraphEdge = {
  a: string;
  b: string;
  weight: number;
  /** Drawn by Cortex between two documents, rather than counted. */
  kind?: "connection";
};
export type ConceptGraph = { nodes: GraphNode[]; edges: GraphEdge[] };

/** The user's ideas and which of them appear together. RLS scopes both reads. */
export async function loadConceptGraph(supabase: SupabaseClient, limit = 40): Promise<ConceptGraph> {
  const [{ states }, { data, error }] = await Promise.all([
    listKnowledgeStates(supabase, { limit }),
    supabase
      .from("concept_edges")
      .select("from_concept_id, to_concept_id, evidence_count")
      .order("evidence_count", { ascending: false })
      .limit(400),
  ]);
  if (error) console.error("[concepts] edge lookup failed:", error.message);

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
  return { nodes, edges };
}
