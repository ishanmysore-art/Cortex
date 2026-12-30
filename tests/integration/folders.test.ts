/** Folders: who can see and change them, and what deleting a document undoes. */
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
  await db.sql.exec(`DELETE FROM public.documents; DELETE FROM public.folders;`);
  alice = await db.createUser();
  bob = await db.createUser();
});

const createFolder = async (userId: string) =>
  (await db.sql.query<{ id: string }>(`INSERT INTO public.folders (user_id, name) VALUES ($1,'Thesis') RETURNING id`, [userId])).rows[0].id;
const addDocument = async (userId: string, folderId: string | null) =>
  (
    await db.sql.query<{ id: string }>(
      `INSERT INTO public.documents (user_id, title, file_type, file_path, folder_id) VALUES ($1,'a.md','markdown','p',$2) RETURNING id`,
      [userId, folderId],
    )
  ).rows[0].id;
const folder = async (id: string) =>
  (await db.sql.query<{ status: string; synthesis: unknown }>(`SELECT status, synthesis FROM public.folders WHERE id = $1`, [id])).rows[0];

describe("folders", () => {
  it("belong to one person", async () => {
    const id = await db.asUser(alice, () => createFolder(alice));
    await db.asUser(bob, async () => {
      expect((await db.sql.query(`SELECT * FROM public.folders`)).rows).toEqual([]);
      await db.sql.query(`DELETE FROM public.folders WHERE id = $1`, [id]);
      await expect(createFolder(alice)).rejects.toThrow();
    });
    expect(await folder(id)).toBeDefined();
  });

  it("cannot be filled by someone else", async () => {
    const id = await createFolder(alice);
    await expect(db.asUser(bob, () => addDocument(bob, id))).rejects.toThrow(/foreign key/);
  });

  it("have a status and synthesis only the worker can write", async () => {
    const id = await createFolder(alice);
    await db.asUser(alice, async () => {
      await expect(db.sql.query(`UPDATE public.folders SET synthesis = '{}' WHERE id = $1`, [id])).rejects.toThrow(/permission/);
      await expect(db.sql.query(`INSERT INTO public.folders (user_id, name, status) VALUES ($1,'x','ready')`, [alice])).rejects.toThrow(/permission/);
    });
  });

  it("lose their synthesis when a document goes, and are done again", async () => {
    const id = await createFolder(alice);
    const documentId = await addDocument(alice, id);
    await db.sql.query(`UPDATE public.folders SET status='ready', synthesis='{"overview":[]}' WHERE id=$1`, [id]);
    await db.sql.query(`INSERT INTO public.document_digests (document_id, user_id, digest, model) VALUES ($1,$2,'{}','m')`, [documentId, alice]);
    await db.asUser(alice, () => db.sql.query(`DELETE FROM public.documents WHERE id = $1`, [documentId]));
    expect(await folder(id)).toEqual({ status: "waiting", synthesis: null });
    expect((await db.sql.query(`SELECT * FROM public.document_digests`)).rows).toEqual([]);
  });

  it("leave their documents in place when only the folder is deleted", async () => {
    const id = await createFolder(alice);
    await addDocument(alice, id);
    await db.asUser(alice, () => db.sql.query(`DELETE FROM public.folders WHERE id = $1`, [id]));
    const { rows } = await db.sql.query<{ user_id: string; folder_id: string | null }>(`SELECT user_id, folder_id FROM public.documents`);
    expect(rows).toEqual([{ user_id: alice, folder_id: null }]);
  });

  it("show ideas only to their owner", async () => {
    const id = await createFolder(alice);
    const documentId = await addDocument(alice, id);
    const [chunk, concept] = [crypto.randomUUID(), crypto.randomUUID()];
    await db.sql.query(`INSERT INTO public.document_chunks (id, document_id, chunk_index, content) VALUES ($1,$2,0,'memory')`, [chunk, documentId]);
    await db.sql.query(`INSERT INTO public.concepts (id, user_id, label, canonical_key) VALUES ($1,$2,'memory','memory')`, [concept, alice]);
    await db.sql.query(
      `INSERT INTO public.concept_mentions (user_id, concept_id, document_id, chunk_id, surface_form, char_start, char_end, encountered_at) VALUES ($1,$2,$3,$4,'memory',0,6,NOW())`,
      [alice, concept, documentId, chunk],
    );
    const ideas = async () => (await db.sql.query<{ r: unknown }>(`SELECT public.folder_ideas($1) r`, [id])).rows[0].r;
    expect(await db.asUser(alice, ideas)).toEqual([{ documentId, conceptId: concept, label: "memory", mentions: 1 }]);
    expect(await db.asUser(bob, ideas)).toEqual([]);
  });
});

it("allows sixty uploads a minute, then refuses", async () => {
  await db.asUser(alice, async () => {
    const consume = async () => (await db.sql.query<{ ok: boolean }>(`SELECT public.consume_rate_limit('upload') ok`)).rows[0].ok;
    for (let n = 0; n < 60; n += 1) expect(await consume()).toBe(true);
    expect(await consume()).toBe(false);
  });
});
