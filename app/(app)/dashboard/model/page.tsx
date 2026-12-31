import { after } from "next/server";
import { ClaimList, type ClaimListItem } from "@/components/app/claim-list";
import { KnowledgeStateList } from "@/components/app/knowledge-state-list";
import { ModelTabs } from "@/components/app/model-tabs";
import { NoticeList } from "@/components/app/notice-list";
import { Page } from "@/components/app/page";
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
  title: "Your model | Cortex",
  description: "What Cortex has recorded you explicitly saying, and the evidence for it.",
};

/** Evidence entries shown per claim. Enough to justify it, not a full history. */
const EVIDENCE_PER_CLAIM = 3;

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-16">
      <h2 className="font-display text-2xl font-semibold tracking-tight">{title}</h2>
      {description && <p className="mt-1.5 max-w-prose text-pretty leading-relaxed text-muted-foreground">{description}</p>}
      <div className="mt-6">{children}</div>
    </section>
  );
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

  // Questions first: they are the only thing here waiting on the user.
  const sortedNotices = [...notices].sort(
    (a, b) => Number(b.kind === "belief_check") - Number(a.kind === "belief_check"),
  );

  return (
    <Page>
      <div className="mx-auto w-full max-w-5xl px-4 pb-24 pt-10 sm:px-8">
        <h1 className="font-display text-4xl font-semibold tracking-tight">Your model</h1>
        <p className="mt-2 max-w-prose text-pretty text-muted-foreground">
          What you&rsquo;ve told Cortex you want, think and care about, in your words. If something is wrong or has
          changed, say so here.
        </p>
        <ModelTabs current="Now" />

        {sortedNotices.length > 0 && (
          <div className="mt-8">
            <NoticeList
              notices={sortedNotices.map((notice) => ({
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
          </div>
        )}

        <Section title="Where you stand now">
          <ClaimList claims={active} />
        </Section>

        {inferred.length > 0 && (
          <Section
            title="What Cortex worked out"
            description="You never said these directly. Cortex put them together from things you said at different times. If you reject one, it won't be suggested again."
          >
            <ClaimList claims={inferred} />
          </Section>
        )}

        {closed.length > 0 && (
          <Section title="No longer current" description="Kept on purpose. See Over time for how each one changed.">
            <ClaimList claims={closed} />
          </Section>
        )}

        <Section
          title="Ideas you've met"
          description="One dot for each time an idea came up in your documents, and one for each time Cortex cited it. It counts encounters, not how well you know something."
        >
          <KnowledgeStateList states={states} />
        </Section>
      </div>
    </Page>
  );
}
