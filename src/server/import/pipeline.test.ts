import { beforeEach, describe, expect, it } from "vitest";

import { prisma } from "@/server/db";

import type { FetchLike, FetchResponseLike } from "./fetcher";
import { HEBREW_CAPTION, LINK_CAPTION, UNSTRUCTURED_CAPTION } from "./test-fixtures";
import { processImportJob } from "./pipeline";
import { getImportJob, submitImport } from "./service";

const RECIPE_HTML = `<!doctype html>
<html lang="he">
  <head>
    <title>עוגת תפוזים | אתר מתכונים</title>
    <meta property="og:title" content="עוגת תפוזים" />
    <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@type": "Recipe",
        "name": "עוגת תפוזים",
        "description": "עוגה בחושה",
        "recipeYield": "8",
        "prepTime": "PT15M",
        "cookTime": "PT45M",
        "author": { "@type": "Person", "name": "דנה" },
        "inLanguage": "he",
        "recipeIngredient": ["2 כוסות קמח", "1/2 כוס סוכר", "חופן מלח"],
        "recipeInstructions": [
          { "@type": "HowToStep", "text": "מערבבים את המצרכים היבשים." },
          { "@type": "HowToStep", "text": "אופים 45 דקות." }
        ]
      }
    </script>
  </head>
  <body><article><h1>עוגת תפוזים</h1><p>עוגה בחושה וקלה.</p></article></body>
</html>`;

const MICRODATA_HTML = `<!doctype html>
<html lang="he">
  <head><title>עוגת תפוזים</title></head>
  <body>
    <article>
      <div itemscope itemtype="https://schema.org/Recipe">
        <h1 itemprop="name">עוגת תפוזים</h1>
        <p itemprop="description">עוגה בחושה</p>
        <meta itemprop="prepTime" content="PT15M" />
        <span itemprop="recipeYield">8 מנות</span>
        <div itemprop="author" itemscope itemtype="https://schema.org/Person">
          <span itemprop="name">דנה</span>
        </div>
        <ul>
          <li itemprop="recipeIngredient">2 כוסות קמח</li>
          <li itemprop="recipeIngredient">1/2 כוס סוכר</li>
        </ul>
        <div itemprop="recipeInstructions">
          <ol>
            <li>מערבבים את המצרכים.</li>
            <li>אופים 45 דקות.</li>
          </ol>
        </div>
      </div>
    </article>
  </body>
</html>`;

const PAGE_TEXT_HTML = `<!doctype html>
<html lang="he">
  <head>
    <title>עוגת תפוזים | אתר מתכונים</title>
    <meta property="og:title" content="עוגת תפוזים" />
  </head>
  <body>
    <nav>ניווט ראשי</nav>
    <article>
      <h1>עוגת תפוזים</h1>
      <p>עוגה בחושה וקלה מאוד לארוחת בוקר.</p>
      <h2>מצרכים</h2>
      <ul>
        <li>▢ 2 כוסות קמח</li>
        <li>▢ 1/2 כוס סוכר</li>
        <li>▢ 3 ביצים</li>
      </ul>
      <h2>אופן הכנה</h2>
      <ol>
        <li>מערבבים את המצרכים.</li>
        <li>אופים 45 דקות בתנור חם.</li>
      </ol>
    </article>
  </body>
</html>`;

const SIDEBAR_ARTICLE_HTML = `<!doctype html>
<html lang="he">
  <head>
    <title>עוגת תפוזים</title>
    <meta property="og:title" content="עוגת תפוזים" />
  </head>
  <body>
    <article>
      <p>תגובה אחרונה של קורא.</p>
    </article>
    <div class="entry-content">
      <h2>מצרכים</h2>
      <ul>
        <li>2 כוסות קמח</li>
        <li>1 ביצה</li>
      </ul>
      <h2>אופן הכנה</h2>
      <ol>
        <li>מערבבים.</li>
        <li>אופים.</li>
      </ol>
    </div>
  </body>
</html>`;

const NO_RECIPE_HTML = `<!doctype html><html lang="he"><head><title>מאמר</title></head>
<body><article><h1>מאמר על עוגות</h1><p>טקסט בלבד, בלי נתונים מובנים.</p></article></body></html>`;

function fakeResponse(body: string, status = 200, headers: Record<string, string> = {}): FetchResponseLike {
  return {
    status,
    headers: {
      get: (name) => {
        const map: Record<string, string> = { "content-type": "text/html; charset=utf-8", ...headers };
        return map[name.toLowerCase()] ?? null;
      },
    },
    body: new Response(body).body as ReadableStream<Uint8Array>,
  };
}

function htmlFetcher(html: string): FetchLike {
  return async () => fakeResponse(html);
}

type FakeComment = { author: string; text: string; isReply?: boolean; authorUrl?: string };

/** Minimal Facebook-like page: caption + optional owner JSON + visible top comments. */
function facebookPage(
  caption: string,
  options: { ownerName?: string; comments?: FakeComment[]; pageName?: string } = {},
): string {
  const owner = options.ownerName
    ? `<script>${JSON.stringify({
        video: { owner: { __typename: "User", id: "owner-1", __isVideoOwner: "User", name: options.ownerName } },
      })}</script>`
    : "";

  const comments = (options.comments ?? []).length
    ? `<script>${JSON.stringify({
        data: {
          feedback: {
            comment_list_renderer: {
              __typename: "XFBCommentListRendererForCommentsAPITahoe",
              comments: {
                edges: (options.comments ?? []).map((comment, index) => ({
                  node: {
                    __typename: "Comment",
                    id: `comment-${index}`,
                    author: {
                      __typename: "User",
                      id: `user-${index}`,
                      name: comment.author,
                      url: comment.authorUrl ?? `https://www.facebook.com/user${index}`,
                    },
                    preferred_body: { __typename: "TextWithEntities", text: comment.text },
                    depth: comment.isReply ? 1 : 0,
                    comment_direct_parent: comment.isReply ? { id: "comment-parent" } : null,
                  },
                })),
                page_info: { has_next_page: false },
              },
            },
          },
        },
      })}</script>`
    : "";

  const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const metaTitle = options.pageName ?? caption.slice(0, 20);
  const titleTag = options.pageName
    ? `<title>${escape(`${options.pageName} - ${caption.split("\n")[0].slice(0, 40)}`)}</title>`
    : "";

  return `<!doctype html><html><head>${titleTag}<meta property="og:title" content="${escape(
    metaTitle,
  )}" /><script>{"node":{"text":${JSON.stringify(
    caption,
  )}}}</script></head><body>${owner}${comments}</body></html>`;
}

const COMMENT_RECIPE = `לחמניות בשר
מצרכים:
2 כוסות קמח
1 ביצה
אופן הכנה:
לערבב ולאפות`;

const VIDEO_AUTHOR = "רובי מיכאל - Rubi Michael";
const COMMENT_PAGE_URL = "https://www.facebook.com/watch/?v=2235307077343513";

const FACEBOOK_REEL = "https://www.facebook.com/reel/2235307077343513";
const FACEBOOK_POST = "https://www.facebook.com/renkaskitchen/posts/432852617433009/";

async function resetDatabase(): Promise<void> {
  await prisma.cookingAttempt.deleteMany();
  await prisma.ingredient.deleteMany();
  await prisma.instructionStep.deleteMany();
  await prisma.recipeSource.deleteMany();
  await prisma.importJob.deleteMany();
  await prisma.recipe.deleteMany();
  await prisma.user.deleteMany();
}

async function createUser(username = "meital"): Promise<string> {
  const user = await prisma.user.create({
    data: { username, email: `${username}@example.com`, displayName: username, passwordHash: "scrypt$test" },
    select: { id: true },
  });
  return user.id;
}

async function submitUrl(ownerId: string, url = "https://www.example.com/orange-cake"): Promise<string> {
  const result = await submitImport({ ownerId, url, inputChannel: "WEBSITE" });
  if (!result.ok) throw new Error(`fixture rejected: ${result.message}`);
  return result.jobId;
}

beforeEach(async () => {
  await resetDatabase();
});

describe("processImportJob — successful import", () => {
  it("creates a NEEDS_REVIEW draft from Schema.org data and links it to the job", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(RECIPE_HTML) });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("COMPLETED");
    expect(job?.stage).toBe("DONE");
    expect(job?.recipeId).not.toBeNull();
    expect(job?.errorCode).toBeNull();
    expect(job?.completedAt).not.toBeNull();

    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: job?.recipeId ?? "" },
      include: { ingredients: { orderBy: { position: "asc" } }, steps: { orderBy: { position: "asc" } }, sources: true },
    });

    expect(recipe.title).toBe("עוגת תפוזים");
    expect(recipe.status).toBe("NEEDS_REVIEW");
    expect(recipe.language).toBe("he");
    expect(recipe.prepTimeMinutes).toBe(15);
    expect(recipe.cookTimeMinutes).toBe(45);
    expect(recipe.servings?.toString()).toBe("8");

    expect(recipe.ingredients).toHaveLength(3);
    expect(recipe.ingredients[1].name).toBe("סוכר");
    expect(recipe.ingredients[1].quantity?.toString()).toBe("0.5");
    expect(recipe.ingredients[1].originalQuantityText).toBe("1/2");
    expect(recipe.ingredients[2]).toMatchObject({ name: "מלח", quantity: null, unit: "חופן" });

    expect(recipe.steps.map((step) => step.text)).toEqual([
      "מערבבים את המצרכים היבשים.",
      "אופים 45 דקות.",
    ]);

    expect(recipe.sources).toHaveLength(1);
    expect(recipe.sources[0]).toMatchObject({
      platform: "example.com",
      sourceUrl: "https://www.example.com/orange-cake",
      sourceType: "RECIPE_WEBPAGE",
      accessStatus: "SUCCESS",
      sourceTitle: "עוגת תפוזים",
      sourceAuthor: "דנה",
    });

    // Raw extraction is kept separately from the (future) user edits.
    expect(recipe.extractionJson).toBeTruthy();
    const extraction = JSON.parse(recipe.extractionJson ?? "{}") as Record<string, unknown>;
    expect(extraction.method).toBe("JSONLD");
    expect(extraction.sourceUrl).toBe("https://www.example.com/orange-cake");
  });

  it("records pipeline evidence on the job", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(RECIPE_HTML) });

    const row = await prisma.importJob.findUniqueOrThrow({ where: { id: jobId } });
    const evidence = JSON.parse(row.extractionJson ?? "{}") as Record<string, unknown>;

    expect(evidence).toMatchObject({
      method: "JSONLD",
      httpStatus: 200,
      jsonLdRecipes: 1,
      ingredientCount: 3,
      stepCount: 2,
    });
    expect(evidence.finalUrl).toBe("https://www.example.com/orange-cake");
    expect(typeof evidence.textExcerpt).toBe("string");
  });

  it("is idempotent: a second run never duplicates the recipe", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(RECIPE_HTML) });
    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(RECIPE_HTML) });

    expect(await prisma.recipe.count()).toBe(1);
    expect(await prisma.importJob.count()).toBe(1);
  });

  it("processes a queued job through the worker path (allowStaleMs)", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, { allowStaleMs: 120_000 }, { fetchImpl: htmlFetcher(RECIPE_HTML) });

    expect((await getImportJob(ownerId, jobId))?.status).toBe("COMPLETED");
  });
});

describe("processImportJob — generic webpages", () => {
  it("extracts a recipe from Schema.org microdata when there is no JSON-LD", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(MICRODATA_HTML) });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("COMPLETED");

    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: job?.recipeId ?? "" },
      include: {
        ingredients: { orderBy: { position: "asc" } },
        steps: { orderBy: { position: "asc" } },
        sources: true,
      },
    });

    expect(recipe.title).toBe("עוגת תפוזים");
    expect(recipe.prepTimeMinutes).toBe(15);
    expect(recipe.servings?.toString()).toBe("8");
    expect(recipe.ingredients.map((ingredient) => ingredient.name)).toEqual(["קמח", "סוכר"]);
    expect(recipe.ingredients[1].originalQuantityText).toBe("1/2");
    expect(recipe.steps.map((step) => step.text)).toEqual([
      "מערבבים את המצרכים.",
      "אופים 45 דקות.",
    ]);
    expect(recipe.sources[0]).toMatchObject({
      sourceType: "RECIPE_WEBPAGE",
      sourceAuthor: "דנה",
      sourceUrl: "https://www.example.com/orange-cake",
    });

    const extraction = JSON.parse(recipe.extractionJson ?? "{}") as Record<string, unknown>;
    expect(extraction.method).toBe("MICRODATA");
  });

  it("falls back to the visible page text when a site has no structured data", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(PAGE_TEXT_HTML) });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("COMPLETED");

    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: job?.recipeId ?? "" },
      include: {
        ingredients: { orderBy: { position: "asc" } },
        steps: { orderBy: { position: "asc" } },
        sources: true,
      },
    });

    expect(recipe.title).toBe("עוגת תפוזים");
    expect(recipe.status).toBe("NEEDS_REVIEW");
    expect(recipe.language).toBe("he");
    expect(recipe.description).toContain("עוגה בחושה");
    expect(recipe.ingredients.map((ingredient) => ingredient.name)).toEqual([
      "קמח",
      "סוכר",
      "ביצים",
    ]);
    expect(recipe.ingredients[0].quantity?.toString()).toBe("2");
    expect(recipe.ingredients[0].unit).toBe("כוסות");
    expect(recipe.steps.map((step) => step.text)).toEqual([
      "מערבבים את המצרכים.",
      "אופים 45 דקות בתנור חם.",
    ]);
    expect(recipe.sources[0]).toMatchObject({
      sourceType: "RECIPE_WEBPAGE",
      sourceUrl: "https://www.example.com/orange-cake",
    });

    const row = await prisma.importJob.findUniqueOrThrow({ where: { id: jobId } });
    const evidence = JSON.parse(row.extractionJson ?? "{}") as Record<string, unknown>;
    expect(evidence).toMatchObject({ method: "PAGE_TEXT", ingredientCount: 3, stepCount: 2 });
  });

  it("tries the whole body when the first article is a sidebar or comment", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(SIDEBAR_ARTICLE_HTML) });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("COMPLETED");

    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: job?.recipeId ?? "" },
      include: { ingredients: true, steps: true },
    });
    expect(recipe.title).toBe("עוגת תפוזים");
    expect(recipe.ingredients.map((ingredient) => ingredient.name)).toEqual(["קמח", "ביצה"]);
    expect(recipe.steps.map((step) => step.text)).toEqual(["מערבבים.", "אופים."]);

    const row = await prisma.importJob.findUniqueOrThrow({ where: { id: jobId } });
    const evidence = JSON.parse(row.extractionJson ?? "{}") as Record<string, unknown>;
    expect(evidence).toMatchObject({ method: "PAGE_TEXT", textScope: "body" });
  });

  it("prefers microdata over the visible page text", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);
    const html = MICRODATA_HTML.replace(
      "</article>",
      "<h2>מצרכים</h2><ul><li>9 כוסות סוכר</li></ul></article>",
    );

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(html) });

    const job = await getImportJob(ownerId, jobId);
    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: job?.recipeId ?? "" },
      include: { ingredients: true },
    });
    expect(recipe.ingredients.map((ingredient) => ingredient.name)).toEqual(["קמח", "סוכר"]);
    const extraction = JSON.parse(recipe.extractionJson ?? "{}") as Record<string, unknown>;
    expect(extraction.method).toBe("MICRODATA");
  });
});

describe("processImportJob — failures", () => {
  it("fails with NO_STRUCTURED_RECIPE when the page has no Recipe data", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(NO_RECIPE_HTML) });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("FAILED");
    expect(job?.errorCode).toBe("NO_STRUCTURED_RECIPE");
    expect(job?.recipeId).toBeNull();
    expect(job?.stage).toBe("EXTRACT");
    expect(await prisma.recipe.count()).toBe(0);
  });

  it("keeps the readable text as evidence when there is no structured data", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(NO_RECIPE_HTML) });

    const row = await prisma.importJob.findUniqueOrThrow({ where: { id: jobId } });
    const evidence = JSON.parse(row.extractionJson ?? "{}") as Record<string, unknown>;
    expect(String(evidence.textExcerpt)).toContain("טקסט בלבד");
    expect(evidence.jsonLdRecipes).toBe(0);
  });

  it("blocks a redirect that points at a private address", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, {
      fetchImpl: async () => fakeResponse("", 302, { location: "http://127.0.0.1/admin" }),
    });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("BLOCKED");
    expect(job?.errorCode).toBe("BLOCKED_URL");
    expect(await prisma.recipe.count()).toBe(0);
  });

  it("fails an HTTP error page without creating a recipe", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId);

    await processImportJob(jobId, {}, { fetchImpl: async () => fakeResponse("nope", 404) });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("FAILED");
    expect(job?.errorCode).toBe("HTTP_ERROR");
  });

  it("re-validates the stored URL, even if a job was created another way", async () => {
    const ownerId = await createUser();
    const job = await prisma.importJob.create({
      data: {
        ownerId,
        submittedUrl: "http://169.254.169.254/latest/meta-data/",
        inputChannel: "OTHER",
        status: "QUEUED",
      },
      select: { id: true },
    });

    await processImportJob(job.id, {}, { fetchImpl: htmlFetcher(RECIPE_HTML) });

    const updated = await getImportJob(ownerId, job.id);
    expect(updated?.status).toBe("BLOCKED");
    expect(updated?.errorCode).toBe("BLOCKED_URL");
  });
});

describe("submitImport", () => {
  it("rejects a private URL without creating a job", async () => {
    const ownerId = await createUser();
    const result = await submitImport({
      ownerId,
      url: "http://127.0.0.1:8080/recipe",
      inputChannel: "WEBSITE",
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe("UNSAFE_PORT");
    expect(await prisma.importJob.count()).toBe(0);
  });

  it("normalizes the stored URL", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId, "  HTTPS://Example.com/Recipe  ");

    const job = await getImportJob(ownerId, jobId);
    expect(job?.submittedUrl).toBe("https://example.com/Recipe");
    expect(job?.status).toBe("QUEUED");
    expect(job?.stage).toBe("VALIDATE_URL");
  });

  it("scopes jobs to their owner", async () => {
    const ownerId = await createUser("meital");
    const strangerId = await createUser("stranger");
    const jobId = await submitUrl(ownerId);

    expect(await getImportJob(strangerId, jobId)).toBeNull();
  });
});

describe("processImportJob — Facebook", () => {
  it("imports a public reel caption into a NEEDS_REVIEW draft", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId, FACEBOOK_REEL);

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(facebookPage(HEBREW_CAPTION)) });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("COMPLETED");
    expect(job?.recipeId).not.toBeNull();

    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: job?.recipeId ?? "" },
      include: { ingredients: true, steps: true, sources: true },
    });

    expect(recipe.title).toBe("מתכון ללחמניות בשר הכי יפות וטעימות בעולם");
    expect(recipe.status).toBe("NEEDS_REVIEW");
    expect(recipe.language).toBe("he");
    expect(recipe.ingredients).toHaveLength(15);
    expect(recipe.steps).toHaveLength(2);

    expect(recipe.sources[0]).toMatchObject({
      platform: "facebook.com",
      sourceType: "VIDEO",
      externalId: "2235307077343513",
      accessStatus: "SUCCESS",
      sourceUrl: FACEBOOK_REEL,
    });

    const extraction = JSON.parse(recipe.extractionJson ?? "{}") as Record<string, unknown>;
    expect(extraction.method).toBe("CAPTION");
    expect(extraction.sourceUrl).toBe(FACEBOOK_REEL);
  });

  it("marks a login wall as a blocked import without creating a draft", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId, FACEBOOK_REEL);

    await processImportJob(jobId, {}, {
      fetchImpl: htmlFetcher(
        "<!doctype html><html><head><title>Facebook</title></head><body>עליך להתחבר כדי להמשיך</body></html>",
      ),
    });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("BLOCKED");
    expect(job?.errorCode).toBe("CAPTION_UNAVAILABLE");
    expect(await prisma.recipe.count()).toBe(0);
  });

  it("fails with RECIPE_NOT_FOUND when no caption, comment, or link has a recipe", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId, FACEBOOK_REEL);

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(facebookPage(UNSTRUCTURED_CAPTION)) });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("FAILED");
    expect(job?.errorCode).toBe("RECIPE_NOT_FOUND");
    expect(job?.stage).toBe("DISCOVER_LINKS");
    expect(job?.recipeId).toBeNull();
    expect(await prisma.recipe.count()).toBe(0);
  });

  it("finds the recipe in a nested reply written by the video's author", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId, FACEBOOK_REEL);
    const page = facebookPage(UNSTRUCTURED_CAPTION, {
      ownerName: VIDEO_AUTHOR,
      comments: [
        { author: "גולשת אחרת", text: "איזה מתכון מדהים, אפשר את המתכון?" },
        { author: "Rubi Michael", text: COMMENT_RECIPE, isReply: true },
      ],
    });

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(page) });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("COMPLETED");
    expect(job?.recipeId).not.toBeNull();

    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: job?.recipeId ?? "" },
      include: { ingredients: true, steps: true, sources: true },
    });

    expect(recipe.title).toBe("לחמניות בשר");
    expect(recipe.ingredients.length).toBeGreaterThanOrEqual(2);
    expect(recipe.steps.length).toBeGreaterThanOrEqual(1);
    expect(recipe.sources[0]).toMatchObject({
      platform: "facebook.com",
      sourceType: "COMMENT",
      externalId: "2235307077343513",
      accessStatus: "SUCCESS",
      sourceUrl: FACEBOOK_REEL,
      sourceAuthor: "Rubi Michael",
    });

    const extraction = JSON.parse(recipe.extractionJson ?? "{}") as Record<string, unknown>;
    expect(extraction.method).toBe("COMMENT");

    const row = await prisma.importJob.findUniqueOrThrow({ where: { id: jobId } });
    const evidence = JSON.parse(row.extractionJson ?? "{}") as Record<string, unknown>;
    expect(evidence.commentSource).toMatchObject({
      author: "Rubi Michael",
      isReply: true,
    });
  });

  it("ignores a recipe comment written by someone other than the video's author", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId, FACEBOOK_REEL);
    const page = facebookPage(UNSTRUCTURED_CAPTION, {
      ownerName: VIDEO_AUTHOR,
      comments: [{ author: "גולש אחר לגמרי", text: COMMENT_RECIPE }],
    });

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(page) });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("FAILED");
    expect(job?.errorCode).toBe("RECIPE_NOT_FOUND");
    expect(await prisma.recipe.count()).toBe(0);
  });

  it("fetches the canonical video page for a reel and reads the author's comment there", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId, FACEBOOK_REEL);
    const reelPage = facebookPage(UNSTRUCTURED_CAPTION);
    const videoPage = facebookPage(UNSTRUCTURED_CAPTION, {
      ownerName: VIDEO_AUTHOR,
      comments: [{ author: "Rubi Michael", text: COMMENT_RECIPE, isReply: true }],
    });
    const fetched: string[] = [];

    const fetchImpl: FetchLike = async (url) => {
      fetched.push(url.toString());
      if (url.hostname.includes("facebook") && url.pathname.startsWith("/watch")) {
        return fakeResponse(videoPage);
      }
      return fakeResponse(reelPage);
    };

    await processImportJob(jobId, {}, { fetchImpl });

    expect(fetched).toContain(COMMENT_PAGE_URL);

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("COMPLETED");
    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: job?.recipeId ?? "" },
      include: { sources: true },
    });
    expect(recipe.sources[0]?.sourceType).toBe("COMMENT");
    const extraction = JSON.parse(recipe.extractionJson ?? "{}") as Record<string, unknown>;
    expect(extraction.method).toBe("COMMENT");

    const row = await prisma.importJob.findUniqueOrThrow({ where: { id: jobId } });
    const evidence = JSON.parse(row.extractionJson ?? "{}") as Record<string, unknown>;
    expect(evidence.commentPageUrl).toBe(COMMENT_PAGE_URL);
  });

  it("follows a recipe link the author posted in a comment, ignoring other people's links", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId, FACEBOOK_REEL);
    const authorLink = "https://example.com/recipes/new-cake";
    const otherLink = "https://example.com/other-cake";
    const page = facebookPage(UNSTRUCTURED_CAPTION, {
      ownerName: VIDEO_AUTHOR,
      comments: [
        { author: "גולש אחר", text: `מצאתי את המתכון גם כאן: ${otherLink}` },
        { author: "Rubi Michael", text: `המתכון המלא כאן: ${authorLink}`, isReply: true },
      ],
    });
    const fetched: string[] = [];

    const fetchImpl: FetchLike = async (url) => {
      fetched.push(url.toString());
      if (url.hostname.includes("facebook")) return fakeResponse(page);
      if (url.toString() === authorLink) return fakeResponse(RECIPE_HTML);
      return fakeResponse(NO_RECIPE_HTML);
    };

    await processImportJob(jobId, {}, { fetchImpl });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("COMPLETED");
    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: job?.recipeId ?? "" },
      include: { sources: true },
    });
    expect(recipe.title).toBe("עוגת תפוזים");
    expect(recipe.sources[0]?.sourceType).toBe("RECIPE_WEBPAGE");
    const extraction = JSON.parse(recipe.extractionJson ?? "{}") as Record<string, unknown>;
    expect(extraction.method).toBe("LINK_FROM_COMMENT");

    const row = await prisma.importJob.findUniqueOrThrow({ where: { id: jobId } });
    const evidence = JSON.parse(row.extractionJson ?? "{}") as Record<string, unknown>;
    expect(evidence).toMatchObject({
      method: "LINK_FROM_COMMENT",
      linkOrigin: "COMMENT",
      linkFallback: authorLink,
    });
    expect(fetched).not.toContain(otherLink);
  });

  it("prefers a recipe in the caption over one in the author's comment", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId, FACEBOOK_REEL);
    const page = facebookPage(HEBREW_CAPTION, {
      ownerName: VIDEO_AUTHOR,
      comments: [{ author: "Rubi Michael", text: COMMENT_RECIPE }],
    });

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(page) });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("COMPLETED");
    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: job?.recipeId ?? "" },
      include: { sources: true },
    });
    expect(recipe.title).toBe("מתכון ללחמניות בשר הכי יפות וטעימות בעולם");
    expect(recipe.sources[0]?.sourceType).toBe("VIDEO");
    const extraction = JSON.parse(recipe.extractionJson ?? "{}") as Record<string, unknown>;
    expect(extraction.method).toBe("CAPTION");
  });

  it("imports a Facebook post whose recipe lives in the post text", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId, FACEBOOK_POST);

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(facebookPage(HEBREW_CAPTION)) });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("COMPLETED");

    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: job?.recipeId ?? "" },
      include: { ingredients: true, sources: true },
    });

    expect(recipe.title).toBe("מתכון ללחמניות בשר הכי יפות וטעימות בעולם");
    expect(recipe.ingredients).toHaveLength(15);
    expect(recipe.sources[0]).toMatchObject({
      platform: "facebook.com",
      sourceType: "POST",
      externalId: "432852617433009",
      sourceUrl: FACEBOOK_POST,
    });

    const extraction = JSON.parse(recipe.extractionJson ?? "{}") as Record<string, unknown>;
    expect(extraction.method).toBe("CAPTION");
  });

  it("finds a post author's recipe comment using the page name from the post title", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId, FACEBOOK_POST);
    const page = facebookPage(UNSTRUCTURED_CAPTION, {
      pageName: "המטבח של רנקה",
      comments: [
        { author: "גולש", text: "איך מכינים?" },
        { author: "המטבח של רנקה", text: COMMENT_RECIPE, isReply: true },
      ],
    });

    await processImportJob(jobId, {}, { fetchImpl: htmlFetcher(page) });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("COMPLETED");

    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: job?.recipeId ?? "" },
      include: { ingredients: true, sources: true },
    });

    expect(recipe.title).toBe("לחמניות בשר");
    expect(recipe.ingredients.length).toBeGreaterThanOrEqual(2);
    expect(recipe.sources[0]).toMatchObject({
      sourceType: "COMMENT",
      externalId: "432852617433009",
      sourceAuthor: "המטבח של רנקה",
    });

    const extraction = JSON.parse(recipe.extractionJson ?? "{}") as Record<string, unknown>;
    expect(extraction.method).toBe("COMMENT");
  });

  it("follows a recipe link found in the caption when the caption has no sections", async () => {
    const ownerId = await createUser();
    const jobId = await submitUrl(ownerId, FACEBOOK_REEL);

    const fetchImpl: FetchLike = async (url) =>
      url.hostname.includes("facebook")
        ? fakeResponse(facebookPage(LINK_CAPTION))
        : fakeResponse(RECIPE_HTML);

    await processImportJob(jobId, {}, { fetchImpl });

    const job = await getImportJob(ownerId, jobId);
    expect(job?.status).toBe("COMPLETED");

    const recipe = await prisma.recipe.findUniqueOrThrow({
      where: { id: job?.recipeId ?? "" },
      include: { sources: true },
    });

    expect(recipe.title).toBe("עוגת תפוזים");
    const extraction = JSON.parse(recipe.extractionJson ?? "{}") as Record<string, unknown>;
    expect(extraction.method).toBe("LINK_FROM_CAPTION");
  });
});
