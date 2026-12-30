"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Trash2 } from "lucide-react";
import { deleteConversations } from "@/app/actions/conversations";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";

type Conversation = { id: string; title: string };

export function PastQuestions({
  conversations,
  currentId,
  disabled,
  onDeleted,
}: {
  conversations: Conversation[];
  currentId: string | null;
  /** While an answer is being written, its conversation must stay put. */
  disabled: boolean;
  onDeleted: (target: string | "all") => void;
}) {
  const [confirming, setConfirming] = useState<Conversation | "all" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDeleting, startDelete] = useTransition();
  if (conversations.length === 0) return <div className="lg:flex-1" />;

  function remove(target: string | "all") {
    setError(null);
    startDelete(async () => {
      const result = await deleteConversations(target);
      if (result.error) setError(result.error);
      else onDeleted(target);
    });
  }

  return (
    <>
      <nav aria-label="Past questions" className="mt-3 max-h-64 min-h-0 overflow-y-auto lg:max-h-none lg:flex-1">
        <ul>
          {conversations.map((conversation) => {
            const isCurrent = conversation.id === currentId;
            return (
              <li
                key={conversation.id}
                className={cn(
                  "group flex items-center border-l-2 text-sm transition-colors",
                  isCurrent ? "border-you" : "border-transparent hover:border-control",
                )}
              >
                <Link
                  href={`/dashboard/ask?conversation=${conversation.id}`}
                  aria-current={isCurrent ? "true" : undefined}
                  title={conversation.title}
                  className={cn(
                    "flex min-h-10 min-w-0 flex-1 items-center px-3 transition-colors pointer-coarse:min-h-11",
                    isCurrent ? "font-medium text-foreground" : "text-muted-foreground group-hover:text-foreground",
                  )}
                >
                  <span className="truncate">{conversation.title}</span>
                </Link>
                {/* Out of the way with a mouse, always there for touch. */}
                <button
                  type="button"
                  aria-label={`Delete conversation: ${conversation.title}`}
                  disabled={disabled || isDeleting}
                  onClick={() => setConfirming(conversation)}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground opacity-0 transition hover:text-destructive focus-visible:opacity-100 focus-visible:-outline-offset-2 group-hover:opacity-100 disabled:pointer-events-none pointer-coarse:h-11 pointer-coarse:w-11 pointer-coarse:opacity-100"
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
      {error && <p role="alert" className="px-3 pt-2 text-sm text-destructive">{error}</p>}
      <button
        type="button"
        disabled={disabled || isDeleting}
        onClick={() => setConfirming("all")}
        className="mt-2 min-h-9 shrink-0 self-start rounded-md px-3 text-sm text-muted-foreground transition-colors hover:text-destructive disabled:opacity-50 pointer-coarse:min-h-11"
      >
        {isDeleting ? "Deleting" : "Delete all conversations"}
      </button>
      {confirming && (
        <ConfirmDialog
          title={confirming === "all" ? "Delete every conversation?" : "Delete this conversation?"}
          description={`${
            confirming === "all" ? "All your questions and their answers" : `“${confirming.title}” and its answers`
          } will be removed, and ideas found only there leave your map. This can't be undone. Goals and opinions you mentioned stay in Your model.`}
          confirmLabel={confirming === "all" ? "Delete all" : "Delete it"}
          cancelLabel={confirming === "all" ? "Keep them" : undefined}
          onClose={() => setConfirming(null)}
          onConfirm={() => remove(confirming === "all" ? "all" : confirming.id)}
        />
      )}
    </>
  );
}
