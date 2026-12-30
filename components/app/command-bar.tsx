"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CircleDot, FileText, Folder, MessageCircle, Search } from "lucide-react";
import { listPaletteItems } from "@/app/actions/palette";
import { handOffQuestion } from "@/lib/ask-handoff";
import { filterPalette, type PaletteItem } from "@/lib/palette";
import { cn } from "@/lib/utils";

const KINDS = {
  page: { icon: ArrowRight, hint: "Go to" },
  question: { icon: MessageCircle, hint: "Past question" },
  idea: { icon: CircleDot, hint: "Idea" },
  folder: { icon: Folder, hint: "Folder" },
  document: { icon: FileText, hint: "Document" },
} as const;

type Row = { key: string; label: React.ReactNode; hint: string; icon: typeof Search; href: () => string };

/** One place to go anywhere, find anything, or ask. Opens with ⌘K or Ctrl+K. */
export function CommandBar() {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<PaletteItem[]>([]);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  function open() {
    setQuery("");
    setActive(0);
    dialog.current?.showModal();
    input.current?.focus();
    // Fetched on opening, so it is current and costs nothing until wanted.
    listPaletteItems().then(setItems, () => undefined);
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      if (dialog.current?.open) dialog.current.close();
      else open();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  function go(href: string) {
    dialog.current?.close();
    router.push(href);
  }

  const text = query.trim();
  const rows: Row[] = filterPalette(items, query).map((item) => ({
    key: `${item.kind}-${item.id}`,
    label: item.label,
    hint: KINDS[item.kind].hint,
    icon: KINDS[item.kind].icon,
    href: () => item.href,
  }));
  if (text) {
    const ask: Row = {
      key: "ask",
      label: <>Ask <q>{text}</q></>,
      hint: "Answer from your notes",
      icon: MessageCircle,
      href: () => handOffQuestion(text),
    };
    const search: Row = {
      key: "search",
      label: <>Search for <q>{text}</q></>,
      hint: "Find passages",
      icon: Search,
      href: () => `/dashboard/search?q=${encodeURIComponent(text)}`,
    };
    // A sentence is most likely a question; a word or two, something to find.
    if (text.split(/\s+/).length > 3) rows.unshift(ask, search);
    else rows.push(search, ask);
  }
  const current = Math.min(active, rows.length - 1);

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = (current + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
      setActive(next);
      document.getElementById(`command-${next}`)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (rows[current]) go(rows[current].href());
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={open}
        aria-label="Search or ask anything"
        aria-keyshortcuts="Meta+K Control+K"
        className="inline-flex h-11 items-center gap-2 rounded-[10px] px-3 text-sm text-muted-foreground transition duration-150 hover:text-foreground active:scale-[0.97] md:h-9 md:w-56 md:border md:border-control/60 md:bg-surface md:hover:border-foreground"
      >
        <Search className="h-5 w-5 md:h-4 md:w-4" aria-hidden />
        <span className="hidden md:inline">Search or ask</span>
        <kbd className="ml-auto hidden font-sans text-xs md:inline">⌘K</kbd>
      </button>

      <dialog
        ref={dialog}
        aria-label="Search or ask anything"
        onClick={(event) => event.target === event.currentTarget && event.currentTarget.close()}
        className="mx-auto mt-[12vh] w-[min(38rem,calc(100vw-1.5rem))] animate-pop overflow-hidden rounded-2xl border border-control/50 bg-surface-elevated p-0 text-foreground shadow-2xl shadow-black/30"
      >
        <div>
          <input
            ref={input}
            role="combobox"
            aria-expanded="true"
            aria-controls="command-list"
            aria-activedescendant={rows.length ? `command-${current}` : undefined}
            aria-label="Search or ask anything"
            autoComplete="off"
            placeholder="Find an idea, a document, or ask a question"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            className="h-16 w-full border-b border-border bg-transparent px-5 text-lg outline-none placeholder:text-muted-foreground"
          />
          <ul id="command-list" role="listbox" aria-label="Results" className="max-h-[min(24rem,55vh)] overflow-y-auto p-2">
            {rows.map((row, n) => (
              <li
                key={row.key}
                id={`command-${n}`}
                role="option"
                aria-selected={n === current}
                onPointerMove={() => setActive(n)}
                onClick={() => go(row.href())}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2",
                  n === current && "bg-foreground/8",
                )}
              >
                <row.icon className={cn("h-4 w-4 shrink-0", n === current ? "text-you" : "text-muted-foreground")} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{row.label}</span>
                <span className="shrink-0 text-sm text-muted-foreground">{row.hint}</span>
              </li>
            ))}
          </ul>
        </div>
      </dialog>
    </>
  );
}
