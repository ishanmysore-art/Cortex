/** Ideas from what was typed: only one's own words, and gone when those are. */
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
beforeEach(async () => {
  alice = await db.createUser();
  bob = await db.createUser();
});

const one = async (sql: string, args: unknown[]) => (await db.sql.query<{ id: string }>(sql, args)).rows[0].id;
async function message(userId: string, role = "user") {
  const conversation = await one(`INSERT INTO public.conversations (user_id) VALUES ($1) RETURNING id`, [userId]);
  return { conversation, id: await one(`INSERT INTO public.messages (conversation_id, role, content) VALUES ($1,$2,'eigenvalues') RETURNING id`, [conversation, role]) };
}
const add = (as: string, owner: string, column: "message_id" | "memory_id", id: string) =>
  db.asUser(as, () =>
    db.sql.query(`INSERT INTO public.typed_ideas (user_id, ${column}, ideas, prompt_version) VALUES ($1,$2,'[{"key":"eigenvalue"}]','t')`, [owner, id]),
  );
const seenBy = (userId: string) =>
  db.asUser(userId, async () => (await db.sql.query<{ id: string }>(`SELECT id FROM public.typed_ideas`)).rows.length);

describe("typed ideas", () => {
  it("are kept once per message, and seen only by their owner", async () => {
    const { id } = await message(alice);
    await add(alice, alice, "message_id", id);
    await expect(add(alice, alice, "message_id", id)).rejects.toThrow(/duplicate key/);
    expect(await seenBy(alice)).toBe(1);
    expect(await seenBy(bob)).toBe(0);
  });

  it("cannot be added for an answer or for another person's words", async () => {
    const answer = await message(alice, "assistant");
    await expect(add(alice, alice, "message_id", answer.id)).rejects.toThrow(/row-level security/);
    const hers = await message(alice);
    await expect(add(bob, bob, "message_id", hers.id)).rejects.toThrow(/row-level security/);
    await expect(add(bob, alice, "message_id", hers.id)).rejects.toThrow(/row-level security/);
    const memory = await one(`INSERT INTO public.memories (user_id, content) VALUES ($1,'whales') RETURNING id`, [alice]);
    await expect(add(bob, bob, "memory_id", memory)).rejects.toThrow(/row-level security/);
    await add(alice, alice, "memory_id", memory);
  });

  it("go when the conversation does", async () => {
    const { id, conversation } = await message(alice);
    await add(alice, alice, "message_id", id);
    await db.asUser(alice, () => db.sql.query(`DELETE FROM public.conversations WHERE id = $1`, [conversation]));
    expect(await seenBy(alice)).toBe(0);
  });

  it("cannot be changed or removed directly, or read signed out", async () => {
    await expect(db.asUser(alice, () => db.sql.query(`UPDATE public.typed_ideas SET ideas = '[]'`))).rejects.toThrow(/permission denied/);
    await expect(db.asUser(alice, () => db.sql.query(`DELETE FROM public.typed_ideas`))).rejects.toThrow(/permission denied/);
    await db.sql.exec(`SET ROLE anon`);
    await expect(db.sql.query(`SELECT 1 FROM public.typed_ideas`)).rejects.toThrow(/permission denied/);
    await db.sql.exec(`RESET ROLE`);
  });
});
