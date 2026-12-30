"use client";

import { useEffect, useRef, useState, useTransition, ViewTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, FolderPlus, Plus } from "lucide-react";
import { uploadDocument } from "@/app/actions/documents";
import { createFolder } from "@/app/actions/folders";
import { DocumentRow, type LibraryDocument } from "@/components/app/document-row";
import { useKeepReading } from "@/components/app/use-keep-reading";
import { Trace } from "@/components/brand/trace";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { droppedFolder, readFolder } from "@/lib/folders/read-drop";
import { type FolderSelection, MAX_FOLDER_FILES, selectFolderFiles } from "@/lib/folders/select";
import { isUploadingFolder, uploadFolder } from "@/lib/folders/uploader";
import { cn } from "@/lib/utils";

export type LibraryFolder = { id: string; name: string; detail: string; isUnfinished: boolean };

/** The server takes no more than this. */
const UPLOADS_A_MINUTE = 60;

function describeSelection({ files, bytes, skipped }: FolderSelection<File>) {
  const size = bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  const left = [
    skipped.unsupported > 0 && `${skipped.unsupported} of a kind Cortex can't read`,
    skipped.tooLarge > 0 && `${skipped.tooLarge} over 10 MB`,
    skipped.empty > 0 && `${skipped.empty} empty`,
  ].filter(Boolean);
  return `Cortex will read ${files.length === 1 ? "1 document" : `all ${files.length} documents`} (${size}), then show what they say together and how they connect.${
    files.length > UPLOADS_A_MINUTE ? ` Adding them takes at least ${Math.ceil(files.length / UPLOADS_A_MINUTE)} minutes, and reading them longer.` : ""
  }${
    left.length > 0 ? ` Leaving out ${left.join(", ")}.` : ""
  }`;
}

/** The user's documents. A file can be dropped anywhere on the page. */
export function Library({ documents, folders }: { documents: LibraryDocument[]; folders: LibraryFolder[] }) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const folderPicker = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<FolderSelection<File> | null>(null);
  const isReading = documents.some((doc) => doc.status === "pending" || doc.status === "processing");

  useKeepReading(isReading || folders.some((folder) => folder.isUnfinished));

  function review(entries: Array<{ path: string; file: File }>) {
    const selection = selectFolderFiles(entries);
    if (isUploadingFolder()) setMessage({ text: "Another folder is still being added. Wait for it to finish first.", isError: true });
    else if (selection.files.length === 0) {
      setMessage({ text: `There is nothing in “${selection.name}” that Cortex can read. It reads PDF, Markdown and text files.`, isError: true });
    } else if (selection.files.length > MAX_FOLDER_FILES) {
      setMessage({
        text: `“${selection.name}” has ${selection.files.length} documents, and a folder can hold ${MAX_FOLDER_FILES}. Try one of the folders inside it.`,
        isError: true,
      });
    } else {
      setMessage(null);
      setChosen(selection);
    }
  }

  function addFolder({ name, files }: FolderSelection<File>) {
    startTransition(async () => {
      const folder = await createFolder(name);
      if ("error" in folder) {
        setMessage({ text: folder.error, isError: true });
        return;
      }
      void uploadFolder(folder.id, files);
      router.push(`/dashboard/notes/${folder.id}`);
    });
  }

  function add(files: FileList | null) {
    if (!files?.length || isPending) return;
    const chosen = [...files];
    setMessage(null);
    startTransition(async () => {
      const failed: string[] = [];
      // One after another: each counts towards the upload limit.
      for (const file of chosen) {
        setUploading(file.name);
        const formData = new FormData();
        formData.append("file", file);
        const result = await uploadDocument(formData);
        if ("error" in result && typeof result.error === "string") failed.push(`${file.name}: ${result.error}`);
      }
      setUploading(null);
      if (failed.length > 0) setMessage({ text: failed.join(" "), isError: true });
      else setMessage({ text: `${chosen.length === 1 ? chosen[0].name : `${chosen.length} files`} added.`, isError: false });
    });
  }

  // On the window, so nobody has to aim. Files only: not dragged text or links.
  const addDropped = useRef(add);
  const reviewDropped = useRef(review);
  useEffect(() => {
    addDropped.current = add;
    reviewDropped.current = review;
  });
  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
    const onEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth += 1;
      setIsDragging(true);
    };
    const onLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setIsDragging(false);
    };
    const onOver = (event: DragEvent) => hasFiles(event) && event.preventDefault();
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setIsDragging(false);
      const folder = droppedFolder(event.dataTransfer);
      if (folder === null) addDropped.current(event.dataTransfer?.files ?? null);
      else if (folder === "several") setMessage({ text: "Drop one folder at a time, on its own.", isError: true });
      else {
        readFolder(folder).then(reviewDropped.current, () =>
          setMessage({ text: "This folder could not be opened.", isError: true }),
        );
      }
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-16 pt-10 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div>
          <h1 className="font-display text-4xl font-semibold tracking-tight">Notes</h1>
          <p className="mt-2 max-w-prose text-pretty text-muted-foreground">
            Everything Cortex can read and quote. Drop files or a whole folder anywhere on this page. PDF, Markdown and text, up to 10 MB each.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => folderPicker.current?.click()} disabled={isPending}>
            <FolderPlus className="h-4 w-4" aria-hidden /> Add a folder
          </Button>
          <Button onClick={() => picker.current?.click()} disabled={isPending}>
            <Plus className="h-4 w-4" aria-hidden /> Add documents
          </Button>
        </div>
        <input
          ref={folderPicker}
          type="file"
          hidden
          aria-label="Choose a folder"
          // Not in React's types, though every current browser has it.
          {...{ webkitdirectory: "" }}
          onChange={(event) => {
            review([...(event.target.files ?? [])].map((file) => ({ path: file.webkitRelativePath || `Folder/${file.name}`, file })));
            event.target.value = "";
          }}
        />
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          accept=".pdf,.md,.txt,text/plain,text/markdown,application/pdf"
          onChange={(event) => {
            add(event.target.files);
            // So choosing the same file again still counts as a change.
            event.target.value = "";
          }}
        />
      </div>

      <div aria-live="polite" className="mt-6 min-h-6 text-sm">
        {uploading ? (
          <p className="flex items-center gap-3"><Trace /> Adding {uploading}</p>
        ) : (
          message && <p className={cn("animate-pop", message.isError ? "text-destructive" : "text-source")}>{message.text}</p>
        )}
      </div>

      {folders.length > 0 && (
        <section className="mt-2">
          <h2 className="font-display text-xl font-semibold tracking-tight">Folders</h2>
          <ul className="mt-3 border-t border-border">
            {folders.map((folder) => (
              <li key={folder.id} className="border-b border-border">
                <Link
                  href={`/dashboard/notes/${folder.id}`}
                  className="group flex min-h-16 items-center justify-between gap-6 py-4 transition-colors hover:text-source"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-lg font-medium">{folder.name}</span>
                    <span className="text-sm text-muted-foreground">{folder.detail}</span>
                  </span>
                  {folder.isUnfinished ? (
                    <Trace className="w-16 shrink-0" />
                  ) : (
                    <ArrowRight className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-1" aria-hidden />
                  )}
                </Link>
              </li>
            ))}
          </ul>
          {documents.length > 0 && <h2 className="mt-12 font-display text-xl font-semibold tracking-tight">Documents</h2>}
        </section>
      )}

      {documents.length === 0 ? folders.length === 0 && (
        <button
          type="button"
          onClick={() => picker.current?.click()}
          className="mt-4 flex min-h-72 w-full flex-col items-start justify-end rounded-2xl border-2 border-dashed border-control p-8 text-left transition-colors hover:border-source hover:bg-source/5"
        >
          <span className="font-display text-2xl font-semibold tracking-tight">Start with something you wrote</span>
          <span className="mt-2 max-w-md text-muted-foreground">
            An essay, a paper or lecture notes. In a minute or so you can search it, ask about it and see its ideas on your map.
          </span>
        </button>
      ) : (
        <ul className="mt-3 border-t border-border">
          {documents.map((doc) => (
            <ViewTransition key={doc.id}>
              <DocumentRow doc={doc} />
            </ViewTransition>
          ))}
        </ul>
      )}

      {chosen && (
        <ConfirmDialog
          title={`Add “${chosen.name}”?`}
          description={describeSelection(chosen)}
          confirmLabel="Add folder"
          cancelLabel="Not now"
          variant="primary"
          onClose={() => setChosen(null)}
          onConfirm={() => addFolder(chosen)}
        />
      )}

      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-40 grid animate-pop place-items-center bg-background/90 p-4">
          <div className="grid h-full w-full place-items-center rounded-3xl border-2 border-dashed border-source">
            <p className="font-display text-4xl font-semibold tracking-tight text-source">Drop to add</p>
          </div>
        </div>
      )}
    </div>
  );
}
