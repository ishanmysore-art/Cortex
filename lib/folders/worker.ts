import type { SupabaseClient } from "@supabase/supabase-js";
import { digestDocument } from "@/lib/folders/digest";
import { documentLabels } from "@/lib/folders/graph";
import { synthesizeDocuments } from "@/lib/folders/synthesis";
import type { Digest, DigestedDocument } from "@/lib/folders/types";
import { recordAiUsage } from "@/lib/observability";
import { createAdminClient } from "@/lib/supabase/admin";

/** A worker silent for this long is taken to have died. */
const STALE_MS = 10 * 60_000;
const DIGESTS_AT_ONCE = 4;

/** Reads one document for its folder and keeps what it says. Service role only. */
export async function storeDocumentDigest(
  supabase: SupabaseClient,
  document: { id: string; user_id: string; title: string },
): Promise<Digest> {
  const startedAt = Date.now();
  const { data: chunks, error } = await supabase
    .from("document_chunks")
    .select("content, page_start")
    .eq("document_id", document.id)
    .order("chunk_index", { ascending: true });
  if (error) throw error;

  const { digest, model, inputTokens, outputTokens } = await digestDocument(
    document.title,
    (chunks ?? []).map((chunk) => ({ content: chunk.content as string, page: (chunk.page_start as number | null) ?? null })),
  );
  const { error: saveError } = await supabase
    .from("document_digests")
    .upsert({ document_id: document.id, user_id: document.user_id, digest, model });
  if (saveError) throw saveError;
  await recordAiUsage(supabase, {
    userId: document.user_id,
    operation: "upload",
    model,
    inputTokens,
    outputTokens,
    latencyMs: Date.now() - startedAt,
  });
  return digest;
}

/** A document was read after its folder was synthesised, so that is out of date. */
export async function requestSynthesis(supabase: SupabaseClient, folderId: string) {
  const { error } = await supabase
    .from("folders")
    .update({ status: "waiting", working_since: null })
    .eq("id", folderId)
    .in("status", ["working", "ready", "failed"]);
  if (error) console.error("Failed to request a synthesis", { folderId, reason: error.message });
}

/** Synthesises every folder with nothing left to read for the first time. */
export async function synthesizeWaitingFolders() {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  const supabase = createAdminClient();
  const { data: folders, error } = await supabase
    .from("folders")
    .select("id, user_id, status")
    .in("status", ["waiting", "working"])
    .order("created_at", { ascending: true })
    .limit(20);
  if (error) throw error;

  for (const folder of folders ?? []) {
    // A file that failed and will be tried again does not hold up the rest.
    const { count, error: countError } = await supabase
      .from("ingestion_jobs")
      .select("id, documents!inner(folder_id)", { count: "exact", head: true })
      .eq("documents.folder_id", folder.id)
      .in("status", ["queued", "processing"]);
    if (countError) throw countError;
    if (count === 0) await synthesizeFolder(supabase, folder);
  }
}

async function synthesizeFolder(supabase: SupabaseClient, folder: { id: string; user_id: string }) {
  const startedAt = Date.now();
  const claimedAt = new Date(startedAt).toISOString();
  // Only one worker gets the folder.
  const { data: claimed } = await supabase
    .from("folders")
    .update({ status: "working", working_since: claimedAt })
    .eq("id", folder.id)
    .or(`status.eq.waiting,and(status.eq.working,working_since.lt.${new Date(startedAt - STALE_MS).toISOString()})`)
    .select("id");
  if (!claimed?.length) return;

  // And its result is kept only if nothing changed meanwhile: deleting a
  // document puts the folder back to 'waiting', which this no longer matches.
  const finish = (update: Record<string, unknown>) =>
    supabase
      .from("folders")
      .update({ ...update, working_since: null })
      .eq("id", folder.id)
      .eq("status", "working")
      .eq("working_since", claimedAt);

  try {
    const documents = await digestedDocuments(supabase, folder.id);
    if (documents.length === 0) {
      await finish({ status: "ready", synthesis: null });
      return;
    }
    const { synthesis, model, inputTokens, outputTokens } = await synthesizeDocuments(documents);
    const { error } = await finish({ status: "ready", synthesis, synthesized_at: new Date().toISOString() });
    if (error) throw error;
    await recordAiUsage(supabase, {
      userId: folder.user_id,
      operation: "upload",
      model,
      inputTokens,
      outputTokens,
      latencyMs: Date.now() - startedAt,
    });
  } catch (error) {
    console.error("Folder synthesis failed", { folderId: folder.id, error });
    await finish({ status: "failed" });
  }
}

/** The folder's readable documents and what each says, reading any not yet done. */
async function digestedDocuments(supabase: SupabaseClient, folderId: string): Promise<DigestedDocument[]> {
  const { data: rows, error } = await supabase
    .from("documents")
    .select("id, user_id, title, document_digests(digest)")
    .eq("folder_id", folderId)
    .eq("status", "ready")
    .order("title", { ascending: true });
  if (error) throw error;

  const documents = (rows ?? []) as unknown as Array<{
    id: string;
    user_id: string;
    title: string;
    document_digests: { digest: Digest } | null;
  }>;
  const labels = documentLabels(documents);
  const digested: DigestedDocument[] = [];
  for (let offset = 0; offset < documents.length; offset += DIGESTS_AT_ONCE) {
    const batch = documents.slice(offset, offset + DIGESTS_AT_ONCE);
    const digests = await Promise.all(
      batch.map((document) => document.document_digests?.digest ?? storeDocumentDigest(supabase, document)),
    );
    batch.forEach(({ id }, n) => digested.push({ id, title: labels.get(id)!, digest: digests[n] }));
  }
  return digested;
}
