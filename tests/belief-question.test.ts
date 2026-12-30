import { describe, expect, it } from "vitest";
import { beliefQuestion } from "../lib/notices/question";

describe("beliefQuestion", () => {
  it.each([
    ["User wants to do a PhD.", "Do you still want to do a PhD?"],
    ["User is interested in research.", "Are you still interested in research?"],
    ["User loves playing piano.", "Do you still love playing piano?"],
    ["User believes remote work is better.", "Do you still believe remote work is better?"],
    ["User is trying to learn Rust", "Are you still trying to learn Rust?"],
    [
      "User has repeatedly said they are working on or trying to understand research.",
      "Are you still working on or trying to understand research?",
    ],
  ])("%s", (statement, question) => expect(beliefQuestion(statement)).toBe(question));

  // Rewriting these could change their meaning, so they are quoted instead.
  it.each([
    "User wants to finish their thesis.",
    "User believes students learn more when they sleep.",
    "User no longer wants to do a PhD.",
    "User does not want to do a PhD.",
    "User is not going to law school.",
    'User said: "I might do a PhD"',
  ])("quotes %s", (statement) => {
    expect(beliefQuestion(statement)).toBe(`Does this still hold? "${statement}"`);
  });
});
