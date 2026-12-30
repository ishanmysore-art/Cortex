/** Deleting conversations: only one's own, and only what was said in them. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "./harness";

let db: TestDb;
let alice: string;
let bob: string;

beforeAll(async () => {
  db = await createTestDb();
}, 120_000);

afterAll(async () => {
  await db?.close();
});

const count = async (table: string) =>
  (await db.sql.query<{ n: number }>(`SELECT count(*)::int AS n FROM public.${table}`)).rows[0].n;

async function converse(userId: string, content: string) {
  const conversation = await db.sql.query<{ id: string }>(
    `INSERT INTO public.conversations (user_id, title) VALUES ($1,'chat') RETURNING id`,
    [userId],
  );
  const message = await db.sql.query<{ id: string }>(
    `INSERT INTO public.messages (conversation_id, role, content) VALUES ($1,'user',$2) RETURNING id`,
    [conversation.rows[0].id, content],
  );
  return { conversationId: conversation.rows[0].id, messageId: message.rows[0].id };
}

describe("deleting conversations", () => {
  beforeEach(async () => {
    await db.sql.exec(`DELETE FROM public.conversations; DELETE FROM public.user_claims;`);
    alice = await db.createUser();
    bob = await db.createUser();
  });

  it("removes the messages but keeps what the user said about themselves", async () => {
    const said = "I want to build a boat";
    const { conversationId, messageId } = await converse(alice, said);
    const claim = {
      claimType: "goal",
      statement: "User wants to build a boat.",
      canonicalKey: "user wants to build a boat",
      excerpt: said,
      charStart: 0,
      charEnd: said.length,
    };
    await db.asUser(alice, async () => {
      await db.sql.query(`SELECT public.record_user_claims($1,$2::jsonb)`, [messageId, JSON.stringify([claim])]);
      await db.sql.query(`DELETE FROM public.conversations WHERE id = $1`, [conversationId]);
    });
    expect(await count("messages")).toBe(0);
    expect(await count("user_claims")).toBe(1);
    const evidence = await db.sql.query<{ excerpt: string }>(
      `SELECT o.payload->>'excerpt' AS excerpt FROM public.claim_evidence e JOIN public.observations o ON o.id = e.observation_id`,
    );
    expect(evidence.rows.map((row) => row.excerpt)).toEqual([said]);
  });

  it("never reaches another person's conversations", async () => {
    await converse(alice, "mine");
    await converse(bob, "theirs");
    await db.asUser(alice, () => db.sql.query(`DELETE FROM public.conversations`));
    const left = await db.sql.query<{ user_id: string }>(`SELECT user_id FROM public.conversations`);
    expect(left.rows.map((row) => row.user_id)).toEqual([bob]);
  });
});
