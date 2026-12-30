import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/openai/client", () => ({ default: {} }));

import { buildEvidenceSection, NO_EVIDENCE_ANSWER, normalizeCitations, parseAskDraft, settleReply, type RetrievedEvidence } from "../lib/rag/retrieval";
import { collectSaid, isSaidTitle, saidTitle, saysSomething } from "../lib/said";

const source = (id: string, title: string, content: string): RetrievedEvidence => ({
  id, document_id: "", chunk_index: -1, content, similarity: 1, document_title: title, document_file_type: "", page_start: null, page_end: null,
});
const sources = [source("chunk", "Notes.md", "Sleep helps."), source("said:1", "You, December 3, 2026", "I want to build a connectome")];

describe("saysSomething", () => {
  it.each(["eigenvalues", "maybe eigenvalues are just stretch", "Tides are strange. What do my notes say?", "I love research."])("is true for: %s", (text) =>
    expect(saysSomething(text)).toBe(true));
  it.each(["What are eigenvalues?", "how does sleep affect memory", "Summarize my essay", "tell me what I think about whales", "…", ""])("is false for: %s", (text) =>
    expect(saysSomething(text)).toBe(false));
});

describe("collectSaid", () => {
  const message = (id: string, content: string, day: number) => ({ id, content, created_at: `2026-12-0${day}T12:00:00Z` });
  const claim = (id: string, status: string, from: string | null) => ({
    id, status, statement: `User statement ${id}`, last_stated_at: "2026-12-01T12:00:00Z", claim_evidence: [{ source_message_id: from }],
  });

  it("gathers messages, memories and claims whose message is gone, newest first", () => {
    const said = collectSaid({
      messages: [message("m1", "I want to build a connectome", 2), message("m2", "What is sleep?", 3)],
      claims: [claim("c1", "active", "m1"), claim("c2", "active", null)],
      memories: [{ id: "r1", content: "I prefer short answers", updated_at: "2026-12-05T12:00:00Z" }],
    });
    expect(said.map((item) => item.id)).toEqual(["r1", "m1", "c2"]);
  });

  it("leaves out what the user has ended, unless the message says something that still stands", () => {
    const messages = [message("m1", "I want to build a connectome", 2), message("m2", "I love research. I want a PhD.", 3)];
    const claims = [claim("c1", "retracted", "m1"), claim("c2", "retracted", "m2"), claim("c3", "active", "m2"), claim("c4", "retracted", null)];
    expect(collectSaid({ messages, claims, memories: [] }).map((item) => item.id)).toEqual(["m2"]);
  });

  it("says a repeated thing once, with its latest date", () => {
    const said = collectSaid({ messages: [message("m1", "Eigenvalues", 1), message("m2", "eigenvalues.", 4)], claims: [], memories: [] });
    expect(said.map((item) => item.id)).toEqual(["m2"]);
  });
});

it("does not hand a repeated message back as a source", () => {
  const messages = [{ id: "m1", content: "Eigenvalues.", created_at: "2026-12-01T12:00:00Z" }];
  expect(collectSaid({ messages, claims: [], memories: [] }, "eigenvalues")).toEqual([]);
});

describe("settleReply", () => {
  it("never tells a thought that nothing was found", () => {
    for (const candidate of ["", NO_EVIDENCE_ANSWER, "A connection without a source.", "Made up [9]."]) {
      expect(settleReply("thought", [candidate], sources, "eigenvalues")).toEqual({ answer: "Noted.", grounded: false });
    }
  });
  it("adds a connection that holds up", () => {
    expect(settleReply("thought", ["Noted. You said you want to build a connectome [2]."], sources, "x").answer).toBe(
      "Noted. You said you want to build a connectome [2].",
    );
  });
  it("still tells a question plainly, and falls back to a valid draft", () => {
    expect(settleReply("question", ["", ""], sources, "x").answer).toBe(NO_EVIDENCE_ANSWER);
    expect(settleReply("question", ["Bad [9].", "Sleep helps [1]."], sources, "x").answer).toBe("Sleep helps [1].");
  });
  it("prefers a checked or drafted answer that kept its sources", () => {
    expect(settleReply("question", ["Sleep helps.", "Sleep helps [1]."], sources, "x").answer).toBe("Sleep helps [1].");
    expect(settleReply("question", [NO_EVIDENCE_ANSWER, "Sleep cures all [1]."], sources, "x").answer).toBe(NO_EVIDENCE_ANSWER);
  });
  it("accepts the date something was said", () => {
    expect(settleReply("question", ["You said on December 3, 2026 that you want to build a connectome [2]."], sources, "x").grounded).toBe(true);
  });
});

it("shows the model whose words a source holds", () => {
  const section = buildEvidenceSection(sources);
  expect(section).toContain("Document: Notes.md");
  expect(section).toContain("SOURCE 2\nSaid by the user: December 3, 2026");
  expect(isSaidTitle(saidTitle("2026-12-03T12:00:00Z"))).toBe(true);
  expect(isSaidTitle("You, me and tides.pdf")).toBe(false);
});

it("reads a broken draft as a question without an answer", () => {
  expect(parseAskDraft("oops")).toEqual({ kind: "question", answer: "" });
  expect(parseAskDraft('{"kind":"thought","answer":" x "}')).toEqual({ kind: "thought", answer: "x" });
});

it("reads other ways of writing a citation", () => {
  expect(normalizeCitations("A (SOURCE 2). B [Source 1, 3]. C (sources 1 and 2). D [4] (2 sources).")).toBe("A [2]. B [1][3]. C [1][2]. D [4] (2 sources).");
});
