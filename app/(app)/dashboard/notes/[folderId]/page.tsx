import { cache } from "react";
import { notFound } from "next/navigation";
import type { LibraryDocument } from "@/components/app/document-row";
import { FolderView } from "@/components/app/folder-view";
import { Page } from "@/components/app/page";
import { loadDocumentConcepts } from "@/lib/concepts/by-document";
import { type FolderIdea, folderGraph } from "@/lib/folders/graph";
import type { Digest, FolderStatus, Synthesis } from "@/lib/folders/types";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/validation";

type Props = { params: Promise<{ folderId: string }> };

const loadFolder = cache(async (id: string) => {
  if (!isUuid(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase.from("folders").select("id, name, status, synthesis").eq("id", id).maybeSingle();
  return data as { id: string; name: string; status: FolderStatus; synthesis: Synthesis | null } | null;
});

export async function generateMetadata({ params }: Props) {
  const folder = await loadFolder((await params).folderId);
  return { title: `${folder?.name ?? "Folder"} | Cortex` };
}

export default async function FolderPage({ params }: Props) {
  const folder = await loadFolder((await params).folderId);
  if (!folder) notFound();

  const supabase = await createClient();
  const [{ data: rows }, { data: ideas }] = await Promise.all([
    supabase
      .from("documents")
      .select("id, title, file_type, status, created_at, extraction_error, document_digests(digest)")
      .eq("folder_id", folder.id)
      .order("title", { ascending: true }),
    supabase.rpc("folder_ideas", { target_folder_id: folder.id }),
  ]);
  const documents = (rows ?? []) as unknown as Array<
    Omit<LibraryDocument, "concepts" | "summary"> & { document_digests: { digest: Digest } | null }
  >;
  const concepts = await loadDocumentConcepts(supabase, documents.map((document) => document.id));
  const ready = documents.filter((document) => document.status === "ready");

  return (
    <Page>
      <FolderView
        folder={folder}
        graph={folderGraph(ready, (ideas ?? []) as FolderIdea[], folder.synthesis?.connections ?? [])}
        documents={documents.map(({ document_digests: digested, ...document }) => ({
          ...document,
          summary: digested?.digest.summary,
          isPartial: digested?.digest.partial ?? false,
          concepts: concepts[document.id] ?? [],
        }))}
      />
    </Page>
  );
}
