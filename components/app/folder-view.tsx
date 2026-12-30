"use client";

import { useState, useTransition, ViewTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Trash2, X } from "lucide-react";
import { deleteFolder, retrySynthesis } from "@/app/actions/folders";
import { Cited } from "@/components/app/cited";
import { ConceptMap } from "@/components/app/concept-map";
import { DocumentRow, type LibraryDocument } from "@/components/app/document-row";
import { useKeepReading } from "@/components/app/use-keep-reading";
import { Trace } from "@/components/brand/trace";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { ConceptGraph } from "@/lib/concepts/graph";
import { documentLabels } from "@/lib/folders/graph";
import type { ConnectionKind, FolderStatus, Synthesis } from "@/lib/folders/types";
import { finishFolder, useFolderUpload } from "@/lib/folders/uploader";

type FolderDocument = LibraryDocument & { isPartial: boolean };

const KIND_LABELS: Record<ConnectionKind, string> = {
  disagrees: "They disagree",
  builds_on: "One builds on the other",
  agrees: "They agree",
  same_subject: "Same subject",
};
/** Disagreements first: they are the hardest to spot by reading alone. */
const KIND_ORDER = Object.keys(KIND_LABELS);

const plural = (count: number, one: string) => `${count} ${count === 1 ? one : `${one}s`}`;

/** Numbers sources in the order the page mentions them. */
function numberSources(synthesis: Synthesis | null, documents: FolderDocument[], connections: Synthesis["connections"]) {
  const points = new Map(synthesis?.points.map((point) => [point.id, point]));
  const titles = new Map(documents.map((document) => [document.id, document.title]));
  const sources = new Map<string, { number: number; title: string; point: Synthesis["points"][number] }>();
  for (const id of [...(synthesis?.overview ?? []), ...(synthesis?.themes ?? []), ...connections].flatMap((entry) => entry.points)) {
    const point = points.get(id);
    const title = point && titles.get(point.documentId);
    if (point && title && !sources.has(id)) sources.set(id, { number: sources.size + 1, title, point });
  }
  return sources;
}

export function FolderView({
  folder,
  graph,
  documents,
}: {
  folder: { id: string; name: string; status: FolderStatus; synthesis: Synthesis | null };
  graph: ConceptGraph;
  documents: FolderDocument[];
}) {
  const router = useRouter();
  const upload = useFolderUpload();
  const mine = upload?.folderId === folder.id ? upload : null;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const isSending = mine !== null && !mine.isDone;
  const unread = documents.filter((document) => document.status === "pending" || document.status === "processing").length;
  const readable = documents.filter((document) => document.status === "ready");
  const isSynthesizing = folder.status === "waiting" || folder.status === "working";
  // Just after sending ends, the page may not have heard that it did.
  const isInterrupted = folder.status === "adding" && mine === null;
  useKeepReading(isSending || unread > 0 || isSynthesizing || (folder.status === "adding" && mine !== null));

  const { synthesis } = folder;
  const connections = [...(synthesis?.connections ?? [])].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  const sources = numberSources(synthesis, documents, connections);
  const labels = documentLabels(documents);

  function run(action: () => Promise<{ error?: string }>, onDone?: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.error) setError(result.error);
      else onDone?.();
    });
  }

  return (
    <div className="pb-20">
      <header className="mx-auto w-full max-w-6xl px-4 pt-8 sm:px-8">
        <Link href="/dashboard/notes" className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
          <ArrowLeft className="h-4 w-4" aria-hidden /> Notes
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h1 className="min-w-0 break-words font-display text-4xl font-semibold tracking-tight">{folder.name}</h1>
          <Button variant="ghost" size="sm" disabled={isPending || isSending} onClick={() => setIsConfirming(true)}>
            <Trash2 className="h-4 w-4" aria-hidden /> Delete folder
          </Button>
        </div>

        <div aria-live="polite" className="mt-2 min-h-7 text-muted-foreground">
          {isSending ? (
            <Progress done={mine.sent + mine.failed.length} total={mine.total}>
              Adding {mine.sent + mine.failed.length} of {mine.total}. You can look around Cortex, but keep this tab open.
            </Progress>
          ) : isInterrupted ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span>Adding stopped before it finished. {plural(documents.length, "document")} arrived.</span>
              {documents.length > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={isPending}
                  onClick={() =>
                    run(async () => ((await finishFolder(folder.id)) ? {} : { error: "That didn't work. Please try again." }), () => router.refresh())
                  }
                >
                  Carry on with {documents.length === 1 ? "it" : "these"}
                </Button>
              )}
            </div>
          ) : unread > 0 && folder.status !== "working" && folder.status !== "ready" && folder.status !== "failed" ? (
            <Progress done={documents.length - unread} total={documents.length}>
              Read {documents.length - unread} of {documents.length}
            </Progress>
          ) : isSynthesizing && documents.length > 0 ? (
            <p className="flex items-center gap-3"><Trace /> Finding how they connect</p>
          ) : folder.status === "failed" ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span>Everything was read, but putting it together didn&rsquo;t work.</span>
              <Button size="sm" variant="secondary" disabled={isPending} onClick={() => run(() => retrySynthesis(folder.id))}>
                Try again
              </Button>
            </div>
          ) : (
            <p>
              {plural(documents.length, "document")}
              {readable.length < documents.length &&
                `, ${documents.length - readable.length} of which couldn't be read${unread > 0 ? " yet" : ""}`}
            </p>
          )}
        </div>
        {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
        {mine && mine.failed.length > 0 && (
          <details className="mt-3 text-sm">
            <summary className="min-h-9 text-destructive">{plural(mine.failed.length, "file")} couldn&rsquo;t be added</summary>
            <ul className="mt-1 space-y-1 text-muted-foreground">
              {mine.failed.map((file) => <li key={file.path}>{file.path}: {file.error}</li>)}
            </ul>
          </details>
        )}
      </header>

      {graph.nodes.length > 0 && (
        <section aria-label="How this folder connects" className="mt-6 border-y border-border">
          <ConceptMap
            graph={graph}
            label="Documents and ideas in this folder"
            selected={selectedId}
            onSelect={setSelectedId}
            className="h-[28rem] sm:h-[36rem]"
          />
          <div aria-live="polite" className="mx-auto min-h-24 max-w-6xl px-4 py-4 sm:px-8">
            <MapDetail
              selectedId={selectedId}
              graph={graph}
              documents={documents}
              connections={connections}
              onClear={() => setSelectedId(null)}
            />
          </div>
        </section>
      )}

      <div className="mx-auto w-full max-w-6xl px-4 sm:px-8">
        {synthesis && (
          <>
            {synthesis.overview.length > 0 && <section className="mt-14 animate-rise">
              <h2 className="font-display text-2xl font-semibold tracking-tight">What it says as a whole</h2>
              <div className="mt-5 max-w-3xl space-y-4">
                {synthesis.overview.map((entry, n) => <Cited key={n} {...entry} sources={sources} className="text-xl leading-relaxed" />)}
              </div>
              <p className="mt-5 max-w-prose text-sm text-muted-foreground">
                Cortex wrote this from {plural(synthesis.documentCount, "document")}. Each number opens the words it rests on.
                {documents.some((document) => document.isPartial) && " Very long documents were read in part, evenly from start to end."}
              </p>
            </section>}

            {synthesis.themes.length > 0 && (
              <section className="mt-16">
                <h2 className="font-display text-2xl font-semibold tracking-tight">What runs through it</h2>
                <dl className="mt-4 divide-y divide-border">
                  {synthesis.themes.map((theme) => (
                    <div key={theme.title} className="grid gap-x-10 gap-y-2 py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)]">
                      <dt className="font-display text-xl font-medium leading-snug tracking-tight">{theme.title}</dt>
                      <dd><Cited text={theme.text} points={theme.points} sources={sources} className="text-[17px] leading-relaxed" /></dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}

            {readable.length > 1 && (
              <section className="mt-16">
                <h2 className="font-display text-2xl font-semibold tracking-tight">Where documents meet</h2>
                {connections.length === 0 ? (
                  <p className="mt-3 max-w-prose text-muted-foreground">
                    Cortex found no direct link between two documents that it could show from both sides. Ideas they share are on the map.
                  </p>
                ) : (
                  <ul className="mt-4 divide-y divide-border">
                    {connections.map((connection) => (
                      <li key={`${connection.from}-${connection.to}`} className="grid gap-x-10 gap-y-2 py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,2.2fr)]">
                        <div>
                          <p className="text-sm text-cortex">{KIND_LABELS[connection.kind]}</p>
                          <p className="mt-1 font-medium leading-snug">
                            <a href={`#${connection.from}`} className="text-source underline-offset-4 hover:underline">{labels.get(connection.from)}</a>
                            <span className="text-muted-foreground"> and </span>
                            <a href={`#${connection.to}`} className="text-source underline-offset-4 hover:underline">{labels.get(connection.to)}</a>
                          </p>
                        </div>
                        <Cited text={connection.text} points={connection.points} sources={sources} className="text-[17px] leading-relaxed" />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </>
        )}

        {documents.length > 0 && (
          <section className="mt-16">
            <h2 className="font-display text-2xl font-semibold tracking-tight">Documents</h2>
            <ul className="mt-4 border-t border-border">
              {documents.map((document) => (
                <ViewTransition key={document.id}>
                  <DocumentRow doc={document} isRetrying={folder.status === "ready" || folder.status === "failed"} />
                </ViewTransition>
              ))}
            </ul>
          </section>
        )}
      </div>

      {isConfirming && (
        <ConfirmDialog
          title="Delete this folder?"
          description={`“${folder.name}”, ${documents.length === 1 ? "the document" : `all ${documents.length} documents`} in it and everything Cortex read from them will be removed. This can't be undone. The files on your computer stay where they are.`}
          confirmLabel="Delete folder"
          onClose={() => setIsConfirming(false)}
          onConfirm={() => run(() => deleteFolder(folder.id), () => router.replace("/dashboard/notes"))}
        />
      )}
    </div>
  );
}

function Progress({ done, total, children }: { done: number; total: number; children: React.ReactNode }) {
  return (
    <div className="max-w-md">
      <p>{children}</p>
      <div aria-hidden className="mt-2 h-1 overflow-hidden rounded-full bg-foreground/10">
        <div
          className="h-full origin-left rounded-full bg-source transition-transform duration-500 ease-out"
          style={{ transform: `scaleX(${total ? done / total : 0})` }}
        />
      </div>
    </div>
  );
}

function MapDetail({
  selectedId,
  graph,
  documents,
  connections,
  onClear,
}: {
  selectedId: string | null;
  graph: ConceptGraph;
  documents: FolderDocument[];
  connections: Synthesis["connections"];
  onClear: () => void;
}) {
  const node = graph.nodes.find((entry) => entry.id === selectedId);
  if (!node) {
    return (
      <p className="max-w-prose text-pretty text-sm leading-relaxed text-muted-foreground">
        Squares are documents and circles are ideas in them. Two documents joined to the same circle share that idea.
        {connections.length > 0 && " Dashed lines are links Cortex found by comparing what they say."} {documents.length > 20 ? "Point at a square for its name, or pick" : "Pick"} one to look closer.
      </p>
    );
  }
  const names = graph.edges
    .filter((edge) => edge.a === node.id || edge.b === node.id)
    .map((edge) => ({ edge, other: graph.nodes.find((entry) => entry.id === (edge.a === node.id ? edge.b : edge.a))! }));
  const document = documents.find((entry) => entry.id === node.id);
  const linked = names.filter(({ edge }) => edge.kind === "connection").map(({ other }) => other.label);

  return (
    <div key={node.id} className="flex animate-pop flex-wrap items-center gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 basis-72">
        <h2 className="font-display text-xl font-semibold tracking-tight first-letter:uppercase">{node.label}</h2>
        <p className="mt-0.5 max-w-prose text-sm leading-relaxed text-muted-foreground">
          {document
            ? `${document.summary ?? ""}${linked.length > 0 ? ` Linked to ${linked.join(", ")}.` : ""}`
            : `In ${names.map(({ other }) => other.label).join(", ")}.`}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="secondary" asChild>
          {document ? (
            <a href={`#${document.id}`}>Go to document</a>
          ) : (
            <Link href={`/dashboard/search?q=${encodeURIComponent(node.label)}`}>Find passages</Link>
          )}
        </Button>
        <Button size="sm" variant="ghost" aria-label="Clear selection" onClick={onClear}>
          <X className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </div>
  );
}
