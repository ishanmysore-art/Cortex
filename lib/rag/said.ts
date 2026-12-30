import type { SupabaseClient } from "@supabase/supabase-js";
import {
  asksAboutChange,
  buildThreads,
  describeStanding,
  describeThread,
  loadHistoryRows,
  loadStatedReasons,
  standingOn,
  threadsAbout,
  timeNamed,
} from "@/lib/claims";
import openai from "@/lib/openai/client";
import type { RetrievedEvidence } from "@/lib/rag/retrieval";
import { collectSaid, SAID_ID_PREFIX, saidDate, saidTitle, type Said } from "@/lib/said";

const MAX_LOADED = 300;
/** Up to this many are simply all given to the model. */
const MAX_USED = 30;
/** Always among them, for "what have I been thinking about?". */
const MOST_RECENT = 10;
const MAX_CHARS = 1_200;

/** What the user has said that could bear on a message. RLS scopes every read. */
export async function retrieveSaid(supabase: SupabaseClient, message: { id: string; content: string }): Promise<RetrievedEvidence[]> {
  const [messages, claims, memories] = await Promise.all([
    supabase
      .from("messages")
      .select("id, content, created_at")
      .eq("role", "user")
      .neq("id", message.id)
      .order("created_at", { ascending: false })
      .limit(MAX_LOADED),
    supabase
      .from("user_claims")
      .select("id, statement, status, last_stated_at, claim_evidence(source_message_id)")
      .eq("asserted_by", "user")
      .order("last_stated_at", { ascending: false })
      .limit(MAX_LOADED),
    supabase.from("memories").select("id, content, updated_at").eq("status", "active").order("updated_at", { ascending: false }).limit(50),
  ]);
  const error = messages.error ?? claims.error ?? memories.error;
  if (error) throw new Error(`Unable to load what the user has said: ${error.message}`);

  const said = collectSaid({ messages: messages.data ?? [], claims: claims.data ?? [], memories: memories.data ?? [] } as Parameters<
    typeof collectSaid
  >[0], message.content);
  const used = said.length <= MAX_USED ? said : await closest(said, message.content);
  return used.map((item) => ({
    id: `${SAID_ID_PREFIX}${item.id}`,
    document_id: "",
    chunk_index: -1,
    content: item.text.slice(0, MAX_CHARS),
    similarity: 1,
    document_title: saidTitle(item.at),
    document_file_type: "",
    page_start: null,
    page_end: null,
  }));
}

/**
 * For a question about how the user's view moved: each path as one source, so the
 * order, the turning points and what ended are not left for the model to guess.
 */
export async function retrieveChanges(supabase: SupabaseClient, question: string): Promise<RetrievedEvidence[]> {
  if (!asksAboutChange(question)) return [];
  const now = new Date();
  const rows = await loadHistoryRows(supabase);
  const threads = threadsAbout(buildThreads(rows, now.toISOString()), question);
  const reasons = await loadStatedReasons(supabase, threads);
  const source = (id: string, at: string, content: string): RetrievedEvidence => ({
    id: `${SAID_ID_PREFIX}${id}`,
    document_id: "",
    chunk_index: -1,
    content: content.slice(0, 2_400),
    similarity: 1,
    document_title: saidTitle(at),
    document_file_type: "",
    page_start: null,
    page_end: null,
  });

  const day = timeNamed(question, now)?.toISOString();
  const held = day ? describeStanding(standingOn(rows, day, now.toISOString()), question, day, saidDate) : null;
  return [
    ...(day && held ? [source(`held:${day}`, day, held)] : []),
    ...threads.map((thread) => source(`change:${thread.id}`, thread.movedAt, describeThread(thread, reasons, saidDate))),
  ];
}

/** The most recent, and those nearest in meaning. */
async function closest(said: Said[], query: string): Promise<Said[]> {
  const recent = said.slice(0, MOST_RECENT);
  const older = said.slice(MOST_RECENT);
  const { data } = await openai.embeddings.create({
    model: "text-embedding-3-small",
    input: [query, ...older.map((item) => item.text.slice(0, MAX_CHARS))],
  });
  const [target, ...rest] = data.map((row) => row.embedding);
  const nearness = rest.map((vector) => vector.reduce((sum, value, n) => sum + value * target[n], 0));
  return [
    ...recent,
    ...older
      .map((item, n) => ({ item, near: nearness[n] }))
      .sort((a, b) => b.near - a.near)
      .slice(0, MAX_USED - MOST_RECENT)
      .map(({ item }) => item),
  ];
}
