import { Library, type LibraryDocument } from "@/components/app/library";
import { Page } from "@/components/app/page";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Notes | Cortex" };

/** Ideas shown per document. Enough to recognise the material, not a graph view. */
const CONCEPTS_PER_DOCUMENT = 6;

export default async function NotesPage() {
  const supabase = await createClient();
  const { data: documents } = await supabase
    .from("documents")
    .select("*")
    .order("created_at", { ascending: false });

  // `document_concepts` is a security_invoker view, so RLS on the underlying
  // tables scopes this to the signed-in user.
  const { data: conceptRows } = await supabase
    .from("document_concepts")
    .select("document_id, concept_id, label, mention_count")
    .order("mention_count", { ascending: false })
    .limit(400);

  const conceptsByDocument: Record<
    string,
    Array<{ id: string; label: string; mentionCount: number }>
  > = {};
  for (const row of conceptRows ?? []) {
    const documentId = row.document_id as string;
    const existing = conceptsByDocument[documentId] ?? [];
    if (existing.length >= CONCEPTS_PER_DOCUMENT) continue;
    existing.push({
      id: row.concept_id as string,
      label: row.label as string,
      mentionCount: row.mention_count as number,
    });
    conceptsByDocument[documentId] = existing;
  }

  return (
    <Page>
      <Library
        documents={((documents ?? []) as Array<Omit<LibraryDocument, "concepts">>).map((doc) => ({
          id: doc.id,
          title: doc.title,
          file_type: doc.file_type,
          status: doc.status,
          created_at: doc.created_at,
          extraction_error: doc.extraction_error,
          concepts: conceptsByDocument[doc.id] ?? [],
        }))}
      />
    </Page>
  );
}
