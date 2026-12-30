"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { searchNotes, type SearchResult } from "@/app/actions/search";
import { SearchResultRow } from "@/components/app/search-result-row";
import { Trace } from "@/components/brand/trace";
import { cn } from "@/lib/utils";

type Outcome = { query: string; results: SearchResult[]; error?: string };

/** The query lives in the URL, so Back, reload and sharing a link all work. */
export function SearchView({ query, ideas }: { query: string; ideas: string[] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [isSearching, startSearch] = useTransition();
  const current = outcome?.query === query ? outcome : null;

  const shown = useRef(query);
  useEffect(() => {
    // Only when the URL moved on. On arrival this would wipe what was typed
    // while the page was still loading.
    if (input.current && shown.current !== query) input.current.value = query;
    shown.current = query;
    if (!query) return;
    let isStale = false;
    startSearch(async () => {
      const { results, error } = await searchNotes(query);
      if (!isStale) setOutcome({ query, results: results ?? [], error });
    });
    return () => {
      isStale = true;
    };
  }, [query]);

  const search = (text: string) => router.push(`/dashboard/search?q=${encodeURIComponent(text)}`);
  const isEmpty = !query;

  return (
    <div className={cn("mx-auto w-full max-w-4xl px-4 sm:px-8", isEmpty ? "pt-[14vh]" : "pt-8")}>
      <h1 className={cn("font-display font-semibold tracking-tight", isEmpty ? "text-4xl sm:text-5xl" : "sr-only")}>
        Find it by what it means
      </h1>
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          const text = input.current?.value.trim();
          if (text) search(text);
        }}
        className={cn("flex items-center gap-3 border-b-2 border-control transition-colors focus-within:border-you", isEmpty && "mt-8")}
      >
        <Search className="h-6 w-6 shrink-0 text-muted-foreground" aria-hidden />
        <input
          ref={input}
          name="q"
          type="search"
          defaultValue={query}
          autoFocus
          autoComplete="off"
          enterKeyHint="search"
          aria-label="Search your documents"
          placeholder="that part about rhythm and attention"
          className="h-16 w-full min-w-0 bg-transparent font-display text-2xl outline-none placeholder:text-muted-foreground/80 [&::-webkit-search-cancel-button]:hidden"
        />
        <span className="hidden text-sm text-muted-foreground sm:block">{isSearching ? <Trace /> : "Enter"}</span>
      </form>

      <div aria-live="polite" className="pb-16">
        {isEmpty && ideas.length > 0 && (
          <section className="mt-10">
            <h2 className="text-sm text-muted-foreground">Ideas in your documents</h2>
            <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1">
              {ideas.map((idea, n) => (
                <button
                  key={idea}
                  type="button"
                  onClick={() => search(idea)}
                  style={{ animationDelay: `${n * 35}ms` }}
                  className="min-h-11 animate-rise text-lg text-source underline-offset-[6px] transition-colors hover:text-foreground hover:underline"
                >
                  {idea}
                </button>
              ))}
            </p>
          </section>
        )}
        {!isEmpty && !current && (
          <p className="flex items-center gap-3 py-12 text-muted-foreground"><Trace /> Looking through your documents</p>
        )}
        {current?.error && <p role="alert" className="py-12 text-destructive">{current.error}</p>}
        {current && !current.error && current.results.length === 0 && (
          <div className="py-12">
            <h2 className="font-display text-2xl font-semibold tracking-tight">Nothing close to that</h2>
            <p className="mt-2 max-w-prose text-muted-foreground">Try describing the idea another way, or add the document it might be in.</p>
          </div>
        )}
        {current && current.results.length > 0 && (
          <>
            <p className="pt-5 text-sm text-muted-foreground">
              {current.results.length} {current.results.length === 1 ? "passage" : "passages"}, closest first
            </p>
            <ol className="divide-y divide-border">
              {current.results.map((result, n) => (
                <SearchResultRow key={result.id} result={result} order={n} />
              ))}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}
