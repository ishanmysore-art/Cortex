import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/openai/client", () => ({ default: { responses: { create: vi.fn() } } }));

import { Inline, Prose } from "@/components/app/prose";
import { chunkTextWithMetadata } from "@/lib/documents/chunker";
import { joinLines, needsPicture } from "@/lib/documents/parsers";
import { countMathProblems, readPage } from "@/lib/documents/read-page";
import { splitMath, tidyMath } from "@/lib/math";
import openai from "@/lib/openai/client";
import { citedSources, validateGroundedAnswer, type RetrievedEvidence } from "@/lib/rag/retrieval";

const html = (text: string) => renderToStaticMarkup(createElement(Prose, { text }));

describe("splitMath", () => {
  it("finds formulas in a sentence and on their own", () => {
    expect(splitMath("Let $f(x)$ be\n\n$$\\int_a^b f$$\n\ndone")).toEqual([
      { kind: "text", value: "Let " },
      { kind: "math", value: "f(x)", display: false },
      { kind: "text", value: " be\n\n" },
      { kind: "math", value: "\\int_a^b f", display: true },
      { kind: "text", value: "\n\ndone" },
    ]);
  });

  it("leaves money and unclosed dollars alone", () => {
    for (const text of ["It cost $5 and then $10.", "Between $5 and $ 6", "just $x", "\\$x\\$"]) {
      expect(splitMath(text)).toEqual([{ kind: "text", value: text }]);
    }
  });

  it("does not run a formula across paragraphs", () => {
    expect(splitMath("where $c is any\n\nnumber$ here").every((part) => part.kind === "text")).toBe(true);
  });
});

describe("tidyMath", () => {
  it("turns other delimiters into dollars and repairs lost backslashes", () => {
    expect(tidyMath("so \\(x^2\\) and \\[ y \\]")).toBe("so $x^2$ and $$y$$");
    expect(tidyMath("$\frac{1}{2} \times \beta$")).toBe("$\\frac{1}{2} \\times \\beta$");
    expect(tidyMath("a\tb")).toBe("a\tb");
  });
});

describe("needsPicture", () => {
  const prose = "The committee met on Tuesday to review the plan for the coming year. ".repeat(5);
  it("trusts ordinary text", () => {
    expect(needsPicture(prose, ["TimesNewRomanPSMT", "Calibri", "FoxIt-Medium", "SemiBold"])).toBe(false);
  });
  it("looks at pages set with maths fonts or symbols, and at nearly empty ones", () => {
    for (const font of ["CMMI10", "MT2SYT", "TeXGyrePagellaMath-Regular", "PearsonMATHPRO02", "HFBRSY10"]) {
      expect(needsPicture(prose, [font])).toBe(true);
    }
    expect(needsPicture(`${prose} ∑ ∫ ≤`, [])).toBe(true);
    expect(needsPicture(`${prose}\u0000`, [])).toBe(true);
    expect(needsPicture("Lecture Notes Page 3", ["Helvetica"])).toBe(true);
  });
});

describe("joinLines", () => {
  it("joins lines broken to fit the page and keeps real breaks", () => {
    const text = "The integral in the orthogonality con-\ndition is like the dot product of two\nvectors in the plane.\nNext paragraph starts here and it goes on\n(a) first part of the problem to solve";
    expect(joinLines(text)).toBe(
      "The integral in the orthogonality condition is like the dot product of two vectors in the plane.\nNext paragraph starts here and it goes on\n(a) first part of the problem to solve",
    );
  });
  it("drops characters the database refuses", () => {
    expect(joinLines("a\u0000b")).toBe("ab");
  });
});

describe("readPage", () => {
  const create = vi.mocked(openai.responses.create);
  const reply = (output_text: string, status = "completed") =>
    ({ output_text, status, usage: { input_tokens: 10, output_tokens: 5 } }) as never;
  const draw = async () => new Uint8Array([1]);

  it("counts formulas that cannot be right", () => {
    expect(countMathProblems("Let $x$ and $$\\begin{cases}1 & x>0\\\\0 & \\text{when it is not}\\end{cases}$$")).toBe(0);
    expect(countMathProblems("where $c is any real number. ")).toBe(1);
    expect(countMathProblems("where $c is any real number$")).toBe(1);
    expect(countMathProblems("$\\frac{a}{$")).toBe(1);
    expect(countMathProblems("$a_n-िब_n$")).toBe(1);
  });

  it("keeps a clean first reading", async () => {
    create.mockReset().mockResolvedValueOnce(reply("Let $x=1$."));
    expect(await readPage(draw)).toMatchObject({ text: "Let $x=1$.", usage: [{ inputTokens: 10 }] });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("reads a page again when a formula is broken", async () => {
    create.mockReset().mockResolvedValueOnce(reply("Let $\\frac{1$.")).mockResolvedValueOnce(reply("Let $\\frac12$."));
    const reading = await readPage(draw);
    expect(reading?.text).toBe("Let $\\frac12$.");
    expect(reading?.usage.map((entry) => entry.model)).toEqual(["gpt-5.4-mini", "gpt-5.4"]);
  });

  it("gives handwriting to the careful model straight away", async () => {
    create.mockReset().mockResolvedValueOnce(reply("Let $x=1$."));
    expect((await readPage(draw, true))?.usage.map((entry) => entry.model)).toEqual(["gpt-5.4"]);
  });

  it("gives an empty page no text, an unusable reading null, and lets an outage through", async () => {
    create.mockReset().mockResolvedValueOnce(reply("[blank]"));
    expect((await readPage(draw))?.text).toBe("");
    create.mockReset().mockResolvedValue(reply("half a pa", "incomplete"));
    expect(await readPage(draw)).toBeNull();
    create.mockReset().mockRejectedValue(new Error("429"));
    await expect(readPage(draw)).rejects.toThrow("429");
  });
});

describe("chunking formulas", () => {
  it("never cuts one, and keeps the source's own line breaks", () => {
    const block = "Then the series is\n\n$$\n\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}\n$$\n\nwhere $a > 0$ holds.\n- one\n- two";
    const chunks = chunkTextWithMetadata(Array(12).fill(block).join("\n\n"), { maxTokens: 90, overlapTokens: 30 });
    expect(chunks.length).toBeGreaterThan(3);
    for (const { content } of chunks) {
      expect((content.match(/\$\$/g) ?? []).length % 2).toBe(0);
      expect(countMathProblems(content)).toBe(0);
    }
    expect(chunks[0].content).toContain("holds.\n- one\n- two");
  });

  it("loses nothing from a long paragraph with decimals", () => {
    const text = Array.from({ length: 80 }, (_, n) => `Value ${n} was 3.${n} units`).join(" and ");
    const joined = chunkTextWithMetadata(text, { maxTokens: 60, overlapTokens: 0 }).map((chunk) => chunk.content).join(" ");
    for (let n = 0; n < 80; n++) expect(joined.replace(/\s/g, "")).toContain(`was3.${n}units`);
  });
});

describe("drawing formulas", () => {
  it("draws them, with a version screen readers can use", () => {
    const out = html("The inner product $\\langle f,g\\rangle$ is\n\n$$\\int_a^b f(x)g(x)\\,dx$$");
    expect(out).toContain("<math");
    expect(out).toContain("katex-display");
    expect(out).not.toContain("$");
  });
  it("shows the source of one it cannot draw", () => {
    expect(html("see $\\frac{a$")).toContain("<code");
  });
  it("keeps the numbers of numbered problems", () => {
    expect(html("35. Inner product\n\n36. Complex form")).toMatch(/<ol start="35".*<ol start="36"/);
  });
  it("never lets text through as HTML", () => {
    const out = html("<img src=x onerror=alert(1)> $\\href{javascript:alert(1)}{x}$ $<b>$");
    expect(out).not.toContain("<img");
    expect(out).not.toContain("href=");
    expect(out).not.toContain("<b>");
  });
  it("fits a displayed formula into a line of text", () => {
    expect(renderToStaticMarkup(createElement(Inline, { text: "so $$x$$ then" }))).not.toContain("katex-display");
  });
});

describe("checking an answer with formulas", () => {
  const source = { id: "a", document_id: "d", chunk_index: 3, content: "$$\\sum_{n=1}^{\\infty}\\frac{1}{n^2}=\\frac{\\pi^2}{6}.$$", similarity: 1, document_title: "hw", document_file_type: "pdf", page_start: 3, page_end: 3 } as RetrievedEvidence;
  it("accepts the same formula written another way", () => {
    expect(validateGroundedAnswer("The sum is\n\n$$\\sum_{n=1}^\\infty n^{-2} = \\pi^2/6$$ [1]", [source]).valid).toBe(true);
    expect(validateGroundedAnswer("Half is $\\frac12$ [1].", [source]).valid).toBe(true);
  });
  it("rejects a number in a formula that the source does not have", () => {
    expect(validateGroundedAnswer("The sum is $\\pi^2/8$ [1].", [source]).valid).toBe(false);
  });
  it("does not take brackets in a formula for a citation", () => {
    expect(citedSources("Take $x[1]$ here.", [source])).toEqual([]);
  });
});
