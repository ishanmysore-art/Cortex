import { describe, expect, it } from "vitest";
import { isOnlyAStatement } from "../lib/claims/acknowledge";

describe("isOnlyAStatement", () => {
  it.each([
    "I want to build a connectome",
    "i'm not sure i want to build a connectome anymore",
    "I'm done with research.",
    "I love research. I want to do a PhD.",
    "I think retrieval alone isn't enough",
  ])("is true when the person is only telling: %s", (text) => {
    expect(isOnlyAStatement(text)).toBe(true);
  });

  it.each([
    "How does sleep affect memory?",
    "how does sleep affect memory",
    "I want to build a connectome. What do my notes say about it?",
    "I want to build a connectome. Summarize my notes on it",
    "I want to know how sleep affects memory",
    "I'd like you to compare my two essays",
    "I'm trying to find where I wrote about tides",
    "I want to build a connectome, can you help",
    "Weaknesses in my writing",
    "",
  ])("is false when something is being asked: %s", (text) => {
    expect(isOnlyAStatement(text)).toBe(false);
  });
});
