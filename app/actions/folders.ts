"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { openFolder } from "@/lib/folders/access";
import { drainIngestionQueue } from "@/lib/ingestion/queue";
import { recordObservations } from "@/lib/observations";
import { consumeRateLimit } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { validateTextInput } from "@/lib/validation";

export async function createFolder(name: string): Promise<{ id: string } | { error: string }> {
  const valid = validateTextInput(name, 120, "Folder name");
  if (typeof valid !== "string") return valid;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  const { data, error } = await supabase.from("folders").insert({ user_id: user.id, name: valid }).select("id").single();
  if (error || !data) {
    console.error("Failed to create folder", error);
    return { error: "Unable to add this folder. Please try again." };
  }
  return { id: data.id };
}

/** Synthesises again, after it failed. */
export async function retrySynthesis(id: string): Promise<{ error?: string }> {
  const opened = await openFolder(id);
  if (!opened) return { error: "Folder not found." };
  if (!(await consumeRateLimit(opened.supabase, "synthesize"))) return { error: "Please wait a minute and try again." };
  const { error } = await createAdminClient().from("folders").update({ status: "waiting" }).eq("id", id).eq("status", "failed");
  if (error) return { error: "Unable to try again." };
  after(() => drainIngestionQueue(`retry:${opened.user.id}`).catch((reason) => console.error("Reading failed", reason)));
  revalidatePath("/dashboard/notes", "layout");
  return {};
}

/** Few enough that the database finishes each well inside its time limit. */
const DELETED_AT_ONCE = 25;

/** Deletes a folder and every document in it. */
export async function deleteFolder(id: string): Promise<{ error?: string }> {
  const opened = await openFolder(id);
  if (!opened) return { error: "Folder not found." };
  const { supabase, user } = opened;

  const { data: documents, error: listError } = await supabase.from("documents").select("id, title, file_path").eq("folder_id", id);
  if (listError) return { error: "Unable to delete this folder." };
  for (let n = 0; n < documents.length; n += DELETED_AT_ONCE) {
    const batch = documents.slice(n, n + DELETED_AT_ONCE);
    // Best effort, as for one document: a leftover file must not block this.
    await supabase.storage.from("documents").remove(batch.map((document) => document.file_path));
    const { error } = await supabase.from("documents").delete().in("id", batch.map((document) => document.id));
    if (error) {
      console.error("Failed to delete a folder's documents", error);
      return { error: "Unable to delete this folder." };
    }
  }
  const { error } = await supabase.from("folders").delete().eq("id", id);
  if (error) {
    console.error("Failed to delete folder", error);
    return { error: "Unable to delete this folder." };
  }
  const { error: pruneError } = await supabase.rpc("prune_orphan_concepts");
  if (pruneError) console.error("Failed to reconcile concepts after delete", pruneError);

  after(() =>
    recordObservations(
      supabase,
      documents.map((document) => ({
        userId: user.id,
        eventType: "document_deleted" as const,
        sourceId: document.id,
        context: { documentId: document.id },
        payload: { title: document.title },
        dedupeKey: `document_deleted:${document.id}`,
      })),
    ),
  );
  revalidatePath("/dashboard/notes", "layout");
  return {};
}
