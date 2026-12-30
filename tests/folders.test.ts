import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/openai/client", () => ({ default: {} }));

import { findQuote, groundDigest, samplePassages } from "../lib/folders/digest";
import { documentLabel, folderGraph } from "../lib/folders/graph";
import { MAX_FOLDER_FILES, selectFolderFiles } from "../lib/folders/select";
import { buildSynthesisInput, groundSynthesis, numberPoints, synthesisSchema, trimPoints } from "../lib/folders/synthesis";
import { applyVerdicts } from "../lib/folders/verify";
import { validateUpload } from "../lib/validation";
import { fitGraph } from "../lib/viz/graph-layout";
import type { DigestedDocument } from "../lib/folders/types";

describe("selectFolderFiles", () => {
  const entry = (path: string, size = 10) => ({ path, file: { size } });

  it("keeps readable files, with paths inside the folder, in natural order", () => {
    const picked = selectFolderFiles([entry("Thesis/week 10/notes.md"), entry("Thesis/week 2/notes.md"), entry("Thesis/Paper.PDF")]);
    expect(picked.name).toBe("Thesis");
    expect(picked.files.map((file) => file.path)).toEqual(["Paper.PDF", "week 2/notes.md", "week 10/notes.md"]);
    expect(picked.bytes).toBe(30);
  });

  it("counts what it leaves out, and ignores hidden files silently", () => {
    const picked = selectFolderFiles([
      entry("T/a.docx"), entry("T/b.txt", 0), entry("T/c.pdf", 11 * 1024 * 1024),
      entry("T/.DS_Store"), entry("T/.git/x.md"), entry("T/node_modules/y/README.md"), entry("T/d.txt"),
    ]);
    expect(picked.files.map((file) => file.path)).toEqual(["d.txt"]);
    expect(picked.skipped).toEqual({ unsupported: 1, tooLarge: 1, empty: 1 });
  });

  it("handles an empty folder", () => {
    expect(selectFolderFiles([]).files).toEqual([]);
  });
});

it("accepts a file whose type the browser did not know, going by its extension", () => {
  const file = (name: string) => new File(["x"], name, { type: "application/octet-stream" });
  expect(validateUpload(file("a.md"))).toEqual({ fileType: "markdown", mimeType: null, title: "a.md" });
  expect(validateUpload(file("a.exe"))).toHaveProperty("error");
});

describe("digests", () => {
  const passages = [{ content: "Sleep consolidates\nmemory by replaying the day’s activity.", page: 3 }];

  it("finds a quote across line breaks and curly quotes, returning the real words", () => {
    expect(findQuote(passages[0].content, "sleep consolidates memory by replaying the day's activity")).toBe(
      "Sleep consolidates memory by replaying the day’s activity",
    );
    expect(findQuote(passages[0].content, "Sleep improves memory (a lot)")).toBeNull();
  });

  it("drops points whose quote is invented or in another passage", () => {
    const point = (quote: string, passage: number) => ({ text: "A point.", quote, passage });
    const digest = groundDigest(
      { summary: "About sleep.", points: [point("Sleep consolidates memory", 1), point("Sleep cures everything", 1), point("Sleep consolidates memory", 2), null] },
      passages,
      false,
    );
    expect(digest?.points).toEqual([{ text: "A point.", quote: "Sleep consolidates memory", page: 3 }]);
    expect(groundDigest({ summary: " " }, passages, false)).toBeNull();
    expect(groundDigest(null, passages, false)).toBeNull();
  });

  it("samples a long document from beginning to end, and says so", () => {
    const long = Array.from({ length: 100 }, (_, n) => ({ content: "x".repeat(100), page: n }));
    const { kept, partial } = samplePassages(long, 1_000);
    expect(partial).toBe(true);
    expect(kept).toHaveLength(10);
    expect([kept[0].page, kept.at(-1)!.page]).toEqual([0, 99]);
    expect(samplePassages(long).partial).toBe(false);
  });
});

const document = (id: string, count = 2): DigestedDocument => ({
  id,
  title: `${id}.md`,
  digest: { summary: `About ${id}.`, partial: false, points: Array.from({ length: count }, (_, n) => ({ text: `${id} says ${n}`, quote: "q", page: null })) },
});

describe("groundSynthesis", () => {
  // P1, P2 are from a; P3, P4 from b; P5, P6 from c.
  const documents = [document("a"), document("b"), document("c")];
  const link = (from: string, to: string, points: string[], kind = "agrees") => ({ from, to, kind, text: "They agree.", points });

  it("numbers points the way the input shows them", () => {
    expect(buildSynthesisInput(documents)).toContain("[D2] b.md\nAbout b.\nP3: b says 0");
  });

  it("only lets the model name points and documents that exist", () => {
    expect(synthesisSchema(documents).$defs.point.enum).toEqual(["P1", "P2", "P3", "P4", "P5", "P6"]);
    expect(synthesisSchema(documents).$defs.document.enum).toEqual(["D1", "D2", "D3"]);
  });

  it("fits a full folder into what the provider accepts", () => {
    for (const count of [100, 188, MAX_FOLDER_FILES]) {
      const folder = trimPoints(Array.from({ length: count }, (_, n) => document(`d${n}`, 8)));
      expect(folder.every(({ digest }) => digest.points.length > 0)).toBe(true);
      expect(numberPoints(folder).length).toBeLessThanOrEqual(1_500);
      const defs = synthesisSchema(folder).$defs as Record<"point" | "document", { enum?: string[]; pattern?: string }>;
      expect((defs.point.enum?.length ?? 0) + (defs.document.enum?.length ?? 0) + 4).toBeLessThanOrEqual(1_000);
      const last = numberPoints(folder).at(-1)!.id;
      expect(defs.point.enum?.includes(last) ?? new RegExp(defs.point.pattern!).test(last)).toBe(true);
      expect(defs.document.enum?.includes(`D${count}`) ?? new RegExp(defs.document.pattern!).test(`D${count}`)).toBe(true);
    }
    expect(trimPoints(documents)).toBe(documents);
  });

  it("drops statements that rest on nothing real", () => {
    const result = groundSynthesis(
      { overview: [{ text: "Yes.", points: ["P1", "P99"] }, { text: "No.", points: ["P99"] }], themes: [{ title: "T", text: "No.", points: [] }], connections: [] },
      documents,
    );
    expect(result.overview).toEqual([{ text: "Yes.", points: ["P1"] }]);
    expect(result.themes).toEqual([]);
    expect(result.points.map((point) => point.id)).toEqual(["P1"]);
  });

  it("keeps a connection only when both documents support it, once per pair", () => {
    const result = groundSynthesis(
      {
        connections: [
          link("D1", "D2", ["P1", "P3", "P5"]), // P5 belongs to neither
          link("D2", "D1", ["P2", "P4"]), // same pair again
          link("D1", "D3", ["P1", "P2"]), // one side only
          link("D1", "D1", ["P1"]),
          link("D1", "D9", ["P1"]),
          link("D2", "D3", ["P3", "P5"], "loves"),
        ],
      },
      documents,
    );
    expect(result.connections).toEqual([{ from: "a", to: "b", kind: "agrees", text: "They agree.", points: ["P1", "P3"] }]);
  });

  it("survives nonsense", () => {
    expect(groundSynthesis("nope", documents)).toMatchObject({ overview: [], themes: [], connections: [], points: [] });
    expect(groundSynthesis({ overview: [null, 3], themes: {} }, documents).overview).toEqual([]);
  });
});

describe("applyVerdicts", () => {
  const drafted = groundSynthesis(
    {
      overview: [{ text: "Right.", points: ["P1"] }, { text: "Wrong.", points: ["P2"] }],
      themes: [],
      connections: [
        { from: "D1", to: "D2", kind: "disagrees", text: "x", points: ["P1", "P3"] },
        { from: "D2", to: "D3", kind: "agrees", text: "y", points: ["P4", "P5"] },
      ],
    },
    [document("a"), document("b"), document("c")],
  );
  const check = (key: string, supported: boolean, relation = "none") => ({ key, supported, relation, reason: "" });

  it("drops what the quotes do not show, with its sources, and corrects relations", () => {
    const result = applyVerdicts(drafted, { checks: [check("O1", true), check("O2", false), check("C1", true, "same_subject"), check("C2", true, "none")] });
    expect(result.overview.map((entry) => entry.text)).toEqual(["Right."]);
    expect(result.connections.map((entry) => [entry.to, entry.kind])).toEqual([["b", "same_subject"]]);
    expect(result.points.map((point) => point.id)).toEqual(["P1", "P3"]);
  });

  it("treats anything left unchecked as unsupported", () => {
    expect(applyVerdicts(drafted, { checks: [] }).points).toEqual([]);
    expect(applyVerdicts(drafted, null).overview).toEqual([]);
  });
});

describe("fitGraph", () => {
  const size = { width: 1280, height: 576 };
  const documents = (count: number) => Array.from({ length: count }, (_, n) => ({ id: `d${n}`, label: `Document ${n}`, kind: "document" as const }));
  const ideas = Array.from({ length: 26 }, (_, n) => ({ id: `i${n}`, label: `Idea ${n}` }));

  it("names every document while there is room", () => {
    const shown = fitGraph([...documents(8), ...ideas], [], size);
    expect(shown).toHaveLength(34);
    expect(shown.some((node) => node.isCompact)).toBe(false);
  });

  it("keeps every document and idea of a full folder, without document names", () => {
    const shown = fitGraph([...documents(100), ...ideas], [], size);
    expect(shown).toHaveLength(126);
    expect(shown.filter((node) => node.isCompact)).toHaveLength(100);
  });

  it("still leaves room for ideas on a phone", () => {
    const shown = fitGraph([...documents(100), ...ideas], [], { width: 390, height: 448 });
    expect(shown.filter((node) => !node.isCompact).length).toBeGreaterThanOrEqual(6);
  });
});

describe("folderGraph", () => {
  const documents = [{ id: "a", title: "x/Sleep_notes.md" }, { id: "b", title: "B.pdf" }, { id: "c", title: "C.txt" }];
  const idea = (documentId: string, conceptId: string, mentions = 1) => ({ documentId, conceptId, label: conceptId, mentions });

  it("joins documents through shared ideas, then fills in what the rest are about", () => {
    const graph = folderGraph(documents, [idea("a", "memory"), idea("b", "memory"), idea("c", "tides", 9), idea("gone", "x")], []);
    expect(graph.nodes.map((node) => [node.id, node.kind, node.documents])).toEqual([
      ["a", "document", 1], ["b", "document", 1], ["c", "document", 1], ["memory", undefined, 2], ["tides", undefined, 1],
    ]);
    expect(graph.edges).toHaveLength(3);
  });

  it("prefers shared ideas when there is not room for all", () => {
    const graph = folderGraph(documents, [idea("a", "only", 50), idea("a", "memory"), idea("b", "memory")], [], 1);
    expect(graph.nodes.filter((node) => !node.kind).map((node) => node.id)).toEqual(["memory"]);
  });

  it("draws connections between documents that are still there", () => {
    const link = (to: string) => ({ from: "a", to, kind: "agrees" as const, text: "", points: [] });
    expect(folderGraph(documents, [], [link("b"), link("gone")]).edges).toEqual([{ a: "a", b: "b", weight: 2, kind: "connection" }]);
  });

  it("tells files with the same name apart by their folder", () => {
    const labels = folderGraph([{ id: "a", title: "week 1/README.md" }, { id: "b", title: "week 2/README.md" }, documents[2]], [], []);
    expect(labels.nodes.map((node) => node.label)).toEqual(["README, week 1", "README, week 2", "C"]);
  });

  it("labels documents by name, without path or extension", () => {
    expect(documentLabel("x/Sleep_notes.md")).toBe("Sleep notes");
    expect(documentLabel("a".repeat(50) + ".pdf")).toHaveLength(30);
  });
});
