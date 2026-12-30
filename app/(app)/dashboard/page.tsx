import { HomeStage } from "@/components/app/home-stage";
import { Page } from "@/components/app/page";
import { listBeliefStates } from "@/lib/claims";
import { countUnmapped, loadConceptGraph } from "@/lib/concepts/graph";
import { beliefQuestion, listNotices } from "@/lib/notices";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Home | Cortex" };

export default async function DashboardPage() {
  const supabase = await createClient();
  const [graph, unmapped, documents, conversations, { notices }] = await Promise.all([
    loadConceptGraph(supabase),
    countUnmapped(supabase),
    supabase.from("documents").select("id", { count: "exact", head: true }),
    supabase.from("conversations").select("id, title").order("updated_at", { ascending: false }).limit(4),
    listNotices(supabase),
  ]);

  const pending = notices.filter((notice) => notice.kind === "belief_check" && notice.response === "pending");
  // As on the model page: only while there is still something to ask.
  const states = pending.length > 0 ? await listBeliefStates(supabase) : null;
  const open = pending.find((notice) => states?.get(notice.payload.claimId as string)?.state === "contested");

  return (
    <Page>
      <HomeStage
        graph={graph}
        unmapped={unmapped}
        documentCount={documents.count ?? 0}
        recent={(conversations.data ?? []) as Array<{ id: string; title: string }>}
        openQuestion={open ? beliefQuestion(open.payload.statement as string) : null}
      />
    </Page>
  );
}
