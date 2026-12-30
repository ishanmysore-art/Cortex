import { randomUUID } from "crypto";
import { after } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { drainIngestionQueue } from "@/lib/ingestion/queue";
import { recordObservation } from "@/lib/observations";
import type { ValidatedUpload } from "@/lib/validation";

const CONTENT_TYPES = { pdf: "application/pdf", markdown: "text/markdown", text: "text/plain" };

/** Stores a checked file and queues it to be read. Callers authenticate and rate-limit. */
export async function storeUpload(
  supabase: SupabaseClient,
  {
    userId,
    file,
    validated,
    title = validated.title,
    folderId = null,
  }: { userId: string; file: File; validated: ValidatedUpload; title?: string; folderId?: string | null },
): Promise<{ documentId: string } | { error: string }> {
  try {
    // 1. Upload raw input. The processing worker reads it later, outside this request.
    const extension = validated.fileType === "markdown" ? "md" : validated.fileType === "text" ? "txt" : "pdf";
    const filePath = `${userId}/${randomUUID()}.${extension}`;

    const { error: uploadError } = await supabase.storage
      .from("documents")
      .upload(filePath, file, { contentType: CONTENT_TYPES[validated.fileType] });

    if (uploadError) {
      console.error("Upload error:", uploadError);
      return { error: "Failed to upload file to storage" };
    }

    // 2. Store a pending document and a durable job. The worker is responsible for
    // parsing, chunking, embeddings, retries, and the final ready/failed state.
    const { data: document, error: dbError } = await supabase
      .from("documents")
      .insert({
        user_id: userId,
        title,
        file_type: validated.fileType,
        status: "pending",
        file_path: filePath,
        mime_type: validated.mimeType,
        file_size_bytes: file.size,
        folder_id: folderId,
      })
      .select()
      .single();

    if (dbError || !document) {
      console.error("DB Error:", dbError);
      await supabase.storage.from("documents").remove([filePath]);
      return { error: "Failed to create document record" };
    }

    const { error: jobError } = await supabase.from("ingestion_jobs").insert({
      user_id: userId,
      document_id: document.id,
    });

    if (jobError) {
      console.error("Ingestion job error:", jobError);
      await supabase.from("documents").delete().eq("id", document.id);
      await supabase.storage.from("documents").remove([filePath]);
      return { error: "Failed to queue document processing" };
    }

    // `after` runs once the response is flushed, so history is recorded off the
    // critical path while still being tracked by the framework rather than
    // detached into an untracked promise.
    after(async () => {
      await recordObservation(supabase, {
        userId: userId,
        eventType: "document_uploaded",
        sourceId: document.id,
        context: { documentId: document.id },
        payload: {
          title,
          fileType: validated.fileType,
          fileSizeBytes: file.size,
        },
        dedupeKey: `document_uploaded:${document.id}`,
      });
    });

    // Start reading straight away, off the request. A worker
    // that dies here no longer strands the job: `reclaim_stale_ingestion_jobs`
    // returns it to the queue on a later cycle.
    after(async () => {
      try {
        await drainIngestionQueue(`upload:${userId}`);
      } catch (err) {
        console.error("Immediate background ingestion trigger failed:", err);
      }
    });

    return { documentId: document.id };
  } catch (error) {
    console.error("Unexpected error during upload:", error);
    return { error: "An unexpected error occurred" };
  }
}
