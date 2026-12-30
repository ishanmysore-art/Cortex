"use client";

import { type ReactNode, useState, useTransition } from "react";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import { deleteDocument } from "@/app/actions/documents";
import { Trace } from "@/components/brand/trace";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Inline } from "@/components/app/prose";
import { cn } from "@/lib/utils";

export type LibraryDocument = {
  id: string;
  title: string;
  file_type: string;
  status: string;
  created_at: string;
  extraction_error?: string | null;
  /** What it says, once read as part of a folder. */
  summary?: string;
  concepts: Array<{ id: string; label: string; mentionCount: number }>;
};

const TYPE_NAMES: Record<string, string> = { pdf: "PDF", markdown: "Markdown", text: "Text" };
function formatDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function DocumentRow({ doc, isRetrying = false }: { doc: LibraryDocument; isRetrying?: boolean }) {
  const [isDeleting, startDelete] = useTransition();
  const [isConfirming, setIsConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isReading = doc.status === "pending" || doc.status === "processing";

  let detail: ReactNode = null;
  if (isReading && isRetrying) {
    detail = <p className="text-muted-foreground">Couldn&rsquo;t be read. Cortex will try again in a few minutes.</p>;
  } else if (isReading) {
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
        {doc.summary && <p className="mt-2 text-pretty text-[15px] leading-relaxed text-muted-foreground"><Inline text={doc.summary} /></p>}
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
