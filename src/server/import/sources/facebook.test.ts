import { describe, expect, it } from "vitest";

import type { FetchResponseLike } from "../fetcher";
import type { SourceContent } from "./types";
import {
  accountHandleFromUrl,
  buildAuthorAliases,
  classifyFacebookUrl,
  extractCaptionLinks,
  extractFacebookAuthorComments,
  extractFacebookCaption,
  extractFacebookComments,
  extractOwnerName,
  extractOwnerNames,
  fetchFacebookAuthorComments,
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


/** Full Facebook-ish page with an optional owner and visible comments. */
function facebookCommentsHtml(options: {
  caption?: string;
  ownerName?: string;
  ownerAsPageName?: string;
  comments?: Array<{
    id?: string;
    author: string;
    text: string;
    authorUrl?: string | null;
    isReply?: boolean;
  }>;
}): string {
  const ownerScript =
    options.ownerName || options.ownerAsPageName
      ? `<script>${JSON.stringify({
          video: {
            owner: {
              __typename: "User",
              id: "owner-1",
              __isVideoOwner: "User",
              ...(options.ownerName ? { name: options.ownerName } : {}),
              ...(options.ownerAsPageName
                ? { owner_as_page: { name: options.ownerAsPageName, id: "page-1" } }
                : {}),
            },
          },
        })}</script>`
      : "";

  const commentsScript =
    (options.comments ?? []).length > 0
      ? `<script>${JSON.stringify({
          data: {
            feedback: {
              comment_list_renderer: {
                __typename: "XFBCommentListRendererForCommentsAPITahoe",
                comments: {
                  edges: (options.comments ?? []).map((comment, index) => ({
                    node: {
                      __typename: "Comment",
                      id: comment.id ?? `comment-${index}`,
                      author: {
                        __typename: "User",
                        id: `user-${index}`,
                        name: comment.author,
                        ...(comment.authorUrl === undefined ? {} : { url: comment.authorUrl }),
                      },
                      preferred_body: {
                        __typename: "TextWithEntities",
                        text: comment.text,
                      },
                      depth: comment.isReply ? 1 : 0,
                      comment_direct_parent: comment.isReply ? { id: "parent" } : null,
                    },
                  })),
                  page_info: { has_next_page: false },
                },
              },
            },
          },
        })}</script>`
      : "";

  const captionScript = options.caption
    ? `<script>{"node":{"text":${JSON.stringify(options.caption)}}}</script>`
    : "";
  const captionMeta = options.caption
    ? `<meta property="og:title" content="${escapeAttribute(options.caption.slice(0, 20))}" />`
    : "";

  return `<!doctype html><html><head>${captionMeta}${captionScript}</head><body>${ownerScript}${commentsScript}</body></html>`;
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

  it("recognizes post permalinks with a slug, pfbid ids, photo posts, story links, and share links", () => {
    expect(
      classifyFacebookUrl(
        asUrl("https://www.facebook.com/renkaskitchen/posts/%D7%A1%D7%9C%D7%98/432852617433009/"),
      ),
    ).toEqual({ sourceType: "POST", externalId: "432852617433009" });
    expect(
      classifyFacebookUrl(asUrl("https://www.facebook.com/somepage/posts/pfbid02AbCdEf")),
    ).toEqual({ sourceType: "POST", externalId: "pfbid02AbCdEf" });
    expect(
      classifyFacebookUrl(asUrl("https://www.facebook.com/photo.php?fbid=98765&set=a.1")),
    ).toEqual({ sourceType: "POST", externalId: "98765" });
    expect(
      classifyFacebookUrl(asUrl("https://www.facebook.com/story.php?story_fbid=12345")),
    ).toEqual({ sourceType: "POST", externalId: "12345" });
    expect(
      classifyFacebookUrl(asUrl("https://www.facebook.com/share/p/AbCd1234/")),
    ).toEqual({ sourceType: "POST", externalId: "AbCd1234" });
    expect(
      classifyFacebookUrl(
        asUrl("https://www.facebook.com/groups/12345/posts/some-slug/777/"),
      ),
    ).toEqual({ sourceType: "POST", externalId: "777" });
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

  it("prefers the candidate anchored to og:description over a longer related-post recipe", () => {
    const postCaption =
      "סלט ירוקים בשילוב פירות יבשים\n\nהמתכון\nמצרכים:\n2 כוסות סלט\nאופן הכנה:\nלערבב היטב";
    const relatedRecipe =
      "Fruit Salad 😍\nIngredients:\n1 can pineapple\n1 can mandarin oranges\nInstructions:\nMix everything and chill.";
    const html = facebookHtml({
      meta: {
        "og:title": "המטבח של רנקה",
        "og:description": "סלט ירוקים בשילוב פירות יבשים\n\nהמתכון\nמצרכים:\n2 כוסות...",
      },
      jsonTexts: [relatedRecipe, postCaption],
    });

    const result = extractFacebookCaption(html);
    expect(result.caption).toBe(postCaption);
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

describe("extractFacebookComments", () => {
  it("reads top-level comments and nested replies with their authors", () => {
    const html = facebookCommentsHtml({
      comments: [
        { id: "c1", author: "מחברת", text: "תגובה ראשונה", authorUrl: "https://www.facebook.com/creator" },
        { id: "c2", author: "מישהו", text: "תשובה למחברת", isReply: true },
      ],
    });

    const comments = extractFacebookComments(html);
    expect(comments).toHaveLength(2);
    expect(comments[0]).toMatchObject({
      id: "c1",
      author: "מחברת",
      authorUrl: "https://www.facebook.com/creator",
      text: "תגובה ראשונה",
      isReply: false,
    });
    expect(comments[1]).toMatchObject({ id: "c2", author: "מישהו", text: "תשובה למחברת", isReply: true });
  });

  it("deduplicates copies of the same comment", () => {
    const html = facebookCommentsHtml({
      comments: [
        { id: "c1", author: "מחברת", text: "אותה תגובה" },
        { id: "c1", author: "מחברת", text: "אותה תגובה" },
      ],
    });

    expect(extractFacebookComments(html)).toHaveLength(1);
  });

  it("returns nothing when the page has no comment JSON", () => {
    expect(extractFacebookComments(facebookHtml({ jsonTexts: ["מצרכים: קמח"] }))).toEqual([]);
  });
});

describe("facebook author identity", () => {
  it("collects owner names from the owner and owner_as_page JSON", () => {
    const html = facebookCommentsHtml({
      ownerName: "רובי מיכאל - Rubi Michael",
      ownerAsPageName: "Rubi Michael Page",
    });

    expect(extractOwnerNames(html)).toEqual([
      "רובי מיכאל - Rubi Michael",
      "Rubi Michael Page",
    ]);
  });

  it("uses the page name from a post title as an author identity", () => {
    const html =
      `<html><head><meta property="og:title" content="המטבח של רנקה" />` +
      `<title>המטבח של רנקה - סלט ירוקים בשילוב פירות יבשים</title></head><body></body></html>`;

    expect(extractOwnerNames(html)).toEqual(["המטבח של רנקה"]);
  });

  it("does not treat a caption as the page name when og:title carries the caption", () => {
    const html =
      `<html><head><meta property="og:title" content="93K צפיות · 1.1K רגשות | מצרכים: 2 כוסות קמח" />` +
      `<title>מצרכים: 2 כוסות קמח</title></head><body></body></html>`;

    expect(extractOwnerNames(html)).toEqual([]);
  });

  it("ignores plain owner blocks from related videos when the main owner is flagged", () => {
    const html =
      `<script>{"video":{"owner":{"__typename":"User","id":"1","__isVideoOwner":"User","name":"הבעלים"}}}</script>` +
      `<script>{"related":{"owner":{"__typename":"User","id":"2","name":"בעל סרטון אחר"}}}</script>`;

    expect(extractOwnerNames(html)).toEqual(["הבעלים"]);
  });

  it("splits a dual-language owner name and adds the handle", () => {
    expect(
      buildAuthorAliases({ ownerNames: ["רובי מיכאל - Rubi Michael"], handle: "rubimichael2" }),
    ).toEqual(["רובי מיכאל - Rubi Michael", "רובי מיכאל", "Rubi Michael", "rubimichael2"]);
  });

  it("does not use the caption credit when an owner name is known", () => {
    expect(
      buildAuthorAliases({
        captionAuthor: "פרסום ממומן בשיתוף מחלבות גד",
        ownerNames: ["רובי מיכאל - Rubi Michael"],
      }),
    ).toEqual(["רובי מיכאל - Rubi Michael", "רובי מיכאל", "Rubi Michael"]);
  });

  it("falls back to the caption credit when the page exposes no owner name", () => {
    expect(buildAuthorAliases({ captionAuthor: "שמעון וקנין", ownerNames: [] })).toEqual([
      "שמעון וקנין",
    ]);
  });
});

describe("extractFacebookAuthorComments", () => {
  it("keeps only comments by the post owner and ranks recipe-looking ones first", () => {
    const html = facebookCommentsHtml({
      ownerName: "רובי מיכאל - Rubi Michael",
      comments: [
        { author: "גולש", text: "מצרכים: 2 כוסות קמח\nאופן הכנה: לערבב" },
        { author: "Rubi Michael", text: "קישור למתכון: https://example.com/recipe" },
        { author: "Rubi Michael", text: "מצרכים:\n2 כוסות קמח\nאופן הכנה:\nלערבב" },
      ],
    });
    const aliases = buildAuthorAliases({
      ownerNames: ["רובי מיכאל - Rubi Michael"],
      handle: "rubimichael2",
    });

    const { comments, visibleCount } = extractFacebookAuthorComments(html, aliases);

    expect(visibleCount).toBe(3);
    expect(comments).toHaveLength(2);
    expect(comments[0].text).toContain("מצרכים:");
    expect(comments.every((comment) => comment.author === "Rubi Michael")).toBe(true);
  });

  it("matches the owner by profile URL slug as well as display name", () => {
    const html = facebookCommentsHtml({
      comments: [
        {
          author: "שם תצוגה אחר",
          authorUrl: "https://www.facebook.com/rubimichael2",
          text: "תגובה של הבעלים",
        },
        { author: "מישהו אחר", authorUrl: "https://www.facebook.com/someone", text: "לא של הבעלים" },
      ],
    });

    const { comments } = extractFacebookAuthorComments(html, ["rubimichael2"]);
    expect(comments).toHaveLength(1);
    expect(comments[0].text).toBe("תגובה של הבעלים");
  });
});

describe("caption and comments do not get mixed up", () => {
  const caption = "סתם יום כיף במטבח עם החברים, האווירה הייתה מושלמת והאוכל היה טעים מאוד";
  const recipeComment = "מצרכים:\n2 כוסות קמח\n1 ביצה\nאופן הכנה:\nלערבב ולאפות";

  it("would rank a recipe comment as a caption candidate without exclusions", () => {
    const html = facebookCommentsHtml({
      caption,
      comments: [{ author: "בעל הדף", text: recipeComment }],
    });
    expect(extractFacebookCaption(html).caption).toBe(recipeComment);
  });

  it("excludes comment bodies from the caption", () => {
    const html = facebookCommentsHtml({
      caption,
      ownerName: "בעל הדף",
      comments: [{ author: "בעל הדף", text: recipeComment }],
    });
    const visible = extractFacebookComments(html);
    const result = extractFacebookCaption(html, { excludeTexts: visible.map((c) => c.text) });
    expect(result.caption).toBe(caption);
  });
});

describe("fetchFacebookSource comments metadata", () => {
  const caption = "סתם כיתוב על היום, בלי מתכון ובלי שום דבר מיוחד";

  it("returns the author's comments visible on the page and no second comment URL", async () => {
    const html = facebookCommentsHtml({
      caption,
      ownerName: "רובי מיכאל - Rubi Michael",
      comments: [
        { author: "Rubi Michael", text: "מצרכים:\n2 כוסות קמח\nאופן הכנה:\nלערבב" },
        { author: "גולש", text: "תגובה של מישהו אחר" },
      ],
    });

    const content = await fetchFacebookSource(
      "https://www.facebook.com/rubimichael2/videos/1219727379866492/",
      { fetchImpl: async () => htmlResponse(html) },
    );

    expect(content.visibleCommentCount).toBe(2);
    expect(content.commentsUrl).toBeNull();
    expect(content.authorComments).toHaveLength(1);
    expect(content.authorComments?.[0]?.author).toBe("Rubi Michael");
    expect(content.authorAliases).toEqual(
      expect.arrayContaining(["רובי מיכאל - Rubi Michael", "rubimichael2"]),
    );
  });

  it("points a reel with no comments at the canonical watch page", async () => {
    const html = facebookCommentsHtml({ caption });

    const content = await fetchFacebookSource("https://www.facebook.com/reel/2235307077343513", {
      fetchImpl: async () => htmlResponse(html),
    });

    expect(content.visibleCommentCount).toBe(0);
    expect(content.commentsUrl).toBe("https://www.facebook.com/watch/?v=2235307077343513");
    expect(content.authorComments).toEqual([]);
  });

  it("keeps the caption separate from an author's recipe comment", async () => {
    const recipeComment = "מצרכים:\n2 כוסות קמח\n1 ביצה\nאופן הכנה:\nלערבב ולאפות";
    const html = facebookCommentsHtml({
      caption,
      ownerName: "בעל הדף",
      comments: [{ author: "בעל הדף", text: recipeComment }],
    });

    const content = await fetchFacebookSource("https://www.facebook.com/reel/2235307077343513", {
      fetchImpl: async () => htmlResponse(html),
    });

    expect(content.text).toBe(caption);
    expect(content.authorComments?.[0]?.text).toBe(recipeComment);
  });
});

describe("fetchFacebookAuthorComments", () => {
  it("matches comments against owner names discovered on the video page", async () => {
    const html = facebookCommentsHtml({
      ownerName: "רובי מיכאל - Rubi Michael",
      comments: [
        { author: "Rubi Michael", text: "מצרכים: קמח" },
        { author: "מישהו", text: "לא של הבעלים" },
      ],
    });

    const result = await fetchFacebookAuthorComments({
      url: "https://www.facebook.com/watch/?v=1219727379866492",
      aliases: [],
      fetchImpl: async () => htmlResponse(html),
    });

    expect(result.visibleCount).toBe(2);
    expect(result.comments).toHaveLength(1);
    expect(result.comments[0].author).toBe("Rubi Michael");
    expect(result.aliases).toEqual(expect.arrayContaining(["רובי מיכאל - Rubi Michael"]));
  });
});
