import { AskChat } from "@/components/app/ask-chat";
import { MemoryPanel } from "@/components/app/memory-panel";
import { Page } from "@/components/app/page";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Ask | Cortex" };

type AskPageProps = {
  /** `new` starts a fresh question; its value only tells one apart from the next. */
  searchParams: Promise<{ conversation?: string; new?: string }>;
};

export default async function AskPage({ searchParams }: AskPageProps) {
  const { conversation: requestedConversationId, new: fresh } = await searchParams;
  const supabase = await createClient();
  const { data: conversations } = await supabase
    .from("conversations")
    .select("id, title")
    .order("updated_at", { ascending: false })
    .limit(30);
  const selectedConversationId = (conversations ?? []).some((conversation: { id: string }) => conversation.id === requestedConversationId)
    ? requestedConversationId!
    : fresh !== undefined
      ? null
      : (conversations?.[0] as { id: string } | undefined)?.id ?? null;

  const [messagesResult, memoriesResult] = await Promise.all([
    selectedConversationId
      ? supabase
          .from("messages")
          .select("id, role, content, status")
          .eq("conversation_id", selectedConversationId)
          .order("created_at", { ascending: true })
      : Promise.resolve({ data: [] as Array<{ id: string; role: "user" | "assistant"; content: string; status: "streaming" | "completed" | "failed" }> }),
    supabase
      .from("memories")
      .select("id, content")
      .eq("status", "active")
      .order("updated_at", { ascending: false })
      .limit(20),
  ]);

  const messageIds = (messagesResult.data ?? []).map((message: { id: string }) => message.id);
  const { data: citationRows } = messageIds.length
    ? await supabase
        .from("message_citations")
        .select("message_id, citation_index, document_title_snapshot, excerpt_snapshot, page_start, page_end")
        .in("message_id", messageIds)
        .order("citation_index", { ascending: true })
    : { data: [] };

  const citationsByMessage = new Map<string, Array<{
    citationIndex: number;
    documentTitle: string;
    excerpt: string;
    pageStart: number | null;
    pageEnd: number | null;
  }>>();
  for (const citation of citationRows ?? []) {
    const row = citation as {
      message_id: string;
      citation_index: number;
      document_title_snapshot: string;
      excerpt_snapshot: string;
      page_start: number | null;
      page_end: number | null;
    };
    const entries = citationsByMessage.get(row.message_id) ?? [];
    entries.push({
      citationIndex: row.citation_index,
      documentTitle: row.document_title_snapshot,
      excerpt: row.excerpt_snapshot,
      pageStart: row.page_start,
      pageEnd: row.page_end,
    });
    citationsByMessage.set(row.message_id, entries);
  }

  const initialMessages = (messagesResult.data ?? []).map((message: {
    id: string;
    role: "user" | "assistant";
    content: string;
    status: "streaming" | "completed" | "failed";
  }) => ({ ...message, citations: citationsByMessage.get(message.id) ?? [] }));

  return (
    <Page>
      <AskChat
        // Without a key, choosing another conversation would keep showing this one.
        key={selectedConversationId ?? `new-${fresh}`}
        initialConversationId={selectedConversationId}
        initialMessages={initialMessages}
        conversations={(conversations ?? []) as Array<{ id: string; title: string }>}
      >
        <MemoryPanel memories={(memoriesResult.data ?? []) as Array<{ id: string; content: string }>} />
      </AskChat>
    </Page>
  );
}
