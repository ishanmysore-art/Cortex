import { expect, it } from "vitest";
import { listNotices } from "../lib/notices";
import type { NoticeKind } from "../lib/notices/types";

/** Filters, orders by insertion and limits, as the database does. */
function client(rows: Array<{ id: string; kind: NoticeKind; response: string }>) {
  let kept = rows;
  const query = {
    select: () => query,
    order: () => query,
    in: (column: "kind" | "response", values: string[]) => {
      kept = kept.filter((row) => values.includes(row[column]));
      return query;
    },
    limit: async (count: number) => ({ data: kept.slice(0, count), error: null }),
  };
  return { from: () => query } as never;
}

it("finds a question however many patterns there are", async () => {
  const patterns = Array.from({ length: 106 }, (_, n) => ({ id: `p${n}`, kind: "concept_connection" as const, response: "pending" }));
  const supabase = client([...patterns, { id: "question", kind: "belief_check", response: "pending" }]);
  const { notices } = await listNotices(supabase, { kinds: ["belief_check"] });
  expect(notices.map((notice) => notice.id)).toEqual(["question"]);
});
