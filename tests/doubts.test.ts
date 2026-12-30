import { describe, expect, it } from "vitest";
import { groupDoubts, type DoubtLink } from "../lib/claims";

const claim = (id: string, status = "active") => ({ id, status });
const link = (from: string, to: string, relation: DoubtLink["relation"] = "casts_doubt_on"): DoubtLink => ({
  fromClaimId: from,
  toClaimId: to,
  relation,
});
const grouped = (...args: Parameters<typeof groupDoubts>) => Object.fromEntries(groupDoubts(...args));

describe("groupDoubts", () => {
  it("puts a doubt under the belief it is about", () => {
    expect(grouped([claim("unsure"), claim("goal")], [link("unsure", "goal")])).toEqual({
      goal: [{ claimId: "unsure", relation: "casts_doubt_on" }],
    });
  });

  it("lists a repeated doubt once, as its strongest form", () => {
    const links = [link("done", "goal"), link("done", "goal", "contradicts"), link("done", "goal")];
    expect(grouped([claim("done"), claim("goal")], links)).toEqual({
      goal: [{ claimId: "done", relation: "contradicts" }],
    });
  });

  it("shows a doubt under every belief it is about", () => {
    const claims = [claim("done"), claim("a"), claim("b")];
    expect(Object.keys(grouped(claims, [link("done", "a"), link("done", "b")]))).toEqual(["a", "b"]);
  });

  // Each of these would otherwise make something the user said disappear.
  it.each([
    ["the belief was withdrawn or archived", [claim("unsure"), claim("goal", "retracted")], [link("unsure", "goal")]],
    ["the doubt was withdrawn", [claim("unsure", "retracted"), claim("goal")], [link("unsure", "goal")]],
    ["the belief is not on the page", [claim("unsure")], [link("unsure", "goal")]],
    ["two statements doubt each other", [claim("a"), claim("b")], [link("a", "b"), link("b", "a")]],
  ])("leaves both on their own when %s", (_, claims, links) => {
    expect(grouped(claims, links)).toEqual({});
  });

  it("keeps a doubt about a doubt on its own", () => {
    const claims = [claim("c"), claim("b"), claim("a")];
    expect(grouped(claims, [link("b", "a"), link("c", "b")])).toEqual({
      a: [{ claimId: "b", relation: "casts_doubt_on" }],
    });
  });
});
