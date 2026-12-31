/**
 * Claim links end to end against the real migrations: fixture extraction ->
 * record_user_claims -> rows -> derived state. No model calls.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./harness";
import { normalizeClaimStatement } from "../../lib/claims/canonical";
import {
  deriveBeliefStates,
  type ConfirmationRow,
  type EvidenceRow,
  type LinkRow,
} from "../../lib/claims/belief-state";
import { groundLinkProposals } from "../../lib/claims/linker";
import type { ClaimType } from "../../lib/claims/types";

let db: TestDb;
let alice: string;
let bob: string;
const NOW = "2026-06-01T12:00:00.000Z";

beforeAll(async () => {
  db = await createTestDb();
}, 120_000);
afterAll(async () => {
  await db?.close();
});
beforeEach(async () => {
  await db.sql.exec(`DELETE FROM auth.users;`);
  alice = await db.createUser();
  bob = await db.createUser();
});

type SayLink = { target: string; relation: string; action?: string };

async function say(
  userId: string,
  text: string,
  statement: string,
  statedAt: string,
  {
    claimType = "interest",
    links = [],
    trueTimeText,
    conversationId,
  }: { claimType?: string; links?: SayLink[]; trueTimeText?: string; conversationId?: string } = {},
) {
  const conversation =
    conversationId ??
    (
      await db.sql.query<{ id: string }>(
        `INSERT INTO public.conversations (user_id, title) VALUES ($1,'c') RETURNING id`,
        [userId],
      )
    ).rows[0].id;
  const messageId = (
    await db.sql.query<{ id: string }>(
      `INSERT INTO public.messages (conversation_id, role, content, created_at)
       VALUES ($1,'user',$2,$3) RETURNING id`,
      [conversation, text, statedAt],
    )
  ).rows[0].id;
  const canonicalKey = normalizeClaimStatement(statement)!.canonicalKey;
  const span = { excerpt: text, charStart: 0, charEnd: text.length };
  await db.asUser(userId, () =>
    db.sql.query(`SELECT public.record_user_claims($1,$2::jsonb)`, [
      messageId,
      JSON.stringify([
        {
          claimType, statement, canonicalKey, ...span, trueTimeText,
          links: links.map(({ target, relation, action }) => ({
            targetClaimId: target, relation, ...span, actionExcerpt: action,
          })),
        },
      ]),
    ]),
  );
  const { rows } = await db.sql.query<{ id: string }>(
    `SELECT id FROM public.user_claims WHERE user_id=$1 AND claim_type=$2 AND canonical_key=$3`,
    [userId, claimType, canonicalKey],
  );
  return { claimId: rows[0].id, conversationId: conversation, messageId };
}

/** Reads the same shapes `listBeliefStates` reads through PostgREST. */
async function states(userId: string, asOf = NOW) {
  const q = async <T>(text: string) => (await db.sql.query<T>(text, [userId])).rows;
  const iso = <T extends { occurred_at: unknown }>(rows: T[]) =>
    rows.map((r) => ({ ...r, occurred_at: new Date(r.occurred_at as string).toISOString() }));
  const claims = await q<{ id: string; claimType: ClaimType; status: string; statement: string }>(
    `SELECT id, claim_type AS "claimType", status, statement FROM public.user_claims WHERE user_id=$1`,
  );
  const evidence = await q<EvidenceRow>(
    `SELECT e.claim_id, e.observation_id, e.occurred_at, e.true_time_text,
            jsonb_build_object('context', o.context) AS observations
     FROM public.claim_evidence e JOIN public.observations o ON o.id=e.observation_id WHERE e.user_id=$1`,
  );
  const links = await q<LinkRow>(
    `SELECT l.from_claim_id, l.to_claim_id, l.relation, l.observation_id, l.occurred_at, l.excerpt, l.action_excerpt,
            jsonb_build_object('context', o.context) AS observations
     FROM public.claim_links l JOIN public.observations o ON o.id=l.observation_id WHERE l.user_id=$1`,
  );
  const confirmations = await q<ConfirmationRow>(
    `SELECT source_id, event_type, occurred_at FROM public.observations
     WHERE user_id=$1 AND source_type='claim'`,
  );
  return deriveBeliefStates(
    { claims, evidence: iso(evidence), links: iso(links), confirmations: iso(confirmations) },
    asOf,
  );
}

const count = async (table: string) =>
  Number((await db.sql.query<{ n: string }>(`SELECT count(*)::text n FROM public.${table}`)).rows[0].n);

/** Three separate statements over 20 days: a barely sustained interest. */
async function seedResearch(userId = alice) {
  const { claimId } = await say(userId, "I love research", "User loves research.", "2026-04-01T10:00:00Z");
  await say(userId, "I want research work", "User wants research work.", "2026-04-11T10:00:00Z", {
    links: [{ target: claimId, relation: "supports" }],
  });
  await say(userId, "I'm interested in research", "User is interested in research.", "2026-04-21T10:00:00Z", {
    links: [{ target: claimId, relation: "supports" }],
  });
  return claimId;
}
const negate = (target: string, date: string, extra: Partial<SayLink> = {}, conversationId?: string) =>
  say(alice, "I'm done with research", "User is done with research.", `${date}T10:00:00Z`, {
    links: [{ target, relation: "contradicts", ...extra }],
    conversationId,
  });

describe("recording links", () => {
  it("stores the quote, both clocks and the source, without touching the old claim", async () => {
    const target = await seedResearch();
    const before = (await db.sql.query(`SELECT * FROM public.user_claims WHERE id=$1`, [target])).rows;
    await negate(target, "2026-05-20");
    const { rows } = await db.sql.query<Record<string, unknown>>(
      `SELECT * FROM public.claim_links WHERE relation='contradicts'`,
    );
    expect(rows[0]).toMatchObject({ to_claim_id: target, excerpt: "I'm done with research" });
    expect(new Date(rows[0].occurred_at as string).toISOString()).toBe("2026-05-20T10:00:00.000Z");
    expect(new Date(rows[0].created_at as string).getTime()).toBeGreaterThan(0);
    expect((await db.sql.query(`SELECT * FROM public.user_claims WHERE id=$1`, [target])).rows).toEqual(before);
    expect((await states(alice)).get(target)?.state).toBe("contested");
  });

  it("is idempotent when a message is reprocessed", async () => {
    const target = await seedResearch();
    const { messageId } = await negate(target, "2026-05-20");
    const text = "I'm done with research";
    const span = { excerpt: text, charStart: 0, charEnd: text.length };
    await db.asUser(alice, () =>
      db.sql.query(`SELECT public.record_user_claims($1,$2::jsonb)`, [
        messageId,
        JSON.stringify([
          { claimType: "interest", statement: "User is done with research.", canonicalKey: "user is done with research", ...span,
            links: [{ targetClaimId: target, relation: "contradicts", ...span }] },
        ]),
      ]),
    );
    expect(await count("claim_links")).toBe(3);
  });

  it("refuses a quote or action that is not in the message", async () => {
    const target = await seedResearch();
    await expect(negate(target, "2026-05-20", { action: "I quit" })).rejects.toThrow(/action/i);
  });

  it("keeps the true period separate and unknown unless stated", async () => {
    await say(alice, "I work at Google", "User works at Google.", "2026-03-10T10:00:00Z", { claimType: "self_description" });
    const { rows } = await db.sql.query(
      `SELECT true_from, true_to, true_time_text FROM public.claim_evidence`,
    );
    expect(rows).toEqual([{ true_from: null, true_to: null, true_time_text: null }]);
  });

  it("blocks rewording a claim even for the service role", async () => {
    const target = await seedResearch();
    await expect(
      db.asServiceRole(() =>
        db.sql.query(`UPDATE public.user_claims SET statement='User hates it.' WHERE id=$1`, [target]),
      ),
    ).rejects.toThrow(/immutable/);
  });
});

describe("state from stored rows", () => {
  it("closes on a negation with a completed action and deletes nothing", async () => {
    const target = await seedResearch();
    const text = "I'm done with research. I've been thinking about it since summer, and I told my PI today that I'm leaving the lab.";
    const before = await count("user_claims");
    await say(alice, text, "User is done with research.", "2026-05-20T10:00:00Z", {
      trueTimeText: "since summer",
      links: [{ target, relation: "contradicts", action: "I told my PI today that I'm leaving the lab" }],
    });
    expect((await states(alice)).get(target)).toMatchObject({
      state: "closed", closeReason: "negation_with_action",
    });
    expect(await count("user_claims")).toBe(before + 1);
    expect((await db.sql.query(`SELECT status FROM public.user_claims WHERE id=$1`, [target])).rows).toEqual([{ status: "active" }]);
  });

  it("one conversation cannot close; separate ones over 14 days can; new support reopens", async () => {
    const target = await seedResearch();
    const { conversationId } = await negate(target, "2026-05-01");
    await negate(target, "2026-05-08", {}, conversationId);
    await negate(target, "2026-05-15", {}, conversationId);
    expect((await states(alice)).get(target)?.state).toBe("contested");

    await negate(target, "2026-05-16");
    await negate(target, "2026-05-18");
    expect((await states(alice)).get(target)).toMatchObject({ state: "closed", closeReason: "repeated_negation" });

    await say(alice, "I'm interested in research", "User is interested in research.", "2026-05-25T10:00:00Z", {
      links: [{ target, relation: "supports" }],
    });
    const first = await states(alice);
    expect(first.get(target)).toMatchObject({ state: "active", reopenCount: 1 });
    expect(await states(alice)).toEqual(first);
  });

  it("'I'm not applying to Stanford' bears on Stanford only, and closes only Stanford", async () => {
    const phd = await say(alice, "I want to do a PhD", "User wants to do a PhD.", "2026-05-01T10:00:00Z", { claimType: "goal" });
    const stanford = await say(alice, "I want to apply to Stanford", "User wants to apply to Stanford.", "2026-05-02T10:00:00Z", { claimType: "goal" });
    const beliefs = [
      { id: phd.claimId, claimType: "goal" as const, statement: "User wants to do a PhD." },
      { id: stanford.claimId, claimType: "goal" as const, statement: "User wants to apply to Stanford." },
    ];
    const sayGrounded = async (message: string, date: string, completedActionExcerpt: string | null) => {
      // The fixture model wrongly claims the message covers both goals.
      const { links } = groundLinkProposals(
        [0, 1].map((targetIndex) => ({
          claimIndex: 0, targetIndex, relation: "contradicts", excerpt: "I'm not applying to Stanford",
          coversWholeTarget: true, completedActionExcerpt,
        })),
        { message, claims: [{ statement: "", excerpt: message, charStart: 0, charEnd: message.length }], beliefs },
      );
      await say(alice, message, "User is not applying to Stanford.", date, {
        claimType: "goal",
        links: links.map(({ link }) => ({ target: link.targetClaimId, relation: link.relation, action: link.actionExcerpt })),
      });
    };

    await sayGrounded("I'm not applying to Stanford", "2026-05-20T10:00:00Z", null);
    const result = await states(alice);
    expect(result.get(stanford.claimId)).toMatchObject({ state: "closed", closeReason: "specific_goal_negated" });
    expect(result.get(phd.claimId)?.state).toBe("active");
  });

  it("stops counting a negation an older inference had filed as support", async () => {
    const target = await seedResearch();
    const { claimId } = await negate(target, "2026-05-20");
    const inferred = (
      await db.sql.query<{ id: string }>(
        `WITH c AS (
           INSERT INTO public.user_claims (user_id, claim_type, asserted_by, statement, canonical_key,
             inference_rule, inference_min_evidence, valid_from, first_stated_at, last_stated_at)
           VALUES ($1,'sustained_interest','cortex','User keeps mentioning research.','sustained interest in research',
             'sustained_interest_v1',3,'2026-04-01','2026-04-01','2026-05-20') RETURNING id
         ), e AS (
           INSERT INTO public.claim_evidence (user_id, claim_id, observation_id, relation, occurred_at)
           SELECT $1, c.id, ce.observation_id, 'supports', ce.occurred_at FROM c, public.claim_evidence ce WHERE ce.claim_id=$2
         ) SELECT id FROM c`,
        [alice, claimId],
      )
    ).rows[0].id;
    expect((await states(alice)).get(inferred)?.strength).toBe(0);
  });

  it("stops counting a doubt the user says was not them", async () => {
    const target = await seedResearch();
    const { claimId } = await negate(target, "2026-05-20");
    await db.asUser(alice, () => db.sql.query(`SELECT public.close_user_claim($1,'retracted')`, [claimId]));
    expect((await states(alice)).get(target)?.state).toBe("active");
  });

  it("recovers when the doubting message is erased", async () => {
    const target = await seedResearch();
    const { claimId } = await negate(target, "2026-05-20");
    await db.asUser(alice, () => db.sql.query(`DELETE FROM public.user_claims WHERE id=$1`, [claimId]));
    expect((await states(alice)).get(target)?.state).toBe("active");
  });
});

describe("sustained-interest inference", () => {
  const infer = () => db.sql.query(`SELECT public.infer_sustained_interest($1)`, [alice]);
  const inferred = async () =>
    (await db.sql.query(`SELECT 1 FROM public.user_claims WHERE asserted_by='cortex'`)).rows.length;

  it("does not count a negation as support, linked or not", async () => {
    await db.sql.query(`INSERT INTO public.concepts (user_id,label,canonical_key) VALUES ($1,'research','research')`, [alice]);
    const { claimId } = await say(alice, "I love research", "User loves research.", "2026-04-01T10:00:00Z");
    await say(alice, "I want research work", "User wants research work.", "2026-04-11T10:00:00Z");
    await say(alice, "I'm done with research", "User is done with research.", "2026-04-21T10:00:00Z");
    await infer();
    expect(await inferred()).toBe(0);
    await say(alice, "research drains me", "User finds research draining.", "2026-04-25T10:00:00Z", {
      links: [{ target: claimId, relation: "casts_doubt_on" }],
    });
    await infer();
    expect(await inferred()).toBe(0);
    await say(alice, "I like research", "User likes research.", "2026-04-28T10:00:00Z");
    await infer();
    expect(await inferred()).toBe(1);
  });
});

describe("the one neutral question", () => {
  const raise = (claimId: string, episode = 0, user = alice) =>
    db.asUser(user, async () =>
      (await db.sql.query<{ r: { raised: number } }>(`SELECT public.raise_belief_check($1,$2) r`, [claimId, episode])).rows[0].r.raised,
    );

  it("is asked once, quotes the user, and is not repeated after a dismissal", async () => {
    const target = await seedResearch();
    await negate(target, "2026-05-20");
    expect(await raise(target)).toBe(1);
    expect(await raise(target)).toBe(0);
    const { rows } = await db.sql.query<{ id: string; confidence_method: string; payload: Record<string, string> }>(`SELECT * FROM public.notices`);
    expect(rows).toHaveLength(1);
    expect(rows[0].confidence_method).toBe(`You said "I'm done with research".`);
    expect(rows[0].payload).toMatchObject({ claimId: target, statement: "User loves research." });
    await db.asUser(alice, () => db.sql.query(`SELECT public.respond_to_notice($1,'dismissed')`, [rows[0].id]));
    await negate(target, "2026-05-21");
    expect(await raise(target)).toBe(0);
    expect(await raise(target, 1)).toBe(1);
  });

  it("has nothing to ask about an undoubted belief", async () => {
    expect(await raise(await seedResearch())).toBe(0);
  });
});

describe("recording on a user's behalf", () => {
  it("is for the service role only, and still checks who wrote the message", async () => {
    const { messageId } = await say(alice, "I love maths", "User loves maths.", "2026-05-01T10:00:00Z");
    const call = (user: string) =>
      db.sql.query(`SELECT public.record_claims_for_user($1,$2,'[]'::jsonb)`, [user, messageId]);
    await expect(db.asUser(alice, () => call(alice))).rejects.toThrow(/permission denied/);
    await expect(db.asServiceRole(() => call(bob))).rejects.toThrow(/not a user message/);
    await expect(db.asServiceRole(() => call(alice))).resolves.toBeDefined();
  });
});

describe("isolation", () => {
  it("cannot link to, confirm, question, read or forge across users", async () => {
    const target = await seedResearch(alice);
    await say(bob, "I'm done with research", "User is done with research.", "2026-05-20T10:00:00Z", {
      links: [{ target, relation: "contradicts" }],
    });
    expect((await states(alice)).get(target)?.state).toBe("active");
    await db.asUser(bob, async () => {
      expect((await db.sql.query<{ r: { updated: number } }>(`SELECT public.confirm_claim_state($1,'ended') r`, [target])).rows[0].r.updated).toBe(0);
      expect((await db.sql.query<{ r: { raised: number } }>(`SELECT public.raise_belief_check($1,0) r`, [target])).rows[0].r.raised).toBe(0);
      expect((await db.sql.query(`SELECT * FROM public.claim_links`)).rows).toHaveLength(0);
    });
    await db.asUser(alice, async () => {
      await expect(db.sql.query(`DELETE FROM public.claim_links`)).rejects.toThrow(/permission denied/);
      await expect(db.sql.query(`UPDATE public.claim_links SET relation='supports'`)).rejects.toThrow(/permission denied/);
    });
  });
});

describe("rollback", () => {
  it("restores the previous schema and keeps every claim", async () => {
    const own = await createTestDb();
    try {
      const user = await own.createUser();
      const main = db;
      db = own;
      try {
        const target = await seedResearch(user);
        const claims = await count("user_claims");
        const evidence = await count("claim_evidence");
        const file = path.resolve(__dirname, "../../supabase/rollbacks/20261229120000_belief_links.sql");
        await own.sql.exec(await readFile(file, "utf8"));
        expect(await count("user_claims")).toBe(claims);
        expect(await count("claim_evidence")).toBe(evidence);
        const { rows } = await own.sql.query(
          `SELECT to_regclass('public.claim_links') AS links, to_regprocedure('public.confirm_claim_state(uuid,text)') AS fn`,
        );
        expect(rows).toEqual([{ links: null, fn: null }]);
        // The restored recorder still works, and ignores links it does not know.
        await say(user, "I like maths", "User likes maths.", "2026-05-01T10:00:00Z", {
          links: [{ target, relation: "supports" }],
        });
        expect(await count("user_claims")).toBe(claims + 1);
      } finally {
        db = main;
      }
    } finally {
      await own.close();
    }
  }, 120_000);
});

describe("a view that takes another's place", () => {
  it("is stored as a link, closes the old view, and changes neither statement", async () => {
    const old = await say(alice, "I think tests are a waste", "User thinks tests are a waste.", "2026-04-01T10:00:00Z", { claimType: "belief" });
    const maybe = await say(alice, "maybe naps help", "User suspects naps help.", "2026-04-02T10:00:00Z", { claimType: "hypothesis" });
    const next = await say(alice, "I was wrong, I think tests help", "User thinks tests help.", "2026-05-01T10:00:00Z", {
      claimType: "belief", links: [{ target: old.claimId, relation: "revises" }],
    });
    const sure = await say(alice, "naps do help, like I said", "User thinks naps do help.", "2026-05-02T10:00:00Z", {
      claimType: "belief", links: [{ target: maybe.claimId, relation: "settles" }],
    });
    const result = await states(alice);
    expect(result.get(old.claimId)).toMatchObject({ state: "closed", closeReason: "revised" });
    expect(result.get(maybe.claimId)).toMatchObject({ state: "closed", closeReason: "settled" });
    expect([next, sure].map(({ claimId }) => result.get(claimId)?.state)).toEqual(["active", "active"]);
    const { rows } = await db.sql.query<{ statement: string; status: string }>(
      `SELECT statement, status FROM public.user_claims WHERE id=$1`, [old.claimId],
    );
    expect(rows).toEqual([{ statement: "User thinks tests are a waste.", status: "active" }]);
  });

  it("still refuses a relation nobody defined", async () => {
    const { claimId } = await say(alice, "I love research", "User loves research.", "2026-04-01T10:00:00Z");
    await expect(
      say(alice, "I like tea", "User likes tea.", "2026-04-02T10:00:00Z", { links: [{ target: claimId, relation: "replaces" }] }),
    ).rejects.toThrow(/claim_links_relation_check/);
  });

  // Last: it takes the new relations away for everything after it.
  it("can be rolled back without losing a statement", async () => {
    const old = await say(alice, "I think tests are a waste", "User thinks tests are a waste.", "2026-04-01T10:00:00Z", { claimType: "belief" });
    await say(alice, "I was wrong, I think tests help", "User thinks tests help.", "2026-05-01T10:00:00Z", {
      claimType: "belief", links: [{ target: old.claimId, relation: "revises" }],
    });
    await db.sql.exec(await readFile(path.resolve(__dirname, "../../supabase/rollbacks/20270101100000_belief_changes.sql"), "utf8"));
    await db.sql.exec(`SET search_path = public, extensions;`);
    expect([await count("user_claims"), await count("claim_links")]).toEqual([2, 0]);
  });
});
