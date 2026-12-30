import type { SupabaseClient } from "@supabase/supabase-js";

/** Ideas shown per document. Enough to recognise the material, not a graph view. */
export const CONCEPTS_PER_DOCUMENT = 6;

export type DocumentConcept = { id: string; label: string; mentionCount: number };

/** Each document's most mentioned ideas. RLS scopes the read to the signed-in user. */
export async function loadDocumentConcepts(supabase: SupabaseClient, documentIds: string[]): Promise<Record<string, DocumentConcept[]>> {
  if (documentIds.length === 0) return {};
  const { data } = await supabase
    .from("document_concepts")
    .select("document_id, concept_id, label, mention_count")
    .in("document_id", documentIds)
    .order("mention_count", { ascending: false })
    .limit(1_000);

  const byDocument: Record<string, DocumentConcept[]> = {};
  for (const row of data ?? []) {
    const concepts = (byDocument[row.document_id as string] ??= []);
    if (concepts.length < CONCEPTS_PER_DOCUMENT) {
      concepts.push({ id: row.concept_id as string, label: row.label as string, mentionCount: row.mention_count as number });
    }
  }
  return byDocument;
}
