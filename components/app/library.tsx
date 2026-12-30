"use client";

import { type ReactNode, useEffect, useRef, useState, useTransition, ViewTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { deleteDocument, uploadDocument } from "@/app/actions/documents";
import { Trace } from "@/components/brand/trace";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";

export type LibraryDocument = {
  id: string;
  title: string;
  file_type: string;
  status: string;
  created_at: string;
  extraction_error?: string | null;
  concepts: Array<{ id: string; label: string; mentionCount: number }>;
};

const TYPE_NAMES: Record<string, string> = { pdf: "PDF", markdown: "Markdown", text: "Text" };
const REFRESH_MS = 3000;

function formatDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

/** The user's documents. A file can be dropped anywhere on the page. */
export function Library({ documents }: { documents: LibraryDocument[] }) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const isReading = documents.some((doc) => doc.status === "pending" || doc.status === "processing");

  useEffect(() => {
    if (!isReading) return;
    const timer = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [isReading, router]);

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
  useEffect(() => {
    addDropped.current = add;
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
      addDropped.current(event.dataTransfer?.files ?? null);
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
            Everything Cortex can read and quote. Drop PDF, Markdown or text files anywhere on this page, up to 10 MB each.
          </p>
        </div>
        <Button onClick={() => picker.current?.click()} disabled={isPending}>
          <Plus className="h-4 w-4" aria-hidden /> Add documents
        </Button>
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

      {documents.length === 0 ? (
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
        <ul className="mt-2 border-t border-border">
          {documents.map((doc) => (
            <ViewTransition key={doc.id}>
              <DocumentRow doc={doc} />
            </ViewTransition>
          ))}
        </ul>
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

function DocumentRow({ doc }: { doc: LibraryDocument }) {
  const [isDeleting, startDelete] = useTransition();
  const [isConfirming, setIsConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isReading = doc.status === "pending" || doc.status === "processing";

  let detail: ReactNode = null;
  if (isReading) {
    detail = <span className="flex items-center gap-3 text-muted-foreground"><Trace className="w-16" /> Reading</span>;
  } else if (doc.status === "failed") {
    detail = <span className="text-destructive">Couldn&rsquo;t read this. {doc.extraction_error}</span>;
  } else if (doc.concepts.length > 0) {
    detail = (
      <span className="flex flex-wrap gap-x-4">
        {doc.concepts.map((concept) => (
          <Link
            key={concept.id}
            href={`/dashboard/search?q=${encodeURIComponent(concept.label)}`}
            title={`${concept.mentionCount} ${concept.mentionCount === 1 ? "mention" : "mentions"} in this document`}
            className="py-0.5 text-source underline-offset-4 hover:underline pointer-coarse:py-2.5"
          >
            {concept.label}
          </Link>
        ))}
      </span>
    );
  }

  return (
    <li
      id={doc.id}
      className={cn(
        "group grid scroll-mt-24 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2 border-b border-border py-5 transition-[opacity,background] target:bg-source/10 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)_auto]",
        isDeleting && "opacity-40",
      )}
    >
      <div className="min-w-0">
        <h2 className="break-words text-lg font-medium leading-snug">{doc.title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {TYPE_NAMES[doc.file_type] ?? doc.file_type}, added {formatDate(doc.created_at)}
        </p>
      </div>
      <div className="col-span-2 row-start-2 text-[15px] leading-relaxed empty:hidden md:col-span-1 md:col-start-2 md:row-start-1">
        {detail}
        {error && <p role="alert" className="text-destructive">{error}</p>}
      </div>
      <Button
        variant="ghost"
        size="sm"
        aria-label={`Delete ${doc.title}`}
        disabled={isDeleting}
        onClick={() => setIsConfirming(true)}
        className="col-start-2 row-start-1 md:col-start-3"
      >
        <Trash2 className="h-4 w-4" aria-hidden />
      </Button>
      {isConfirming && (
        <ConfirmDialog
          title="Delete this document?"
          description={`“${doc.title}” and everything Cortex read from it will be removed. This can't be undone.`}
          confirmLabel="Delete it"
          onClose={() => setIsConfirming(false)}
          onConfirm={() =>
            startDelete(async () => {
              const result = await deleteDocument(doc.id);
              if (result && "error" in result && typeof result.error === "string") setError(result.error);
            })
          }
        />
      )}
    </li>
  );
}
