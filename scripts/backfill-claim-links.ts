/**
 * Links claims made before claim links existed. Apply the belief_links migration
 * first. Sends old messages to the claim model, so it costs API calls.
 *
 * Dry run (default) prints the claims and links it would add and writes nothing:
 *   npx tsx --env-file .env.local scripts/backfill-claim-links.ts
 * Then:
 *   npx tsx --env-file .env.local scripts/backfill-claim-links.ts --apply
 *
 * Safe to stop and rerun: messages that already have links are skipped.
 */
import { backfillUserLinks } from "@/lib/claims/backfill";
import { fetchAll } from "@/lib/claims/queries";
import { createAdminClient } from "@/lib/supabase/admin";

async function main() {
  const apply = process.argv.includes("--apply");
  // Named first: pointing at the wrong project is the likeliest mistake.
  console.log(`Target: ${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").host}`);
  console.log(apply ? "Mode: APPLY" : "Mode: dry run, nothing will be written");

  const supabase = createAdminClient();
  const conversations = await fetchAll<{ user_id: string }>((from, to) =>
    supabase.from("conversations").select("user_id").order("id").range(from, to),
  );
  let failures = 0;
  for (const userId of new Set(conversations.map((row) => row.user_id))) {
    const report = await backfillUserLinks(supabase, userId, {
      apply,
      onStep: (message, candidates) => {
        for (const candidate of candidates) {
          if (!message.hasStatedObservation) {
            console.log(`  ${message.created_at.slice(0, 10)} "${candidate.excerpt}" => ${candidate.claimType}: ${candidate.statement}`);
          }
          for (const link of candidate.links ?? []) {
            console.log(`  ${message.created_at.slice(0, 10)} "${link.excerpt}" ${link.relation} ${link.targetClaimId}`);
          }
        }
      },
    });
    failures += report.failures;
    console.log(userId, report);
  }
  if (failures > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("Backfill failed:", error);
  process.exit(1);
});
