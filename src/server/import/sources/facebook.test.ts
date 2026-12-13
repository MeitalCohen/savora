import { describe, expect, it } from "vitest";

import type { FetchResponseLike } from "../fetcher";
import type { SourceContent } from "./types";
import {
  accountHandleFromUrl,
  classifyFacebookUrl,
  extractCaptionLinks,
  extractFacebookCaption,
  extractOwnerName,
  fetchFacebookSource,
  isFacebookUrl,
} from "./facebook";

const asUrl = (value: string) => new URL(value);

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

/** Builds a Facebook-ish page: meta tags + embedded JSON blobs holding captions. */
function facebookHtml(options: {
  meta?: Record<string, string>;
  jsonTexts?: string[];
}): string {
  const meta = Object.entries(options.meta ?? {})
    .map(([property, content]) => `<meta property="${property}" content="${escapeAttribute(content)}" />`)
    .join("\n");

  const blobs = (options.jsonTexts ?? [])
    .map((text) => `<script>{"node":{"text":${JSON.stringify(text)}}}</script>`)
    .join("\n");

  return `<!doctype html><html><head>${meta}${blobs}</head><body></body></html>`;
}

function htmlResponse(body: string, status = 200): FetchResponseLike {
  return {
    status,
    headers: { get: (name: string) => (name.toLowerCase() === "content-type" ? "text/html" : null) },
    body: new Response(body).body as ReadableStream<Uint8Array>,
  };
}

describe("isFacebookUrl", () => {
  it("accepts the Facebook hosts a user might paste", () => {
    for (const value of [
      "https://www.facebook.com/reel/2235307077343513",
      "https://facebook.com/somepage/posts/123",
      "https://m.facebook.com/watch/?v=1",
      "https://web.facebook.com/reel/1",
      "https://fb.watch/abc123/",
      "https://fb.com/somepage",
    ]) {
      expect(isFacebookUrl(asUrl(value)), value).toBe(true);
    }
  });

  it("rejects lookalike domains", () => {
    for (const value of [
      "https://example.com/facebook.com/reel/1",
      "https://notfacebook.com/reel/1",
      "https://facebook.evil.com/reel/1",
      "https://www.facebook.com.evil.com/reel/1",
    ]) {
      expect(isFacebookUrl(asUrl(value)), value).toBe(false);
    }
  });
});

describe("classifyFacebookUrl", () => {
  it("recognizes reels, videos, watch links, and shares as VIDEO", () => {
    expect(classifyFacebookUrl(asUrl("https://www.facebook.com/reel/2235307077343513"))).toEqual({
      sourceType: "VIDEO",
      externalId: "2235307077343513",
    });
    expect(
      classifyFacebookUrl(asUrl("https://www.facebook.com/somepage/videos/some-slug/888130509638078/")),
    ).toEqual({ sourceType: "VIDEO", externalId: "888130509638078" });
    expect(classifyFacebookUrl(asUrl("https://www.facebook.com/watch/?v=123456"))).toEqual({
      sourceType: "VIDEO",
      externalId: "123456",
    });
    expect(classifyFacebookUrl(asUrl("https://www.facebook.com/share/r/AbCd1234/"))).toEqual({
      sourceType: "VIDEO",
      externalId: "AbCd1234",
    });
  });

  it("recognizes posts", () => {
    expect(classifyFacebookUrl(asUrl("https://www.facebook.com/somepage/posts/987654"))).toEqual({
      sourceType: "POST",
      externalId: "987654",
    });
    expect(
      classifyFacebookUrl(asUrl("https://www.facebook.com/permalink.php?story_fbid=555&id=1")),
    ).toEqual({ sourceType: "POST", externalId: "555" });
    expect(
      classifyFacebookUrl(asUrl("https://www.facebook.com/groups/12345/posts/777")),
    ).toEqual({ sourceType: "POST", externalId: "777" });
  });

  it("falls back to POST without an id", () => {
    expect(classifyFacebookUrl(asUrl("https://www.facebook.com/somepage/"))).toEqual({
      sourceType: "POST",
      externalId: null,
    });
  });
});

describe("extractFacebookCaption", () => {
  it("prefers the complete caption over the truncated description", () => {
    const full = "Ingredients:\n- flour: 2 cups\n- sugar: 1/2 cup\n\nInstructions:\n1. Mix.\n2. Bake.";
    const html = facebookHtml({
      meta: {
        "og:title": "‏‏93K‏‏ צפיות‏ · ‏‏1.1K‏‏ רגשות‏ | Ingredients:\n- flour: 2 cups",
        "og:description": "Ingredients:\n- flour: 2 cups",
      },
      jsonTexts: [full],
    });

    const result = extractFacebookCaption(html);
    expect(result.caption).toBe(full);
    expect(result.caption).toContain("Instructions:");
    expect(result.candidateCount).toBeGreaterThan(0);
  });

  it("strips the view/reaction prefix that Facebook prepends", () => {
    const html = facebookHtml({
      meta: { "og:title": "‏‏139K‏‏ צפיות‏ · ‏‏1.6K‏‏ רגשות‏ | מצרכים:\n2 כוסות קמח\nאופן הכנה:\nלערבב" },
    });

    const result = extractFacebookCaption(html);
    expect(result.caption.startsWith("מצרכים")).toBe(true);
    expect(result.caption).not.toContain("צפיות");
  });

  it("prefers a recipe-looking candidate over a longer unrelated one", () => {
    const recipeish = "מצרכים:\n2 כוסות קמח\n1 ביצה\nאופן הכנה: לערבב ולאפות";
    const longerChatter = "איזה יום מדהים היה לי היום עם החברים במסעדה החדשה בעיר, אווירה מושלמת ואוכל טעים מאוד, ממליצה בחום לכולם לבוא לבקר ולהנות";
    const html = facebookHtml({ jsonTexts: [longerChatter, recipeish] });

    const result = extractFacebookCaption(html);
    expect(result.caption).toBe(recipeish);
  });

  it("extracts and removes a trailing author credit", () => {
    const caption = "Salmon Zucchini Roll Recipe\nIngredients:\n- zucchini\nInstructions:\n1. Roll.\n\n#reelsfood | Sofiaa Foodie";
    const html = facebookHtml({ jsonTexts: [caption] });

    const result = extractFacebookCaption(html);
    expect(result.author).toBe("Sofiaa Foodie");
    expect(result.caption).not.toContain("Sofiaa Foodie");
    expect(result.caption).toContain("Instructions:");
  });

  it("has no author of its own when the caption carries no credit", () => {
    const html = facebookHtml({ jsonTexts: ["מצרכים:\n2 כוסות קמח\nאופן הכנה: לערבב ולאפות"] });
    expect(extractFacebookCaption(html).author).toBeNull();
  });

  it("decodes HTML entities and JSON escapes", () => {
    const html = facebookHtml({ jsonTexts: ["מצרכים:\n2 כוסות קמח\nאופן הכנה:\nלערבב הכל &quot;בעדינות&quot;"] });
    const result = extractFacebookCaption(html);
    expect(result.caption).toContain('"בעדינות"');
  });

  it("returns an empty caption when the page shows a login wall", () => {
    const html = "<!doctype html><html><head><title>Facebook</title></head><body>עליך להתחבר כדי להמשיך</body></html>";
    const result = extractFacebookCaption(html);
    expect(result.caption).toBe("");
    expect(result.candidateCount).toBe(0);
  });
});

describe("extractCaptionLinks", () => {
  it("keeps external links, drops Facebook links, and trims punctuation", () => {
    const caption = "מתכון בבלוג: https://example.com/recipe). וגם https://www.facebook.com/page וגם https://example.com/recipe";
    expect(extractCaptionLinks(caption)).toEqual(["https://example.com/recipe"]);
  });

  it("returns nothing when there are no links", () => {
    expect(extractCaptionLinks("מצרכים: קמח ומים")).toEqual([]);
  });
});

describe("fetchFacebookSource", () => {
  it("returns normalized source content for a public reel", async () => {
    const html = facebookHtml({
      jsonTexts: ["מצרכים:\n3 וחצי כוסות קמח\nכוס וחצי מים\nאופן הכנה:\nלערבב ולאפות"],
    });

    const content = await fetchFacebookSource("https://www.facebook.com/reel/2235307077343513", {
      fetchImpl: async () => htmlResponse(html),
    });

    expect(content).toMatchObject<Partial<SourceContent>>({
      platform: "facebook.com",
      sourceType: "VIDEO",
      externalId: "2235307077343513",
      accessStatus: "SUCCESS",
      author: null,
    });
    expect(content.text).toContain("מצרכים");
    expect(content.finalUrl).toBe("https://www.facebook.com/reel/2235307077343513");
  });

  it("marks a login wall as PARTIAL instead of failing", async () => {
    const content = await fetchFacebookSource("https://www.facebook.com/reel/1", {
      fetchImpl: async () =>
        htmlResponse("<!doctype html><html><head><title>Facebook</title></head><body>Log in</body></html>"),
    });

    expect(content.accessStatus).toBe("PARTIAL");
    expect(content.text).toBe("");
  });
});

describe("facebook author resolution", () => {
  it("reads the real author name from the page's owner JSON", () => {
    const html = `{"require":[{"owner":{"__typename":"User","id":"100054583351382","name":"שמעון וקנין"}}]}`;
    expect(extractOwnerName(html)).toBe("שמעון וקנין");
  });

  it("returns null when there is no owner block", () => {
    expect(extractOwnerName("<html></html>")).toBeNull();
    expect(extractOwnerName('{"owner":{"__typename":"User","id":"1"}}')).toBeNull();
  });

  it("derives the account handle from a page video URL", () => {
    expect(
      accountHandleFromUrl("https://www.facebook.com/rubimichael2/videos/1219727379866492/"),
    ).toBe("rubimichael2");
    expect(accountHandleFromUrl("https://www.facebook.com/reel/2235307077343513")).toBeNull();
  });

  it("prefers the page owner name over the URL handle", async () => {
    const html =
      `<!doctype html><html><head><meta property="og:title" content="מצרכים: 2 כוסות קמח" />` +
      `<script>{"owner":{"__typename":"User","id":"1","name":"שמעון וקנין"}}</script>` +
      `<script>{"node":{"text":"מצרכים:\n2 כוסות קמח\nאופן הכנה:\nלערבב ולאפות"}}</script></head></html>`;

    const content = await fetchFacebookSource(
      "https://www.facebook.com/rubimichael2/videos/1219727379866492/",
      { fetchImpl: async () => htmlResponse(html) },
    );

    expect(content.author).toBe("שמעון וקנין");
  });
});
