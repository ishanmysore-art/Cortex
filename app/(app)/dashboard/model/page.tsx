import { after } from "next/server";
import { ClaimList, type ClaimListItem } from "@/components/app/claim-list";
import { KnowledgeStateList } from "@/components/app/knowledge-state-list";
import { NoticeList } from "@/components/app/notice-list";
import {
  groupDoubts,
  listBeliefStates,
  listClaimEvidence,
  listDoubtLinks,
  listUserClaims,
} from "@/lib/claims";
import { listKnowledgeStates } from "@/lib/knowledge";
import { listNotices, markNoticesSurfaced } from "@/lib/notices";
import { createClient } from "@/lib/supabase/server";

export const metadata = {
  title: "Your model — Cortex",
  description: "What Cortex has recorded you explicitly saying, and the evidence for it.",
};

/** Evidence entries shown per claim. Enough to justify it, not a full history. */
const EVIDENCE_PER_CLAIM = 3;

function SectionCount({ value }: { value: number }) {
  return <span className="ml-1 font-normal tabular-nums text-muted-foreground">{value}</span>;
}

export default async function ModelPage() {
  const supabase = await createClient();

  const { claims } = await listUserClaims(supabase, {
    statuses: ["active", "archived", "retracted", "unsupported"],
    limit: 200,
  });
  const { evidence } = await listClaimEvidence(
    supabase,
    claims.map((claim) => claim.id),
  );
  const { states } = await listKnowledgeStates(supabase, { limit: 50 });
  const beliefStates = await listBeliefStates(supabase);
  const doubts = groupDoubts(claims, await listDoubtLinks(supabase));
  const { notices: allNotices } = await listNotices(supabase);
  // A question is shown only while it is still open: answered, or settled by
  // something the user said since, it has nothing left to ask.
  const notices = allNotices.filter(
    (notice) =>
      notice.kind !== "belief_check" ||
      (notice.response === "pending" &&
        beliefStates?.get(notice.payload.claimId as string)?.state === "contested"),
  );

  // Recorded after the response, because "the user saw it" is a different fact
  // from "Cortex detected it" and only the pair makes a dismissal meaningful.
  if (notices.some((notice) => notice.response === "pending")) {
    after(() => markNoticesSurfaced(supabase));
  }

  const evidenceByClaim = new Map<string, ClaimListItem["evidence"]>();
  for (const item of evidence) {
    const existing = evidenceByClaim.get(item.claimId) ?? [];
    if (existing.length >= EVIDENCE_PER_CLAIM) continue;
    existing.push({ id: item.id, excerpt: item.excerpt, occurredAt: item.occurredAt });
    evidenceByClaim.set(item.claimId, existing);
  }

  const items: ClaimListItem[] = claims.map((claim) => ({
    id: claim.id,
    claimType: claim.claimType,
    statement: claim.statement,
    status: claim.status,
    firstStatedAt: claim.firstStatedAt,
    lastStatedAt: claim.lastStatedAt,
    assertedBy: claim.assertedBy,
    confidence: claim.confidence,
    // Written when the inference was made; no longer true once it is doubted.
    confidenceMethod: ["contested", "closed"].includes(beliefStates?.get(claim.id)?.state ?? "")
      ? claim.confidenceMethod.replace("; no contradicting claim", "")
      : claim.confidenceMethod,
    belief: beliefStates?.get(claim.id),
    evidenceCount: claim.evidenceCount,
    evidence: evidenceByClaim.get(claim.id) ?? [],
  }));

  // A doubt is shown under what it is about, not as a belief of its own.
  const itemById = new Map(items.map((item) => [item.id, item]));
  const grouped = new Set<string>();
  for (const [beliefId, entries] of doubts) {
    itemById.get(beliefId)!.doubts = entries.map(({ claimId, relation }) => {
      grouped.add(claimId);
      const { id, statement, lastStatedAt, evidence: said } = itemById.get(claimId)!;
      return { id, statement, lastStatedAt, relation, excerpt: said[0]?.excerpt ?? null };
    });
  }
  const listed = items.filter((item) => !grouped.has(item.id));

  const isHeld = (item: ClaimListItem) =>
    item.status === "active" && item.belief?.state !== "closed";
  const active = listed.filter((item) => isHeld(item) && item.assertedBy === "user");
  const inferred = listed.filter((item) => isHeld(item) && item.assertedBy === "cortex");
  const closed = listed.filter((item) => !isHeld(item));

  return (
    <>
      <header className="border-b border-border/60 px-6 py-6">
        <h1 className="text-2xl font-semibold tracking-tight">Your model</h1>
        <p className="mt-1 max-w-prose text-sm text-pretty text-muted-foreground">
          What Cortex has recorded you explicitly saying, and the evidence for each. Nothing here
          is inferred — if something is wrong, remove it.
        </p>
      </header>

      <main className="mx-auto w-full max-w-3xl space-y-12 px-6 py-8">
        {notices.length > 0 && (
          <section>
            <h2 className="text-base font-semibold tracking-tight">
              Cortex noticed <SectionCount value={notices.length} />
            </h2>
            <p className="mb-4 mt-1 max-w-prose text-sm text-pretty text-muted-foreground">
              Counted patterns in your own material — not conclusions about what you know.
              Telling Cortex a notice was not useful removes it for good.
            </p>
            <NoticeList
              notices={notices.map((notice) => ({
                id: notice.id,
                kind: notice.kind,
                confidenceMethod: notice.confidenceMethod,
                response: notice.response,
                belief:
                  notice.kind === "belief_check"
                    ? {
                        claimId: notice.payload.claimId as string,
                        statement: notice.payload.statement as string,
                      }
                    : undefined,
              }))}
            />
          </section>
        )}

        <section>
          <h2 className="text-base font-semibold tracking-tight">
            Currently held <SectionCount value={active.length} />
          </h2>
          <div className="mt-4">
            <ClaimList claims={active} />
          </div>
        </section>

        {inferred.length > 0 && (
          <section>
            <h2 className="text-base font-semibold tracking-tight">
              What Cortex has inferred <SectionCount value={inferred.length} />
            </h2>
            <p className="mb-4 mt-1 max-w-prose text-sm text-pretty text-muted-foreground">
              Cortex worked these out from things you said on separate occasions — you did not
              state them directly. Each shows the reasoning and the statements behind it. Reject
              anything wrong; a rejection is permanent and Cortex will not infer it again.
            </p>
            <ClaimList claims={inferred} />
          </section>
        )}

        <section>
          <h2 className="text-base font-semibold tracking-tight">
            Ideas in your material <SectionCount value={states.length} />
          </h2>
          <p className="mb-4 mt-1 max-w-prose text-sm text-pretty text-muted-foreground">
            How often each idea appears in what you have added, and how often Cortex has cited it
            when answering you. Counts only — Cortex draws no conclusion from these about how well
            you know anything.
          </p>
          <KnowledgeStateList states={states} />
        </section>

        {closed.length > 0 && (
          <section>
            <h2 className="text-base font-semibold tracking-tight">
              No longer held <SectionCount value={closed.length} />
            </h2>
            <p className="mb-4 mt-1 max-w-prose text-sm text-pretty text-muted-foreground">
              Kept on purpose. That your thinking changed is part of your intellectual history.
            </p>
            <ClaimList claims={closed} />
          </section>
        )}
      </main>
    </>
  );
}
