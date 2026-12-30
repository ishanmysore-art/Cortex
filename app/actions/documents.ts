"use server";

import { createClient } from "@/lib/supabase/server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { consumeRateLimit } from "@/lib/rate-limit";
import { recordObservation } from "@/lib/observations";
import { validateUpload } from "@/lib/validation";
import { storeUpload } from "@/lib/documents/upload";
import { drainIngestionQueue } from "@/lib/ingestion/queue";

export async function uploadDocument(formData: FormData) {
  const file = formData.get("file") as File | null;
  if (!file) {
    return { error: "No file provided" };
  }

  const validated = validateUpload(file);
  if ("error" in validated) {
    return validated;
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  if (!(await consumeRateLimit(supabase, "upload"))) {
    return { error: "Upload limit reached. Please wait a minute and try again." };
  }

  const stored = await storeUpload(supabase, { userId: user.id, file, validated });
  if ("error" in stored) return stored;

  revalidatePath("/dashboard/notes");
  return { success: true, message: "Document queued for processing." };
}

/**
 * Picks up anything still waiting to be read or synthesised. Pages call this
 * while they are showing something unfinished: a retry that comes due has no
 * request of its own to run it.
 */
export async function keepReading() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  after(() => drainIngestionQueue(`page:${user.id}`).catch((error) => console.error("Reading failed", error)));
}

export async function deleteDocument(id: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Not authenticated" };
  }

  // Fetch the document first to get its storage path and verify ownership via RLS
  const { data: document, error: fetchError } = await supabase
    .from("documents")
    .select("id, file_path, user_id, title, folder_id")
    .eq("id", id)
    .single();

  if (fetchError || !document) {
    return { error: "Document not found" };
  }

  // Extra ownership guard on top of RLS
  if (document.user_id !== user.id) {
    return { error: "Unauthorized" };
  }

  // Delete storage object first (best-effort — don't block DB deletion if it fails)
  await supabase.storage.from("documents").remove([document.file_path]);

  // Delete DB record — chunks cascade via ON DELETE CASCADE
  const { error: deleteError } = await supabase
    .from("documents")
    .delete()
    .eq("id", id);

  if (deleteError) {
    console.error("Delete error:", deleteError);
    return { error: "Failed to delete document" };
  }

  // Chunks and mentions cascade with the document, which leaves concept
  // counters stale and can orphan concepts. Reconciling here keeps the hard
  // rule true: no concept without at least one mention.
  const { error: pruneError } = await supabase.rpc("prune_orphan_concepts");
  if (pruneError) console.error("Failed to reconcile concepts after delete", pruneError);

  // The document row is gone but the history of having had it is not. The title
  // is snapshotted here precisely because `source_id` now dangles by design.
  after(async () => {
    await recordObservation(supabase, {
      userId: user.id,
      eventType: "document_deleted",
      sourceId: document.id,
      context: { documentId: document.id },
      payload: { title: document.title },
      dedupeKey: `document_deleted:${document.id}`,
    });
    // Its folder has lost its synthesis and needs a new one.
    if (document.folder_id) await drainIngestionQueue(`delete:${user.id}`);
  });

  revalidatePath("/dashboard/notes", "layout");
  return { success: true };
}
