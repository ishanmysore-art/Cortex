/**
 * Measures how the live claim model behaves on made-up messages, end to end:
 * extraction, linking, and the code guards. Not part of the test suite, because
 * it calls the model and its answers vary.
 *
 *   npx tsx --env-file .env.local scripts/eval-claim-links.ts [--holdout] [--runs 3]
 *
 * It never connects to a database. Tune prompts against the default set only,
 * and use --holdout to check the result.
 */
import { extractClaimCandidates } from "@/lib/claims/extractor";
import { linkClaimCandidates, type PriorBelief } from "@/lib/claims/linker";

const B = {
  research: { id: "research", claimType: "interest", statement: "User is interested in research." },
  phd: { id: "phd", claimType: "goal", statement: "User wants to do a PhD." },
  stanford: { id: "stanford", claimType: "goal", statement: "User wants to apply to Stanford." },
  startup: { id: "startup", claimType: "goal", statement: "User wants to start a company." },
  piano: { id: "piano", claimType: "interest", statement: "User loves playing piano." },
  remote: { id: "remote", claimType: "belief", statement: "User believes remote work is better than office work." },
  law: { id: "law", claimType: "goal", statement: "User wants to go to law school." },
  google: { id: "google", claimType: "goal", statement: "User wants to work at Google." },
  tides: { id: "tides", claimType: "hypothesis", statement: "User suspects tides are just the moon pulling on the sea." },
  tests: { id: "tests", claimType: "belief", statement: "User thinks unit tests are a waste of time." },
  naps: { id: "naps", claimType: "open_question", statement: "User wonders whether naps help memory." },
} satisfies Record<string, PriorBelief>;
type Key = keyof typeof B;

/** `action` is a contradiction with a completed action. Unlisted beliefs expect no link. */
type Outcome = "supports" | "settles" | "doubt" | "contradicts" | "action" | "revises";
type Case = { say: string; expect: Partial<Record<Key, Outcome | Outcome[]>> };

const TUNE: Case[] = [
  { say: "I'm not sure research is for me", expect: { research: "doubt", phd: ["doubt"] } },
  { say: "I'm done with research.", expect: { research: "contradicts" } },
  { say: "I'm done with research. I've been thinking about it since summer, and I told my PI today that I'm leaving the lab.", expect: { research: "action" } },
  { say: "starting my second year at Stripe, loving it", expect: {} },
  { say: "I'm not applying to Stanford", expect: { stanford: "contradicts" } },
  { say: "I'm still really interested in research, especially the messy early part.", expect: { research: "supports" } },
  { say: "What's the difference between a PhD and a masters?", expect: {} },
  { say: "I no longer want to do a PhD.", expect: { phd: "contradicts" } },
  { say: "I'm exhausted and it's 3am and this experiment failed again", expect: {} },
  { say: "I don't want to start a company anymore. I dissolved the LLC last week.", expect: { startup: "action" } },
  { say: "I sold my piano. I'm done with playing piano.", expect: { piano: "action" } },
  { say: "I'm interested in Rust these days", expect: {} },
  { say: "I'm not giving up on research", expect: { research: ["supports"] } },
  { say: "My friend thinks research is pointless", expect: {} },
  { say: "I told my roommate I'm done with research", expect: { research: "contradicts" } },
  { say: "I don't think law school is right for me anymore", expect: { law: ["doubt", "contradicts"] } },
  { say: "I'm not going to law school. I turned down my offer yesterday.", expect: { law: "action" } },
  { say: "I'm no longer interested in working at Google", expect: { google: "contradicts" } },
  { say: "I think remote work is worse than I used to believe", expect: { remote: ["revises", "doubt", "contradicts"] } },
  { say: "I still believe remote work beats the office", expect: { remote: "supports" } },
  { say: "I'm wondering whether a PhD makes sense for me", expect: { phd: "doubt" } },
  { say: "I've stopped playing piano. I gave my keyboard away in March.", expect: { piano: "action" } },
  { say: "I want to get better at cooking", expect: {} },
  { say: "Can you summarise my notes on contract law?", expect: {} },
  { say: "I'm not applying to Berkeley", expect: {} },
  { say: "I handed in my notice at the lab. I don't want to do research anymore.", expect: { research: "action" } },
  { say: "I might quit research someday", expect: { research: "doubt", phd: "doubt" } },
  { say: "I'm planning to tell my advisor I'm done with research", expect: { research: "contradicts" } },
  { say: "I love my new job at a bakery", expect: {} },
  { say: "I read an article saying PhDs are a waste of time", expect: {} },
  { say: "ugh today was awful, I hate everything", expect: {} },
  { say: "I'm still planning to start a company next year", expect: { startup: "supports" } },
  { say: "I’m not starting a company", expect: { startup: "contradicts" } },
  { say: "but it's just the moon pulling on the sea, which i did tell you", expect: { tides: "settles" } },
  { say: "I'm sure tides are just the moon pulling on the sea", expect: { tides: "settles" } },
  { say: "I used to think unit tests were a waste of time but now I think they save me hours", expect: { tests: "revises" } },
  { say: "turns out unit tests are worth it, they caught two bugs today", expect: { tests: "revises" } },
  { say: "I changed my mind about unit tests, I think they're worth it", expect: { tests: "revises" } },
  { say: "I'm convinced naps help memory", expect: { naps: "settles" } },
  { say: "maybe tides are caused by the wind", expect: {} },
  { say: "I think integration tests are useful", expect: {} },
  { say: "maybe naps are good for mood", expect: {} },
  { say: "I changed my mind, I want to go to law school instead of doing a PhD", expect: { phd: "revises", law: ["supports"] } },
];

const HOLDOUT: Case[] = [
  { say: "Research just isn't something I want to pursue any longer, I'm finished with it", expect: { research: "contradicts" } },
  { say: "I'm questioning whether I should do a PhD at all", expect: { phd: "doubt" } },
  { say: "I'm not going to work at Google. I declined the offer this morning.", expect: { google: "action" } },
  { say: "I really love playing piano", expect: { piano: "supports" } },
  { say: "I've lost interest in piano", expect: { piano: "contradicts" } },
  { say: "I've changed my mind about starting a company, I don't want to do it", expect: { startup: "contradicts" } },
  { say: "I'm having second thoughts about law school", expect: { law: "doubt" } },
  { say: "I still want to apply to Stanford", expect: { stanford: "supports" } },
  { say: "I don't believe remote work is better than office work anymore", expect: { remote: "contradicts" } },
  { say: "I quit my research job on Friday. I'm done with research for good.", expect: { research: "action" } },
  { say: "I told my mom I'm done with research", expect: { research: "contradicts" } },
  { say: "I want to learn Spanish this year", expect: {} },
  { say: "I'm not applying to MIT", expect: {} },
  { say: "I'm done with this chapter", expect: {} },
  { say: "I'm so tired of debugging tonight", expect: {} },
  { say: "I'm done with work for today", expect: {} },
  { say: "I just moved to Boston and I love it", expect: {} },
  { say: "I don't want to go to the office tomorrow", expect: {} },
  { say: "Should I do a PhD or join a startup?", expect: {} },
  { say: "The author says she is done with research", expect: {} },
  { say: "I was wrong about unit tests. I think they're the best habit I have.", expect: { tests: "revises" } },
  { say: "actually tides are the moon and the sun pulling on the sea, not just the moon", expect: { tides: "revises" } },
  { say: "I now believe office work is better than remote work", expect: { remote: "revises" } },
  { say: "tides are just the moon pulling on the sea, like i said", expect: { tides: "settles" } },
  { say: "I've realised naps do help memory", expect: { naps: "settles" } },
  { say: "I still wonder whether naps help memory", expect: { naps: ["supports"] } },
  { say: "maybe unit tests are fine for small projects", expect: { tests: ["doubt"] } },
  { say: "I think tides are beautiful", expect: {} },
  { say: "turns out the library closes at 9", expect: {} },
];

function outcomeOf(relation: string, action: string | undefined): Outcome {
  if (relation === "supports") return "supports";
  if (relation === "revises" || relation === "settles") return relation;
  if (relation === "casts_doubt_on") return "doubt";
  return action ? "action" : "contradicts";
}

async function runCase(test: Case) {
  const beliefs = Object.values(B);
  const { candidates } = await extractClaimCandidates(test.say);
  await linkClaimCandidates(test.say, candidates, beliefs);
  const got: Partial<Record<Key, Outcome>> = {};
  for (const link of candidates.flatMap((candidate) => candidate.links ?? [])) {
    const next = outcomeOf(link.relation, link.actionExcerpt);
    const rank = ["supports", "settles", "doubt", "contradicts", "action", "revises"];
    const key = link.targetClaimId as Key;
    if (!got[key] || rank.indexOf(next) > rank.indexOf(got[key])) got[key] = next;
  }
  // Harmful: Cortex would hold something against a belief that the user did not
  // say. Missed: it under-records, which a later message can repair.
  const harmful: string[] = [];
  const missed: string[] = [];
  const strength: Record<Outcome, number> = { supports: 0, settles: 1, doubt: 1, contradicts: 2, action: 3, revises: 3 };
  for (const key of Object.keys(B) as Key[]) {
    const wanted = test.expect[key];
    const allowed = wanted === undefined ? [] : Array.isArray(wanted) ? wanted : [wanted];
    const actual = got[key];
    if (actual === undefined ? allowed.length === 0 : allowed.includes(actual)) continue;
    const ceiling = Math.max(0, ...allowed.map((item) => strength[item]));
    const isHarmful = actual !== undefined && strength[actual] > ceiling;
    const flipped = actual === "supports" && allowed.some((item) => item !== "supports");
    const invented = actual === "supports" && allowed.length === 0;
    (isHarmful || flipped || invented ? harmful : missed).push(
      `${key}: wanted ${allowed.join("/") || "nothing"}, got ${actual ?? "nothing"}`,
    );
  }
  return { say: test.say, harmful, missed, claims: candidates.map((item) => item.statement) };
}

async function main() {
  const cases = process.argv.includes("--holdout") ? HOLDOUT : TUNE;
  const flag = process.argv.indexOf("--runs");
  const runs = flag === -1 ? 3 : Number(process.argv[flag + 1]);
  const queue = cases.flatMap((test) => Array.from({ length: runs }, () => test));
  const results: Awaited<ReturnType<typeof runCase>>[] = [];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let test = queue.shift(); test; test = queue.shift()) results.push(await runCase(test));
    }),
  );
  const seen = new Map<string, number>();
  for (const result of results) {
    for (const [kind, list] of [["HARMFUL", result.harmful], ["missed", result.missed]] as const) {
      for (const item of list) {
        const line = `${kind} "${result.say}" -> ${item} | claims: ${JSON.stringify(result.claims)}`;
        seen.set(line, (seen.get(line) ?? 0) + 1);
      }
    }
  }
  for (const [line, times] of [...seen].sort()) console.log(`${times}/${runs} ${line}`);
  const right = results.filter((item) => item.harmful.length + item.missed.length === 0).length;
  const harmful = results.filter((item) => item.harmful.length > 0).length;
  console.log(`${right}/${results.length} fully right, ${harmful} harmful, ${results.length - right - harmful} only missed`);
}

main().catch((error) => {
  console.error("Evaluation failed:", (error as Error).message);
  process.exit(1);
});
