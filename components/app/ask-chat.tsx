"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, Plus } from "lucide-react";
import { Answer } from "@/components/app/answer";
import { Inline, Prose } from "@/components/app/prose";
import { Composer } from "@/components/app/composer";
import { PastQuestions } from "@/components/app/past-questions";
import { Trace } from "@/components/brand/trace";
import { Button } from "@/components/ui/button";
import { takeQuestion } from "@/lib/ask-handoff";
import { isSaidTitle } from "@/lib/said";
import { cn } from "@/lib/utils";
import { scrollBehavior } from "@/lib/viz/motion";

type Citation = {
  citationIndex: number;
  documentTitle: string;
  excerpt: string;
  pageStart: number | null;
  pageEnd: number | null;
};

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: "streaming" | "completed" | "failed";
  citations: Citation[];
  /** Arrived while the page was open, so it is revealed rather than just there. */
  isNew?: boolean;
};

type Conversation = { id: string; title: string };

type AskChatProps = {
  initialConversationId: string | null;
  initialMessages: ChatMessage[];
  conversations: Conversation[];
  /** Sits under the list of past questions. */
  children?: ReactNode;
};

export function AskChat({ initialConversationId, initialMessages, conversations, children }: AskChatProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const latest = useRef<HTMLElement>(null);
  const [conversationId, setConversationId] = useState(initialConversationId);
  const [messages, setMessages] = useState(initialMessages);
  const [conversationList, setConversationList] = useState(conversations);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [showPast, setShowPast] = useState(false);

  async function ask(question: string) {
    if (isStreaming) return;

    const temporaryUserId = `user-${crypto.randomUUID()}`;
    const temporaryAssistantId = `assistant-${crypto.randomUUID()}`;
    setError(null);
    setIsStreaming(true);
    setMessages((current) => [
      ...current,
      { id: temporaryUserId, role: "user", content: question, status: "completed", citations: [] },
      { id: temporaryAssistantId, role: "assistant", content: "", status: "streaming", citations: [], isNew: true },
    ]);
    setDraft("");

    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, conversationId }),
      });
      if (!response.ok || !response.body) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error ?? "Unable to start an answer.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";

        for (const event of events) {
          if (!event.startsWith("data: ")) continue;
          const payload = JSON.parse(event.slice(6)) as {
            type: string;
            text?: string;
            error?: string;
            conversationId?: string;
            userMessageId?: string;
            assistantMessageId?: string;
            citations?: Citation[];
          };

          if (payload.type === "meta" && payload.conversationId && payload.userMessageId && payload.assistantMessageId) {
            setConversationId(payload.conversationId);
            setMessages((current) => current.map((message) => {
              if (message.id === temporaryUserId) return { ...message, id: payload.userMessageId! };
              if (message.id === temporaryAssistantId) return { ...message, id: payload.assistantMessageId! };
              return message;
            }));
            setConversationList((current) => current.some((item) => item.id === payload.conversationId)
              ? current
              : [{ id: payload.conversationId!, title: question.slice(0, 80) }, ...current]);
            // So a reload, or coming back, returns to this conversation.
            window.history.replaceState(null, "", `/dashboard/ask?conversation=${payload.conversationId}`);
          }

          if (payload.type === "delta" && payload.text) {
            setMessages((current) => current.map((message) =>
              message.id === temporaryAssistantId || message.status === "streaming"
                ? { ...message, content: `${message.content}${payload.text}` }
                : message,
            ));
          }

          if (payload.type === "done") {
            setMessages((current) => current.map((message) =>
              message.id === temporaryAssistantId || message.status === "streaming"
                ? { ...message, status: "completed", citations: payload.citations ?? [] }
                : message,
            ));
          }

          if (payload.type === "error") {
            setError(payload.error ?? "The answer could not be completed.");
            setMessages((current) => current.map((message) =>
              message.id === temporaryAssistantId || message.status === "streaming"
                ? { ...message, status: "failed" }
                : message,
            ));
          }
        }
      }
    } catch (streamError) {
      setError(streamError instanceof Error ? streamError.message : "The answer could not be completed.");
      setMessages((current) => current.map((message) =>
        message.id === temporaryAssistantId ? { ...message, status: "failed" } : message,
      ));
      // Never make anyone type a question twice.
      setDraft((current) => current || question);
    } finally {
      setIsStreaming(false);
    }
  }

  const askNow = useRef(ask);
  useEffect(() => {
    askNow.current = ask;
  });
  // A question sent from Home or the command bar is asked on arrival.
  useEffect(() => {
    const question = takeQuestion();
    if (question) void askNow.current(question);
    else if (window.matchMedia("(pointer: fine)").matches) inputRef.current?.focus({ preventScroll: true });
  }, []);

  const count = messages.length;
  useEffect(() => {
    if (count > 0) latest.current?.scrollIntoView({ block: "start", behavior: scrollBehavior() });
  }, [count]);

  const turns: Array<{ question: ChatMessage | null; answer: ChatMessage | null }> = [];
  for (const message of messages) {
    if (message.role === "user") turns.push({ question: message, answer: null });
    else if (turns.length > 0 && !turns[turns.length - 1].answer) turns[turns.length - 1].answer = message;
    else turns.push({ question: null, answer: message });
  }

  return (
    <div className="grid flex-1 grid-cols-1 grid-rows-[auto_1fr] lg:grid-rows-1 lg:grid-cols-[17rem_minmax(0,1fr)]">
      <aside className="border-b border-border px-4 py-3 lg:sticky lg:top-16 lg:flex lg:h-[calc(100dvh-4rem)] lg:flex-col lg:border-b-0 lg:border-r lg:py-6">
        <div className="flex items-center gap-2 lg:block">
          <Button asChild variant="secondary" size="sm" className="lg:w-full">
            <Link href={`/dashboard/ask?new=${count}-${conversationId ?? ""}`}>
              <Plus className="h-4 w-4" aria-hidden /> New question
            </Link>
          </Button>
          <Button variant="ghost" size="sm" className="lg:hidden" aria-expanded={showPast} onClick={() => setShowPast(!showPast)}>
            Past questions
            <ChevronDown className={cn("h-4 w-4 transition-transform", showPast && "rotate-180")} aria-hidden />
          </Button>
        </div>
        <div className={cn("min-h-0 flex-1 flex-col lg:flex", showPast ? "flex" : "hidden")}>
          <PastQuestions
            conversations={conversationList}
            currentId={conversationId}
            disabled={isStreaming}
            onDeleted={(target) => {
              setConversationList((current) => (target === "all" ? [] : current.filter((item) => item.id !== target)));
              // Replaced, so Back cannot lead to a conversation that is gone.
              // One or the other: a refresh on top of a navigation stalls it.
              if (target === "all" || target === conversationId) router.replace(`/dashboard/ask?new=${Date.now()}`);
              else router.refresh();
            }}
          />
          {children}
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <h1 className="sr-only">Ask</h1>
        <div className="flex-1 px-4 pb-10 sm:px-8 lg:px-12">
          {turns.length === 0 ? (
            <div className="flex min-h-[45vh] max-w-2xl flex-col justify-end pb-4">
              <h2 className="animate-rise font-display text-4xl font-semibold tracking-tight">Ask about anything you&rsquo;ve written or said</h2>
              <p className="mt-3 max-w-prose animate-rise text-pretty text-lg leading-relaxed text-muted-foreground [animation-delay:80ms]">
                Or say what you&rsquo;re thinking. Answers come only from your documents and what you&rsquo;ve told Cortex, and
                show which. Goals and opinions you mention are also kept in Your model.
              </p>
            </div>
          ) : (
            turns.map((turn, n) => (
              <Turn key={turn.question?.id ?? turn.answer?.id} {...turn} ref={n === turns.length - 1 ? latest : undefined} />
            ))
          )}
        </div>

        <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] border-t border-border bg-background px-4 py-3 sm:px-8 md:bottom-0 lg:px-12 lg:py-5">
          <div className="max-w-3xl">
            {error && <p role="alert" className="mb-2 animate-pop text-sm text-destructive">{error} Your question is still here if you want to try again.</p>}
            <Composer
              inputRef={inputRef}
              value={draft}
              onChange={setDraft}
              onSend={(question) => {
                setDraft("");
                void ask(question);
              }}
              busy={isStreaming}
              placeholder={turns.length > 0 ? "Ask a follow-up, or add a thought" : "Ask your notes, or just say what's on your mind"}
            />
            <p className="sr-only" aria-live="polite">{isStreaming ? "Reading your notes" : ""}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** One question and its answer, set as a page to read rather than chat bubbles. */
function Turn({
  question,
  answer,
  ref,
}: {
  question: ChatMessage | null;
  answer: ChatMessage | null;
  ref?: React.Ref<HTMLElement>;
}) {
  const sources = useRef(new Map<number, HTMLLIElement>());

  function showSource(index: number) {
    const element = sources.current.get(index);
    if (!element) return;
    element.scrollIntoView({ block: "nearest", behavior: scrollBehavior() });
    element.style.animation = "none";
    void element.offsetWidth;
    element.style.animation = "flash 1.4s ease-out";
  }

  return (
    <article ref={ref} className="scroll-mt-16 border-b border-border py-10 last:border-b-0 lg:last:min-h-[40vh]">
      {question && (
        <h2
          className={cn(
            "max-w-3xl whitespace-pre-wrap border-l-[3px] border-you pl-4 font-display font-medium tracking-tight text-pretty",
            question.content.length > 180 ? "text-lg leading-normal" : "text-2xl leading-snug",
          )}
        >
          <Inline text={question.content} />
        </h2>
      )}

      {answer && (
        <div className="mt-6 grid gap-8 xl:grid-cols-[minmax(0,42rem)_minmax(14rem,20rem)]">
          <div className="min-w-0 pl-[19px]">
            {answer.content ? (
              <Answer
                text={answer.content}
                reveal={Boolean(answer.isNew)}
                sources={new Set(answer.citations.map((citation) => citation.citationIndex))}
                onCite={showSource}
              />
            ) : answer.status === "streaming" ? (
              <p className="flex animate-rise items-center gap-3 text-muted-foreground">
                <Trace /> Reading your notes
              </p>
            ) : (
              answer.status !== "failed" && <p className="text-muted-foreground">No answer was generated.</p>
            )}
            {answer.status === "failed" && <p className="mt-2 text-sm text-destructive">This answer was interrupted.</p>}
          </div>

          {answer.citations.length > 0 && (
            <aside aria-label="Sources" className={cn("pl-[19px] xl:pl-0", answer.isNew && "animate-rise [animation-delay:700ms]")}>
              <ol className="space-y-1">
                {answer.citations.map((citation) => (
                  <li
                    key={citation.citationIndex}
                    ref={(element) => {
                      if (element) sources.current.set(citation.citationIndex, element);
                      else sources.current.delete(citation.citationIndex);
                    }}
                    className="rounded-lg"
                  >
                    <details className="group px-3 py-2">
                      <summary className="flex min-h-9 list-none items-start gap-2.5 text-sm [&::-webkit-details-marker]:hidden">
                        <span className="rounded-md bg-cortex/15 px-1.5 font-medium tabular-nums text-cortex">{citation.citationIndex}</span>
                        <span className="min-w-0 flex-1">
                          <span className={cn("block break-words font-medium", isSaidTitle(citation.documentTitle) ? "text-you" : "text-source")}>{citation.documentTitle}</span>
                          <span className="line-clamp-2 text-muted-foreground group-open:hidden"><Inline text={citation.excerpt} /></span>
                        </span>
                      </summary>
                      <Prose text={citation.excerpt} className="mt-1 space-y-2 pl-8 text-sm leading-relaxed" />
                      {citation.pageStart && (
                        <p className="mt-1 pl-8 text-sm text-muted-foreground">
                          Page {citation.pageStart}
                          {citation.pageEnd && citation.pageEnd !== citation.pageStart ? ` to ${citation.pageEnd}` : ""}
                        </p>
                      )}
                    </details>
                  </li>
                ))}
              </ol>
            </aside>
          )}
        </div>
      )}
    </article>
  );
}
