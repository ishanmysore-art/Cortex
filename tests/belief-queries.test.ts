/** The reads and the one question, against a stand-in client. No network. */
import { describe, expect, it, vi } from "vitest";
import { listBeliefStates, raiseBeliefChecks } from "../lib/claims";

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

/** Serves at most `cap` rows per request, as PostgREST does. */
function client(tables: Record<string, unknown[]>, cap = 1_000, failing?: string) {
  const rpc = vi.fn(async () => ({ data: {}, error: null }));
  const from = (table: string) => {
    const query = {
      select: () => query,
      order: () => query,
      in: () => query,
      range: async (start: number, end: number) =>
        table === failing
          ? { data: null, error: { message: "unavailable" } }
          : { data: (tables[table] ?? []).slice(start, Math.min(end + 1, start + cap)), error: null },
    };
    return query;
  };
  return { rpc, supabase: { from, rpc } as never };
}

const context = (id: string) => ({ context: { conversationId: `c${id}`, messageId: `m${id}` } });
const support = (id: string, days: number) => ({
  claim_id: "research", observation_id: id, occurred_at: daysAgo(days), true_time_text: null, observations: context(id),
});
const tables = (action: string | null = null) => ({
  user_claims: [
    { id: "research", claim_type: "interest", status: "active", statement: "User loves research." },
    { id: "done", claim_type: "interest", status: "active", statement: "User is done with research." },
  ],
  claim_evidence: [support("1", 30), support("2", 20), support("3", 10)],
  claim_links: [
    { from_claim_id: "done", to_claim_id: "research", relation: "contradicts", observation_id: "9", occurred_at: daysAgo(1), excerpt: "I'm done with research", action_excerpt: action, observations: context("9") },
  ],
});

describe("raiseBeliefChecks", () => {
  it("asks one question about a contested belief", async () => {
    const { supabase, rpc } = client(tables());
    await raiseBeliefChecks(supabase, ["research"]);
    expect(rpc.mock.calls).toEqual([["raise_belief_check", { target_claim_id: "research", episode: 0 }]]);
  });

  it("asks nothing once the evidence has closed it", async () => {
    const { supabase, rpc } = client(tables("I quit the lab"));
    await raiseBeliefChecks(supabase, ["research"]);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("listBeliefStates", () => {
  it("reads past the server's row limit", async () => {
    const full = await listBeliefStates(client(tables()).supabase, daysAgo(0));
    const capped = await listBeliefStates(client(tables(), 1).supabase, daysAgo(0));
    expect(capped?.get("research")?.state).toBe("contested");
    expect(capped?.get("research")?.strength).toBeCloseTo(full!.get("research")!.strength);
  });

  it("reports unknown rather than guessing when evidence cannot be read", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await listBeliefStates(client(tables(), 1_000, "claim_links").supabase)).toBeNull();
  });
});
