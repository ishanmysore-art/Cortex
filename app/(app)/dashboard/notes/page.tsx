import type { LibraryDocument } from "@/components/app/document-row";
import { Library } from "@/components/app/library";
import { Page } from "@/components/app/page";
import { loadDocumentConcepts } from "@/lib/concepts/by-document";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Notes | Cortex" };

type FolderRow = { id: string; name: string; status: string; documents: Array<{ status: string }> };

function describeFolder({ status, documents }: FolderRow) {
  const count = `${documents.length} ${documents.length === 1 ? "document" : "documents"}`;
  const read = documents.filter((document) => document.status === "ready" || document.status === "failed").length;
  if (status === "ready" || status === "failed") return count;
  if (read < documents.length) return `${count}, ${read} read so far`;
  if (status === "waiting" || status === "working") return `${count}, finding how they connect`;
  if (status === "adding") return `${count}, still being added`;
  return count;
}

export default async function NotesPage() {
  const supabase = await createClient();
  const [{ data: documentRows }, { data: folderRows }] = await Promise.all([
    // Documents in a folder are listed there.
    supabase
      .from("documents")
      .select("id, title, file_type, status, created_at, extraction_error")
      .is("folder_id", null)
      .order("created_at", { ascending: false }),
    supabase.from("folders").select("id, name, status, documents(status)").order("created_at", { ascending: false }),
  ]);
  const documents = (documentRows ?? []) as Array<Omit<LibraryDocument, "concepts">>;
  const concepts = await loadDocumentConcepts(supabase, documents.map((document) => document.id));

  return (
    <Page>
      <Library
        documents={documents.map((document) => ({ ...document, concepts: concepts[document.id] ?? [] }))}
        folders={((folderRows ?? []) as FolderRow[]).map((folder) => ({
          id: folder.id,
          name: folder.name,
          detail: describeFolder(folder),
          isUnfinished:
            folder.status === "waiting" ||
            folder.status === "working" ||
            (folder.status === "adding" && folder.documents.some((document) => document.status !== "ready")),
        }))}
      />
    </Page>
  );
}
