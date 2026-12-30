import { describe, expect, it } from "vitest";
import { addTyped, recentTypedKeys, type ConceptGraph, type TypedEntry } from "../lib/concepts/graph";
import { buildTypedInput, groundTypedIdeas } from "../lib/concepts/typed";
import { fitGraph } from "../lib/viz/graph-layout";

const idea = (key: string) => ({ key, label: key, surfaceForm: key });
const entry = (at: string, conversationId: string | null, ...keys: string[]): TypedEntry => ({ at, conversationId, ideas: keys.map(idea) });
const documents: ConceptGraph = {
  nodes: [
    { id: "b", label: "sleep", documents: 2, answers: 1 },
    { id: "a", label: "memory", documents: 1, answers: 0 },
  ],
  edges: [{ a: "a", b: "b", weight: 2 }],
};
const idByKey = new Map([["sleep", "b"], ["memory", "a"]]);

describe("groundTypedIdeas", () => {
  const reply = (...ideas: object[]) => JSON.stringify({ ideas });

  it("maps a single word", () => {
    expect(groundTypedIdeas(reply({ label: "eigenvalue", surfaceForm: "Eigenvalues" }), "eigenvalues")).toEqual([
      { key: "eigenvalue", label: "eigenvalue", surfaceForm: "eigenvalues" },
    ]);
  });

  it("drops an idea whose words were not typed", () => {
    expect(groundTypedIdeas(reply({ label: "matrix", surfaceForm: "matrices" }), "eigenvalues")).toEqual([]);
  });

  it("does not take a cut-off reply for an empty one", () => {
    expect(() => groundTypedIdeas('{"ideas":[{"lab', "eigenvalues")).toThrow();
  });

  it("offers the ideas already on the map", () => {
    expect(buildTypedInput("eigenvalues", ["sleep"])).toContain("- sleep");
  });
});

describe("addTyped", () => {
  it("leaves a map alone when nothing was typed", () => {
    expect(addTyped(documents, idByKey, [])).toEqual(documents);
  });

  it("adds a new idea, and marks one the documents already have", () => {
    const { nodes } = addTyped(documents, idByKey, [
      entry("2026-12-02T00:00:00Z", "c2", "sleep"),
      entry("2026-12-01T00:00:00Z", "c1", "sleep", "whale"),
    ]);
    expect(nodes).toHaveLength(3);
    expect(nodes.find((node) => node.id === "b")).toMatchObject({ documents: 2, answers: 1, typed: { times: 2, recency: 0, conversationId: "c2" } });
    expect(nodes.find((node) => node.id === "typed:whale")).toMatchObject({ documents: 0, typed: { times: 1, recency: 1, conversationId: "c1" } });
    expect(nodes.find((node) => node.id === "a")?.typed).toBeUndefined();
  });

  it("joins ideas typed together, adding to a line that is there", () => {
    const { edges } = addTyped(documents, idByKey, [entry("2026-12-01T00:00:00Z", "c1", "sleep", "memory", "whale")]);
    expect(edges).toHaveLength(3);
    expect(edges.find((edge) => edge.a === "a" && edge.b === "b")?.weight).toBe(3);
  });

  it("treats singular and plural as one idea, but only when both are there", () => {
    const { nodes } = addTyped({ nodes: [{ id: "e", label: "eigenvalues", documents: 1, answers: 0 }], edges: [] }, new Map([["eigenvalues", "e"]]), [
      entry("2026-12-02T00:00:00Z", null, "whales", "eigenvalue"),
      entry("2026-12-01T00:00:00Z", null, "whale", "bias"),
    ]);
    expect(nodes.map((node) => [node.id, node.typed?.times])).toEqual([["e", 1], ["typed:whale", 2], ["typed:bias", 1]]);
  });

  it("does not change the graph it was given", () => {
    const before = structuredClone(documents);
    addTyped(documents, idByKey, [entry("2026-12-01T00:00:00Z", null, "sleep", "memory")]);
    expect(documents).toEqual(before);
  });

  it("orders by when things were typed, not by when they were read", () => {
    expect(recentTypedKeys([entry("2026-12-01T00:00:00Z", null, "old"), entry("2026-12-03T00:00:00Z", null, "new")])).toEqual(["new", "old"]);
  });
});

describe("fitGraph", () => {
  it("keeps what was just typed on a crowded map, though nothing connects to it", () => {
    const crowd = Array.from({ length: 60 }, (_, n) => ({ id: `n${n}`, label: `idea ${n}` }));
    const edges = crowd.slice(1).map((node) => ({ a: "n0", b: node.id, weight: 1 }));
    const shown = fitGraph([...crowd, { id: "typed:whale", label: "whale", typed: { recency: 0 } }], edges, { width: 390, height: 384 });
    expect(shown.length).toBeLessThan(20);
    expect(shown.map((node) => node.id)).toContain("typed:whale");
    expect(new Set(shown.map((node) => node.id)).size).toBe(shown.length);
  });
});
