import { Page } from "@/components/app/page";
import { SearchView } from "@/components/app/search-view";
import { listKnowledgeStates } from "@/lib/knowledge";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "Search | Cortex",
  description: "Search your notes by meaning, not just keywords.",
};

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const { q } = await searchParams;
  const query = (Array.isArray(q) ? q[0] : q)?.trim() ?? "";
  const { states } = await listKnowledgeStates(await createClient(), { limit: 14 });

  return (
    <Page>
      <SearchView query={query} ideas={states.map((state) => state.label)} />
    </Page>
  );
}
