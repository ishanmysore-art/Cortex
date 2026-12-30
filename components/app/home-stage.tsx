"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, X } from "lucide-react";
import { Composer } from "@/components/app/composer";
import { ConceptMap } from "@/components/app/concept-map";
import { Button } from "@/components/ui/button";
import { handOffQuestion } from "@/lib/ask-handoff";
import type { ConceptGraph } from "@/lib/concepts/graph";

type HomeStageProps = {
  graph: ConceptGraph;
  documentCount: number;
  recent: Array<{ id: string; title: string }>;
  /** A belief Cortex has asked about and the user has not answered yet. */
  openQuestion: string | null;
};

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export function HomeStage({ graph, documentCount, recent, openQuestion }: HomeStageProps) {
  const router = useRouter();
  const input = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = graph.nodes.find((node) => node.id === selectedId);
  const neighbours = selected
    ? graph.edges
        .filter((edge) => edge.a === selected.id || edge.b === selected.id)
        .map((edge) => graph.nodes.find((node) => node.id === (edge.a === selected.id ? edge.b : edge.a))!)
    : [];

  return (
    <div className="grid flex-1 lg:grid-cols-[minmax(24rem,30rem)_1fr]">
      <div className="flex flex-col justify-center px-4 py-10 sm:px-8 lg:py-12 lg:pl-12 lg:pr-4">
        <h1 className="font-display text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl">
          What are you thinking&nbsp;about?
        </h1>
        <Composer
          className="mt-7"
          rows={2}
          inputRef={input}
          value={draft}
          onChange={setDraft}
          onSend={(question) => router.push(handOffQuestion(question))}
          placeholder="Ask your notes, or just say what's on your mind"
        />

        {openQuestion && (
          <Link
            href="/dashboard/model"
            className="group mt-4 flex min-h-11 items-center justify-between gap-3 rounded-xl border-l-[3px] border-cortex bg-cortex/10 px-4 py-3 transition-colors hover:bg-cortex/15"
          >
            <span>
              <span className="block text-sm text-cortex">Cortex has a question for you</span>
              <span className="font-medium">{openQuestion}</span>
            </span>
            <ArrowRight className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-1" aria-hidden />
          </Link>
        )}

        {recent.length > 0 && (
          <section className="mt-10">
            <h2 className="text-sm text-muted-foreground">Pick up where you left off</h2>
            <ul className="mt-1 divide-y divide-border">
              {recent.map((item) => (
                <li key={item.id}>
                  <Link
                    href={`/dashboard/ask?conversation=${item.id}`}
                    className="group flex min-h-12 items-center justify-between gap-4 py-2 transition-colors hover:text-you"
                  >
                    <span className="truncate">{item.title}</span>
                    <ArrowRight
                      className="h-4 w-4 shrink-0 -translate-x-2 opacity-0 transition duration-200 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100"
                      aria-hidden
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <section aria-label="Map of your ideas" className="relative flex min-h-[30rem] flex-col border-t border-border lg:min-h-0 lg:border-t-0">
        {graph.nodes.length > 0 ? (
          <>
            <ConceptMap graph={graph} selected={selectedId} onSelect={setSelectedId} className="min-h-[24rem] flex-1 lg:min-h-0" />
            <div className="min-h-28 border-t border-border px-4 py-4 sm:px-6 lg:border-l" aria-live="polite">
              {selected ? (
                <div key={selected.id} className="flex animate-pop flex-wrap items-center gap-x-6 gap-y-3">
                  <div className="min-w-0 flex-1 basis-60">
                    <h2 className="font-display text-xl font-semibold tracking-tight first-letter:uppercase">{selected.label}</h2>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      In {plural(selected.documents, "document")}, used in {plural(selected.answers, "answer")}.
                      {neighbours.length > 0 && ` Appears with ${neighbours.slice(0, 3).map((node) => node.label).join(", ")}${neighbours.length > 3 ? ` and ${neighbours.length - 3} more` : ""}.`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      onClick={() => {
                        setDraft(`What do my notes say about ${selected.label}?`);
                        input.current?.focus();
                      }}
                    >
                      Ask about it
                    </Button>
                    <Button size="sm" variant="secondary" asChild>
                      <Link href={`/dashboard/search?q=${encodeURIComponent(selected.label)}`}>Find passages</Link>
                    </Button>
                    <Button size="sm" variant="ghost" aria-label="Clear selection" onClick={() => setSelectedId(null)}>
                      <X className="h-4 w-4" aria-hidden />
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="max-w-prose text-pretty text-sm leading-relaxed text-muted-foreground">
                  <span className="text-foreground">
                    {plural(graph.nodes.length, "idea")} from {plural(documentCount, "document")}.
                  </span>{" "}
                  A line joins two ideas found in the same passage. Bigger dots are in more documents, and filled ones have
                  been used in an answer. Pick one to explore it.
                </p>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-start justify-center gap-4 px-4 py-12 sm:px-12">
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              {documentCount > 0 ? "Your map is being drawn" : "Your map starts with a document"}
            </h2>
            <p className="max-w-md text-pretty leading-relaxed text-muted-foreground">
              {documentCount > 0
                ? "Cortex is still reading what you added. Ideas appear here as it finds them."
                : "Add a paper, an essay or some notes. Cortex finds the ideas in it and shows how they connect."}
            </p>
            <Button asChild>
              <Link href="/dashboard/notes">{documentCount > 0 ? "See progress" : "Add a document"}</Link>
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
