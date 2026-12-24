import { describe, expect, it } from "vitest";

import { extractUrls } from "./urls";

describe("extractUrls", () => {
  it("normalizes a bare facebook link the user pasted without a scheme", () => {
    expect(extractUrls("www.facebok.com/somevideo")).toEqual([
      "https://www.facebok.com/somevideo",
    ]);
    expect(extractUrls("facebook.com/somevideo")).toEqual(["https://facebook.com/somevideo"]);
  });

  it("keeps a full https URL and strips sentence punctuation", () => {
    expect(extractUrls("Look at https://example.com/recipe.")).toEqual([
      "https://example.com/recipe",
    ]);
    expect(extractUrls("(https://example.com/recipe)")).toEqual(["https://example.com/recipe"]);
  });

  it("keeps balanced parentheses that are part of the URL", () => {
    expect(extractUrls("https://en.wikipedia.org/wiki/Foo_(bar)")).toEqual([
      "https://en.wikipedia.org/wiki/Foo_(bar)",
    ]);
  });

  it("ignores e-mail addresses and deduplicates repeated links", () => {
    expect(extractUrls("mail me at someone@example.com")).toEqual([]);
    expect(extractUrls("https://example.com/a and https://example.com/a")).toEqual([
      "https://example.com/a",
    ]);
  });

  it("returns every distinct link so the router can ask for one at a time", () => {
    expect(extractUrls("https://a.example.com/1 https://b.example.com/2")).toEqual([
      "https://a.example.com/1",
      "https://b.example.com/2",
    ]);
  });
});
